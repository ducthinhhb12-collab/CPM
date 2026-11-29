import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateTieredElectricity,
  calculateWaterCost,
  buildInvoiceCalculation,
} from './invoiceCalculator';
import {
  normalizeVietnamPhone,
  toE164VietnamPhone,
  renderZaloTemplate,
  buildZaloDeepLink,
  selectZaloDispatchMethod,
} from './zaloHelpers';
import {
  isWithinQuietHours,
  filterVisibleNotifications,
  groupNotificationsBySourceAndRoom,
} from './notificationEngine';
import { computeWorkspaceChecksum, validateBackupPayload } from './backupChecksum';
import {
  canAddRoomUnderPlan,
  canAddTenantUnderPlan,
  canUseBillOcr,
  createPaymentTransaction,
  getTrialDaysRemaining,
  resolveEffectiveSubscription,
  SUBSCRIPTION_PLANS,
} from './subscriptionEngine';
import {
  estimateCommuteMinutes,
  filterAndRankListings,
  haversineKm,
} from './rentalSearch';
import { extractMeterReading } from './ocrEngine';
import {
  accountToSession,
  buildExternalContactUrl,
  createContactLogEntry,
  DEFAULT_ACCOUNTS,
  resolveAccountAuthentication,
} from './authRegistry';
import {
  createIsolatedLandlordWorkspace,
  getTenantStorageKey,
  paginateItems,
  resolveWorkspaceTenantId,
  scopeDataForTenantUser,
} from './tenantIsolation';
import { applyTenantFilterToQueryArgs } from '../../prisma/middleware/tenantIsolation';
import { signJwt, verifyJwt } from '../../server/middleware/auth';
import type { CPMWorkspaceData, LandlordSubscription, RentalListing, SmartNotification } from '../types/cpm';

test('tiered electricity calculates accurately across all 3 brackets', () => {
  // 180 kWh: 50*2500 + 100*3200 + 30*3800 = 125,000 + 320,000 + 114,000 = 559,000
  const res = calculateTieredElectricity(1180, 1000);
  assert.equal(res.kWh, 180);
  assert.equal(res.total, 559000);
});

test('negative meter delta clamps safely to zero', () => {
  const elec = calculateTieredElectricity(90, 120);
  assert.equal(elec.kWh, 0);
  assert.equal(elec.total, 0);

  const water = calculateWaterCost(5, 10);
  assert.equal(water.m3, 0);
  assert.equal(water.total, 0);
});

test('composite invoice sums rent, tiered electricity, water, services, and late fee', () => {
  const inv = buildInvoiceCalculation({
    monthlyRent: 4500000,
    electricityPrev: 200,
    electricityCurr: 260, // 60 kWh => 50*2500 + 10*3200 = 157,000
    waterPrev: 10,
    waterCurr: 15, // 5 m3 => 5*22,000 = 110,000
    services: [
      { name: 'Internet cáp quang', price: 150000 },
      { name: 'Vệ sinh & Rác', price: 50000 },
    ],
    lateFee: 100000,
  });

  assert.equal(inv.electricityKwh, 60);
  assert.equal(inv.waterM3, 5);
  assert.equal(inv.totalAmount, 4500000 + 157000 + 110000 + 200000 + 100000);
  assert.equal(inv.items.length, 6);
});

test('Vietnam phone normalization handles +84, 84, 0084, spaces, and local 0 formats', () => {
  assert.equal(normalizeVietnamPhone('+84 912 345 678'), '0912345678');
  assert.equal(normalizeVietnamPhone('84987654321'), '0987654321');
  assert.equal(normalizeVietnamPhone('0084-909-111-222'), '0909111222');
  assert.equal(normalizeVietnamPhone('0901234567'), '0901234567');
  assert.equal(toE164VietnamPhone('0912345678'), '+84912345678');
});

