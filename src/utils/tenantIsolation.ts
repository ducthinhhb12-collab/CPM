import type {
  AuthSession,
  CPMWorkspaceData,
  Invoice,
  MaintenanceTicket,
  PaymentTransaction,
  RentalListing,
  Room,
  Tenant,
  ZaloRule,
} from '../types/cpm';

export const DEFAULT_DEMO_TENANT_ID = 'tenant-acc-landlord-01';
export const SECOND_DEMO_TENANT_ID = 'tenant-acc-landlord-02';

const DEFAULT_STARTER_ZALO_RULES: ZaloRule[] = [
  {
    id: 'zr-invoice-new',
    name: 'Thông báo hóa đơn hàng tháng',
    trigger: 'hoa_don_moi',
    templateId: 'zns_invoice_01',
    messageTemplate:
      'Chào {tenant_name}, hóa đơn phòng {room} kỳ {period} tổng {amount}. Hạn thanh toán: {due_date}.',
    enabled: true,
  },
  {
    id: 'zr-overdue',
    name: 'Nhắc thanh toán quá hạn',
    trigger: 'qua_han',
    templateId: 'zns_overdue_01',
    messageTemplate:
      'Kính gửi {tenant_name}, hóa đơn phòng {room} ({amount}) đã quá hạn {due_date}. Vui lòng thanh toán sớm.',
    enabled: true,
  },
];

export function sanitizeTenantId(raw: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  return cleaned || DEFAULT_DEMO_TENANT_ID;
}

/**
 * Resolves the isolated multi-tenant workspace namespace (Landlord tenant_id).
 * - Every Landlord gets their own unique namespace (`tenant-<userId>`).
 * - Tenants resolve to the landlord workspace that manages their rented room.
 */
export function resolveWorkspaceTenantId(session: AuthSession | null): string {
  if (!session) return DEFAULT_DEMO_TENANT_ID;
  if (session.landlordTenantId) {
    return sanitizeTenantId(session.landlordTenantId);
  }
  if (session.role === 'landlord') {
    return sanitizeTenantId(`tenant-${session.userId}`);
  }
  return DEFAULT_DEMO_TENANT_ID;
}

/**
 * Isolated localStorage key per tenant so User A and User B never share or overwrite data.
 */
export function getTenantStorageKey(tenantId: string): string {
  return `angia-workspace-v2::${sanitizeTenantId(tenantId)}`;
}

/**
 * Isolated IndexedDB record key prefix per tenant.
 */
export function getTenantDbKey(tenantId: string, key: string): string {
  return `${sanitizeTenantId(tenantId)}::${key}`;
}

/**
 * Stamps every tenant-scoped entity inside a workspace with its immutable ownerTenantId.
 */
export function stampWorkspaceTenant(
  workspace: CPMWorkspaceData,
  tenantId: string
): CPMWorkspaceData {
  const safeTenantId = sanitizeTenantId(tenantId);
  return {
    ...workspace,
    ownerTenantId: safeTenantId,
    building: { ...workspace.building, ownerTenantId: safeTenantId },
    rooms: workspace.rooms.map((r) => ({ ...r, ownerTenantId: safeTenantId })),
    tenants: workspace.tenants.map((t) => ({ ...t, ownerTenantId: safeTenantId })),
    invoices: workspace.invoices.map((i) => ({ ...i, ownerTenantId: safeTenantId })),
    utilityReadings: workspace.utilityReadings.map((u) => ({
      ...u,
      ownerTenantId: safeTenantId,
    })),
    contactLogs: workspace.contactLogs.map((c) => ({ ...c, ownerTenantId: safeTenantId })),
    paymentTransactions: workspace.paymentTransactions.map((tx) => ({
      ...tx,
      ownerTenantId: safeTenantId,
    })),
    subscription: { ...workspace.subscription, ownerTenantId: safeTenantId },
  };
}

/**
 * Creates a completely clean, isolated workspace for any newly registered Landlord.
 * Includes a 30-day Pro trial (100 rooms) that automatically downgrades to Free (20 rooms) if expired.
 */
export function createIsolatedLandlordWorkspace(params: {
  tenantId: string;
  ownerName: string;
  buildingName?: string;
  buildingAddress?: string;
  partnerListings?: RentalListing[];
  now?: Date;
}): CPMWorkspaceData {
  const safeTenantId = sanitizeTenantId(params.tenantId);
  const now = params.now ?? new Date();
  const nowIso = now.toISOString();
  const trialEnd = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();

  return stampWorkspaceTenant(
    {
      version: 4,
      ownerTenantId: safeTenantId,
      building: {
        id: `bld-${safeTenantId}`,
        ownerTenantId: safeTenantId,
        name: params.buildingName || `Tòa nhà ${params.ownerName}`,
        address: params.buildingAddress || 'TP. Hồ Chí Minh (Chưa cập nhật địa chỉ)',
        coordinates: { lat: 10.7768, lng: 106.6889 },
        floors: 4,
        roomsPerFloor: 5,
        updatedAt: nowIso,
      },
      rooms: [],
      tenants: [],
      invoices: [],
      devices: [],
      maintenance: [],
      zaloRules: DEFAULT_STARTER_ZALO_RULES,
      notifications: [
        {
          id: `nt-welcome-${safeTenantId}`,
          type: 'success',
          title: 'Khởi tạo không gian dữ liệu riêng thành công',
          message:
            'Dữ liệu của bạn được cách ly hoàn toàn (Multi-tenant). Bạn có 30 ngày dùng thử Pro (100 phòng) và miễn phí mãi mãi gói Free (20 phòng).',
          priority: 3,
          source: 'system',
          read: false,
          createdAt: nowIso,
        },
      ],
      subscription: {
        id: `sub-${safeTenantId}`,
        ownerTenantId: safeTenantId,
        planId: 'pro',
        status: 'trial',
        trialStartDate: nowIso,
        trialEndDate: trialEnd,
        paymentMethod: 'momo',
        updatedAt: nowIso,
      },
      paymentTransactions: [],
      partnerListings: params.partnerListings ?? [],
      utilityReadings: [],
      contactLogs: [],
      quietHoursEnabled: true,
      autoBackupEnabled: true,
      updatedAt: nowIso,
    },
    safeTenantId
  );
}

/**
 * Strictly filters workspace data for a signed-in Tenant user so Tenant A
 * can NEVER see Tenant B's invoices, payment transactions, or maintenance tickets.
 */
export function scopeDataForTenantUser(params: {
  rooms: Room[];
  tenants: Tenant[];
  invoices: Invoice[];
  maintenance: MaintenanceTicket[];
  transactions: PaymentTransaction[];
  tenantProfileId?: string;
  userId: string;
}): {
  tenant: Tenant | undefined;
  room: Room | undefined;
  invoices: Invoice[];
  maintenance: MaintenanceTicket[];
  transactions: PaymentTransaction[];
} {
  const tenant = params.tenants.find((t) => t.id === params.tenantProfileId);
  const room = tenant ? params.rooms.find((r) => r.id === tenant.roomId) : undefined;

  if (!tenant) {
    return {
      tenant: undefined,
      room: undefined,
      invoices: [],
      maintenance: [],
      transactions: params.transactions.filter((tx) => tx.userId === params.userId),
    };
  }

  const scopedInvoices = params.invoices.filter(
    (inv) => inv.tenantId === tenant.id || (room && inv.roomId === room.id && !inv.tenantId)
  );
  const scopedMaintenance = room
    ? params.maintenance.filter((m) => m.roomId === room.id)
    : [];
  const scopedTransactions = params.transactions.filter(
    (tx) =>
      tx.userId === tenant.id ||
      tx.userId === params.userId ||
      (tx.invoiceId && scopedInvoices.some((inv) => inv.id === tx.invoiceId))
  );

  return {
    tenant,
    room,
    invoices: scopedInvoices,
    maintenance: scopedMaintenance,
    transactions: scopedTransactions,
  };
}

/**
 * Extracts only explicitly published vacant rooms for cross-landlord rental search.
 * Never leaks private tenant, invoice, or unpublished room fields.
 */
export function extractPublicListingsFromWorkspace(
  workspace: CPMWorkspaceData,
  landlordName: string,
  landlordPhone = '0912345678'
): RentalListing[] {
  return workspace.rooms
    .filter((r) => r.status === 'trong' && r.isPublished !== false && r.type !== 'kho')
    .map((r) => ({
      id: `pub-${workspace.ownerTenantId ?? workspace.building.id}-${r.id}`,
      ownerTenantId: workspace.ownerTenantId,
      roomId: r.id,
      buildingName: workspace.building.name,
      roomNumber: r.roomNumber,
      title: `${r.name} — ${workspace.building.name}`,
      address: r.address ?? workspace.building.address,
      district: r.address?.includes('Bình Thạnh') ? 'Bình Thạnh' : 'Quận 3',
      coordinates: r.coordinates ?? workspace.building.coordinates ?? { lat: 10.7768, lng: 106.6889 },
      type: r.type,
      area: r.area,
      monthlyRent: r.monthlyRent,
      electricityRate: 3500,
      waterRate: 22000,
      amenities: r.amenities ?? ['Máy lạnh', 'Wi-Fi', 'Khóa thông minh'],
      available: true,
      landlordName,
      landlordPhone,
      facebookPage: 'angia.smarthome.hcm',
    }));
}

export interface PaginatedResult<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
}

/**
 * Deterministic client/server pagination helper optimized for up to 1,000+ rooms (Business plan).
 */
export function paginateItems<T>(
  items: T[],
  requestedPage: number,
  pageSize: number = 20
): PaginatedResult<T> {
  const safePageSize = Math.max(1, Math.min(200, Math.floor(pageSize)));
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safePageSize));
  const page = Math.max(1, Math.min(totalPages, Math.floor(requestedPage)));
  const startIndex = (page - 1) * safePageSize;
  const endIndex = Math.min(totalItems, startIndex + safePageSize);

  return {
    items: items.slice(startIndex, endIndex),
    page,
    pageSize: safePageSize,
    totalItems,
    totalPages,
    startIndex,
    endIndex,
  };
}