test('Zalo template interpolation and deep-link routing respect 7-day OA rule', () => {
  const msg = renderZaloTemplate('Chào {tenant_name}, phòng {room}: {amount}', {
    tenant_name: 'Nguyễn Minh',
    room: 'P.301',
    amount: '5.200.000 ₫',
  });
  assert.equal(msg, 'Chào Nguyễn Minh, phòng P.301: 5.200.000 ₫');
  assert.ok(buildZaloDeepLink('+84912345678', msg).startsWith('https://zalo.me/0912345678?text='));

  assert.equal(selectZaloDispatchMethod({ hasInteractedIn7Days: true, zaloUserId: 'z1' }), 'oa_api');
  assert.equal(selectZaloDispatchMethod({ hasInteractedIn7Days: false, zaloUserId: 'z1' }), 'zns');
  assert.equal(selectZaloDispatchMethod({ hasInteractedIn7Days: false }), 'zalo_me');
});

test('smart notification quiet hours only allow priority 1 between 22:00 and 07:00', () => {
  assert.equal(isWithinQuietHours(23), true);
  assert.equal(isWithinQuietHours(6), true);
  assert.equal(isWithinQuietHours(14), false);

  const list: SmartNotification[] = [
    { id: '1', type: 'info', title: 'Info', message: 'm', priority: 3, source: 'system', read: false, createdAt: '2026-11-29T10:00:00Z' },
    { id: '2', type: 'error', title: 'Urgent', message: 'm', priority: 1, source: 'device', roomId: 'r1', read: false, createdAt: '2026-11-29T11:00:00Z' },
    { id: '3', type: 'warning', title: 'Warn', message: 'm', priority: 2, source: 'device', roomId: 'r1', read: false, createdAt: '2026-11-29T11:30:00Z' },
  ];

  const night = filterVisibleNotifications(list, true, 23);
  assert.equal(night.length, 1);
  assert.equal(night[0].id, '2');

  const day = filterVisibleNotifications(list, true, 10);
  assert.equal(day.length, 3);
  assert.equal(day[0].priority, 1);

  const grouped = groupNotificationsBySourceAndRoom(day);
  assert.equal(grouped.length, 2);
  assert.equal(grouped[0].items.length, 2);
});

test('workspace backup checksum is deterministic and validator rejects malformed JSON', () => {
  const sample: CPMWorkspaceData = {
    version: 2,
    building: { id: 'b1', name: 'CPM Tower', address: 'HCM', floors: 4, roomsPerFloor: 3, updatedAt: '2026-11-29T00:00:00Z' },
    rooms: [],
    tenants: [],
    invoices: [],
    devices: [],
    maintenance: [],
    zaloRules: [],
    notifications: [],
    subscription: {
      id: 'sub-1',
      planId: 'pro',
      status: 'trial',
      trialStartDate: '2026-11-01T00:00:00Z',
      trialEndDate: '2026-12-01T00:00:00Z',
      updatedAt: '2026-11-29T00:00:00Z',
    },
    paymentTransactions: [],
    partnerListings: [],
    utilityReadings: [],
    contactLogs: [],
    quietHoursEnabled: true,
    autoBackupEnabled: true,
    updatedAt: '2026-11-29T00:00:00Z',
  };

  assert.equal(validateBackupPayload(sample), true);
  assert.equal(validateBackupPayload({ foo: 'bar' }), false);

  const c1 = computeWorkspaceChecksum(sample);
  const c2 = computeWorkspaceChecksum(sample);
  assert.equal(c1, c2);
  assert.ok(c1.startsWith('CPM-'));
});

test('subscription trial countdown, auto-downgrade on expiry, and 20/100/1000 room & tenant quotas', () => {
  assert.equal(SUBSCRIPTION_PLANS.free.maxRooms, 20);
  assert.equal(SUBSCRIPTION_PLANS.free.maxTenants, 50);
  assert.equal(SUBSCRIPTION_PLANS.pro.maxRooms, 100);
  assert.equal(SUBSCRIPTION_PLANS.pro.maxTenants, -1);
  assert.equal(SUBSCRIPTION_PLANS.business.maxRooms, 1000);
  assert.equal(SUBSCRIPTION_PLANS.business.maxTenants, -1);

  const activeTrial: LandlordSubscription = {
    id: 'sub-1',
    planId: 'pro',
    status: 'trial',
    trialStartDate: '2026-11-01T00:00:00Z',
    trialEndDate: '2026-12-01T00:00:00Z',
    updatedAt: '2026-11-20T00:00:00Z',
  };
  const midTrial = new Date('2026-11-21T00:00:00Z');
  assert.equal(getTrialDaysRemaining(activeTrial, midTrial), 10);
  assert.equal(canAddRoomUnderPlan(activeTrial, 99, midTrial).allowed, true);
  assert.equal(canAddRoomUnderPlan(activeTrial, 100, midTrial).allowed, false);
  assert.equal(canAddTenantUnderPlan(activeTrial, 500, midTrial).allowed, true);

  // Business plan allows up to 1,000 rooms
  const businessPlan: LandlordSubscription = {
    ...activeTrial,
    planId: 'business',
    status: 'active',
  };
  assert.equal(canAddRoomUnderPlan(businessPlan, 999, midTrial).allowed, true);
  assert.equal(canAddRoomUnderPlan(businessPlan, 1000, midTrial).allowed, false);

  // Expired trial downgrades to Free (20 rooms, 50 tenants)
  const afterExpiry = new Date('2026-12-05T00:00:00Z');
  const downgraded = resolveEffectiveSubscription(activeTrial, afterExpiry);
  assert.equal(downgraded.planId, 'free');
  assert.equal(downgraded.status, 'expired');
  assert.equal(canAddRoomUnderPlan(activeTrial, 19, afterExpiry).allowed, true);
  assert.equal(canAddRoomUnderPlan(activeTrial, 20, afterExpiry).allowed, false);
  assert.equal(canAddTenantUnderPlan(activeTrial, 49, afterExpiry).allowed, true);
  assert.equal(canAddTenantUnderPlan(activeTrial, 50, afterExpiry).allowed, false);
});

test('workplace Haversine radius search ranks closer listings faster and respects filters', () => {
  const q1 = { lat: 10.7717, lng: 106.7044 };
  const q3 = { lat: 10.7768, lng: 106.6889 };
  const dist = haversineKm(q1, q3);
  assert.ok(dist > 1 && dist < 3);

  const commute = estimateCommuteMinutes(dist);
  assert.ok(commute.motorbikeMinutes < commute.carMinutes);

  const listings: RentalListing[] = [
    {
      id: 'far',
      buildingName: 'Far',
      roomNumber: 'F1',
      title: 'Xa Q1',
      address: 'Thủ Đức',
      district: 'TP. Thủ Đức',
      coordinates: { lat: 10.8548, lng: 106.7856 },
      type: 'phong_tro',
      area: 25,
      monthlyRent: 3500000,
      electricityRate: 3500,
      waterRate: 20000,
      amenities: ['Wi-Fi'],
      available: true,
      landlordName: 'A',
      landlordPhone: '0900000001',
    },
    {
      id: 'near',
      buildingName: 'Near',
      roomNumber: 'N1',
      title: 'Gần Q1',
      address: 'Quận 3',
      district: 'Quận 3',
      coordinates: q3,
      type: 'chung_cu',
      area: 35,
      monthlyRent: 6200000,
      electricityRate: 3500,
      waterRate: 22000,
      amenities: ['Ban công'],
      available: true,
      landlordName: 'B',
      landlordPhone: '0900000002',
    },
  ];

  const within5km = filterAndRankListings(listings, {
    query: '',
    workplaceCoords: q1,
    maxRadiusKm: 5,
    maxPrice: 8000000,
    roomType: 'all',
    sortBy: 'commute',
  });
  assert.equal(within5km.length, 1);
  assert.equal(within5km[0].id, 'near');
});

test('payment transaction factory generates deterministic-prefix MoMo reference and positive amount', () => {
  const tx = createPaymentTransaction({
    userId: 'ten-03',
    userName: 'Trần Thảo Vy',
    roomNumber: 'P.201',
    invoiceId: 'inv-202611-201',
    type: 'rent_payment',
    amount: 7049000,
    method: 'momo',
    description: 'Thanh toán kỳ 2026-11',
  });
  assert.equal(tx.status, 'completed');
  assert.equal(tx.currency, 'VND');
  assert.ok(tx.referenceId.startsWith('CPM-MOMO-'));
});

test('Vietnamese EVN electricity and water bill OCR parser extracts previous and current readings', () => {
  const evnText = 'EVN HCMC HOA DON TIEN DIEN\nPhong P.201\nChỉ số cũ: 2,015 kWh\nChỉ số mới: 2,140 kWh';
  const elec = extractMeterReading(evnText, 'electricity');
  assert.equal(elec.previousReading, 2015);
  assert.equal(elec.currentReading, 2140);

  const waterText = 'SAWACO NUOC SACH\nSố m³ cũ: 82\nSố m³ mới: 91';
  const water = extractMeterReading(waterText, 'water');
  assert.equal(water.previousReading, 82);
  assert.equal(water.currentReading, 91);
});

test('fixed-role auth blocks OAuth email conflicts and cross-role reuse', () => {
  // Email already linked to Google OAuth cannot register again via email/password
  const oauthConflict = resolveAccountAuthentication({
    accounts: DEFAULT_ACCOUNTS,
    email: 'thaovy.tran@gmail.com',
    password: 'password123',
    role: 'tenant',
    provider: 'email',
    mode: 'register',
  });
  assert.equal(oauthConflict.ok, false);
  assert.equal(oauthConflict.conflictCode, 'OAUTH_EMAIL_EXISTS');

  // Landlord email cannot log in as tenant (role is immutable)
  const roleConflict = resolveAccountAuthentication({
    accounts: DEFAULT_ACCOUNTS,
    email: 'admin@cpm-tower.vn',
    role: 'tenant',
    provider: 'google',
    mode: 'login',
  });
  assert.equal(roleConflict.ok, false);
  assert.equal(roleConflict.conflictCode, 'ROLE_IMMUTABLE');

  // Valid landlord email/password login succeeds
  const validLandlord = resolveAccountAuthentication({
    accounts: DEFAULT_ACCOUNTS,
    email: 'admin@cpm-tower.vn',
    password: 'cpm2026',
    role: 'landlord',
    provider: 'email',
    mode: 'login',
  });
  assert.equal(validLandlord.ok, true);
  assert.equal(validLandlord.account?.role, 'landlord');
});

test('bill OCR entitlement unlocks on Pro/Business and locks on Free or expired trial', () => {
  const proTrial: LandlordSubscription = {
    id: 'sub-pro',
    planId: 'pro',
    status: 'trial',
    trialStartDate: '2026-11-01T00:00:00Z',
    trialEndDate: '2026-12-01T00:00:00Z',
    updatedAt: '2026-11-20T00:00:00Z',
  };
  assert.equal(canUseBillOcr(proTrial, new Date('2026-11-25T00:00:00Z')), true);
  assert.equal(canUseBillOcr(proTrial, new Date('2026-12-05T00:00:00Z')), false);

  const freePlan: LandlordSubscription = {
    ...proTrial,
    planId: 'free',
    status: 'active',
  };
  assert.equal(canUseBillOcr(freePlan), false);
});

test('external contact URL builder and ContactLog factory support Zalo, Messenger, and Phone', () => {
  assert.equal(
    buildExternalContactUrl({ method: 'zalo', landlordPhone: '+84 912 345 678' }),
    'https://zalo.me/0912345678'
  );
  assert.equal(
    buildExternalContactUrl({
      method: 'facebook_messenger',
      landlordPhone: '0912345678',
      facebookPage: 'cpm.residence.hcm',
    }),
    'https://m.me/cpm.residence.hcm'
  );
  assert.equal(
    buildExternalContactUrl({ method: 'phone_call', landlordPhone: '0912345678' }),
    'tel:0912345678'
  );

  const log = createContactLogEntry({
    tenantId: 'ten-03',
    tenantName: 'Trần Thảo Vy',
    roomId: 'room-402',
    roomNumber: 'P.402',
    listingTitle: 'Sky Studio 402',
    landlordName: 'Ban Quản Lý CPM',
    method: 'zalo',
  });
  assert.equal(log.method, 'zalo');
  assert.equal(log.roomNumber, 'P.402');
});

test('multi-tenant isolation assigns distinct storage namespaces per landlord and clean empty workspaces', () => {
  const landlordA = resolveAccountAuthentication({
    accounts: DEFAULT_ACCOUNTS,
    email: 'admin@cpm-tower.vn',
    password: 'cpm2026',
    role: 'landlord',
    provider: 'email',
    mode: 'login',
  });
  const landlordB = resolveAccountAuthentication({
    accounts: DEFAULT_ACCOUNTS,
    email: 'landlord2@angia-home.vn',
    password: 'angia2026',
    role: 'landlord',
    provider: 'email',
    mode: 'login',
  });
  const newLandlordC = resolveAccountAuthentication({
    accounts: DEFAULT_ACCOUNTS,
    email: 'chuhoc@angia-new.vn',
    password: 'password123',
    fullName: 'Lê Văn C',
    role: 'landlord',
    provider: 'email',
    mode: 'register',
  });

  assert.equal(landlordA.ok, true);
  assert.equal(landlordB.ok, true);
  assert.equal(newLandlordC.ok, true);

  const nsA = resolveWorkspaceTenantId(accountToSession(landlordA.account!));
  const nsB = resolveWorkspaceTenantId(accountToSession(landlordB.account!));
  const nsC = resolveWorkspaceTenantId(accountToSession(newLandlordC.account!));

  assert.notEqual(nsA, nsB);
  assert.notEqual(nsA, nsC);
  assert.notEqual(nsB, nsC);
  assert.notEqual(getTenantStorageKey(nsA), getTenantStorageKey(nsB));

  const emptyC = createIsolatedLandlordWorkspace({
    tenantId: nsC,
    ownerName: 'Lê Văn C',
  });
  assert.equal(emptyC.ownerTenantId, nsC);
  assert.equal(emptyC.rooms.length, 0);
  assert.equal(emptyC.tenants.length, 0);
  assert.equal(emptyC.invoices.length, 0);
});

test('tenant data scoping prevents Tenant A from seeing Tenant B invoices or payment transactions', () => {
  const scopedA = scopeDataForTenantUser({
    rooms: [
      { id: 'r1', buildingId: 'b1', floor: 1, roomNumber: 'P.101', name: 'A', type: 'chung_cu', area: 30, monthlyRent: 5000000, status: 'da_thue', pin3D: { position: { x: 0, y: 0, z: 0 }, scale: 1 }, tenantId: 'tA', lastElectricityIndex: 0, lastWaterIndex: 0, services: [], updatedAt: '' },
      { id: 'r2', buildingId: 'b1', floor: 1, roomNumber: 'P.102', name: 'B', type: 'chung_cu', area: 30, monthlyRent: 5000000, status: 'da_thue', pin3D: { position: { x: 0, y: 0, z: 0 }, scale: 1 }, tenantId: 'tB', lastElectricityIndex: 0, lastWaterIndex: 0, services: [], updatedAt: '' },
    ],
    tenants: [
      { id: 'tA', fullName: 'Tenant A', phone: '0900000001', moveInDate: '2026-01-01', roomId: 'r1', status: 'dang_thue' },
      { id: 'tB', fullName: 'Tenant B', phone: '0900000002', moveInDate: '2026-01-01', roomId: 'r2', status: 'dang_thue' },
    ],
    invoices: [
      { id: 'inv-A', roomId: 'r1', tenantId: 'tA', period: '2026-11', items: [], electricityPrev: 0, electricityCurr: 10, waterPrev: 0, waterCurr: 2, totalAmount: 5200000, paidAmount: 0, status: 'chua_thanh_toan', dueDate: '2026-12-05', createdAt: '' },
      { id: 'inv-B', roomId: 'r2', tenantId: 'tB', period: '2026-11', items: [], electricityPrev: 0, electricityCurr: 10, waterPrev: 0, waterCurr: 2, totalAmount: 5500000, paidAmount: 0, status: 'chua_thanh_toan', dueDate: '2026-12-05', createdAt: '' },
    ],
    maintenance: [
      { id: 'mt-A', roomId: 'r1', title: 'Fix A', description: '', priority: 'cao', status: 'mo', assignedTo: 'Tech', createdAt: '' },
      { id: 'mt-B', roomId: 'r2', title: 'Fix B', description: '', priority: 'cao', status: 'mo', assignedTo: 'Tech', createdAt: '' },
    ],
    transactions: [
      { id: 'tx-A', userId: 'tA', userName: 'Tenant A', invoiceId: 'inv-A', type: 'rent_payment', amount: 5200000, currency: 'VND', method: 'momo', status: 'completed', referenceId: 'CPM-1', description: 'A', createdAt: '' },
      { id: 'tx-B', userId: 'tB', userName: 'Tenant B', invoiceId: 'inv-B', type: 'rent_payment', amount: 5500000, currency: 'VND', method: 'momo', status: 'completed', referenceId: 'CPM-2', description: 'B', createdAt: '' },
    ],
    tenantProfileId: 'tA',
    userId: 'user-A',
  });

  assert.equal(scopedA.room?.id, 'r1');
  assert.deepEqual(scopedA.invoices.map((i) => i.id), ['inv-A']);
  assert.deepEqual(scopedA.maintenance.map((m) => m.id), ['mt-A']);
  assert.deepEqual(scopedA.transactions.map((t) => t.id), ['tx-A']);
});

test('Prisma tenant isolation middleware enforces tenantId and restricts public queries to published vacant rooms', () => {
  const landlordRoomQuery = applyTenantFilterToQueryArgs({
    model: 'Room',
    action: 'findMany',
    args: { where: { floor: 2 } },
    context: { tenantId: 'tenant-A', role: 'landlord' },
  });
  assert.deepEqual(landlordRoomQuery.where, { floor: 2, tenantId: 'tenant-A' });

  const createProfile = applyTenantFilterToQueryArgs({
    model: 'TenantProfile',
    action: 'create',
    args: { data: { fullName: 'Test' } },
    context: { tenantId: 'tenant-A', role: 'landlord' },
  });
  assert.deepEqual(createProfile.data, { fullName: 'Test', landlordTenantId: 'tenant-A' });

  const publicSearch = applyTenantFilterToQueryArgs({
    model: 'Room',
    action: 'findMany',
    args: { where: {} },
    context: undefined,
  });
  assert.deepEqual(publicSearch.where, { isPublished: true, status: 'trong' });

  assert.throws(
    () =>
      applyTenantFilterToQueryArgs({
        model: 'Invoice',
        action: 'findMany',
        args: {},
        context: undefined,
      }),
    /Tenant context required/
  );
});

test('HS256 JWT auth middleware signs, verifies, and rejects tampered tokens', () => {
  const secret = 'test-secret-key-angia';
  const token = signJwt(
    { userId: 'u-1', tenantId: 'tenant-u-1', role: 'landlord', email: 'a@b.vn' },
    3600,
    secret
  );
  const verified = verifyJwt(token, secret);
  assert.equal(verified.userId, 'u-1');
  assert.equal(verified.tenantId, 'tenant-u-1');
  assert.equal(verified.role, 'landlord');

  assert.throws(() => verifyJwt(`${token}tampered`, secret), /Invalid JWT signature/);
  assert.throws(() => verifyJwt(token, 'wrong-secret'), /Invalid JWT signature/);
});

test('pagination helper scales cleanly across 1,000 rooms (Business tier)', () => {
  const thousandRooms = Array.from({ length: 1000 }, (_, i) => `P.${i + 1}`);
  const first = paginateItems(thousandRooms, 1, 20);
  assert.equal(first.totalItems, 1000);
  assert.equal(first.totalPages, 50);
  assert.equal(first.items.length, 20);
  assert.equal(first.items[0], 'P.1');
  assert.equal(first.items[19], 'P.20');

  const last = paginateItems(thousandRooms, 999, 20);
  assert.equal(last.page, 50);
  assert.equal(last.items[0], 'P.981');
  assert.equal(last.items[19], 'P.1000');
});

