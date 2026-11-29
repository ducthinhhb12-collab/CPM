export type UserRole = 'landlord' | 'tenant';
export type RoomType = 'phong_tro' | 'van_phong' | 'kho' | 'chung_cu';
export type RoomStatus = 'trong' | 'da_thue' | 'bao_tri' | 'dat_coc';
export type TenantStatus = 'dang_thue' | 'da_chuyen_di' | 'dat_coc';
export type InvoiceStatus = 'chua_thanh_toan' | 'da_thanh_toan' | 'qua_han';
export type DeviceType = 'den' | 'dieu_hoa' | 'quat' | 'camera' | 'khoa' | 'cua' | 'cam_bien';
export type DeviceStatus = 'on' | 'off' | 'warning' | 'error';
export type MaintenancePriority = 'thap' | 'trung_binh' | 'cao' | 'khan_cap';
export type MaintenanceStatus = 'mo' | 'dang_xu_ly' | 'cho_vat_tu' | 'hoan_thanh' | 'dong';
export type ZaloTrigger = 'hoa_don_moi' | 'qua_han' | 'bao_tri' | 'chao_mung' | 'tuy_chinh';
export type ZaloMethod = 'zalo_me' | 'oa_api' | 'zns';
export type NotificationPriority = 1 | 2 | 3;

export type SubscriptionPlanId = 'free' | 'pro' | 'business';
export type SubscriptionStatus = 'trial' | 'active' | 'expired' | 'cancelled';
export type PaymentMethod = 'momo' | 'zalopay' | 'bank_transfer' | 'card';
export type PaymentType = 'rent_payment' | 'subscription_payment' | 'utility_payment';
export type PaymentStatus = 'pending' | 'completed' | 'failed' | 'refunded';
export type ThemeMode = 'light' | 'dark';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface GeoCoords {
  lat: number;
  lng: number;
}

export interface Building {
  id: string;
  ownerTenantId?: string;
  name: string;
  address: string;
  coordinates?: GeoCoords;
  floors: number;
  roomsPerFloor: number;
  customModelName?: string;
  updatedAt: string;
}

export interface RoomServiceFee {
  name: string;
  price: number;
}

export interface Room {
  id: string;
  ownerTenantId?: string;
  buildingId: string;
  floor: number;
  roomNumber: string;
  name: string;
  type: RoomType;
  area: number;
  monthlyRent: number;
  status: RoomStatus;
  address?: string;
  coordinates?: GeoCoords;
  amenities?: string[];
  isPublished?: boolean;
  pin3D: {
    position: Vec3;
    scale: number;
  };
  tenantId?: string;
  lastElectricityIndex: number;
  lastWaterIndex: number;
  services: RoomServiceFee[];
  updatedAt: string;
}

export interface Tenant {
  id: string;
  ownerTenantId?: string;
  fullName: string;
  phone: string;
  email?: string;
  cccd?: string;
  workplaceAddress?: string;
  workplaceCoordinates?: GeoCoords;
  moveInDate: string;
  roomId: string;
  status: TenantStatus;
  zaloUserId?: string;
  hasInteractedIn7Days?: boolean;
  notes?: string;
}

export interface InvoiceLineItem {
  name: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  total: number;
  notes?: string;
}

export interface Invoice {
  id: string;
  ownerTenantId?: string;
  roomId: string;
  tenantId?: string;
  period: string; // YYYY-MM
  items: InvoiceLineItem[];
  electricityPrev: number;
  electricityCurr: number;
  waterPrev: number;
  waterCurr: number;
  totalAmount: number;
  paidAmount: number;
  status: InvoiceStatus;
  dueDate: string;
  paidDate?: string;
  paymentMethod?: PaymentMethod;
  zaloSentAt?: string;
  createdAt: string;
}

export interface Device {
  id: string;
  roomId: string;
  name: string;
  type: DeviceType;
  status: DeviceStatus;
  meshName: string;
  powerWatts: number;
  lastSeen: string;
}

export interface ChatMessage {
  id: string;
  roomId: string; // 'broadcast' for all rooms
  senderRole: 'manager' | 'tenant' | 'system';
  senderName: string;
  type: 'text' | 'system' | 'invoice';
  content: string;
  timestamp: string;
  read: boolean;
}

export interface MaintenanceTicket {
  id: string;
  roomId: string;
  title: string;
  description: string;
  priority: MaintenancePriority;
  status: MaintenanceStatus;
  assignedTo: string;
  createdAt: string;
  resolvedAt?: string;
}

export interface ZaloRule {
  id: string;
  name: string;
  trigger: ZaloTrigger;
  templateId?: string;
  messageTemplate: string;
  enabled: boolean;
}

export interface ZaloDispatchLog {
  id: string;
  ownerTenantId?: string;
  ruleId: string;
  roomNumber: string;
  recipientName: string;
  recipientPhone: string;
  method: ZaloMethod;
  content: string;
  status: 'sent' | 'delivered' | 'failed';
  sentAt: string;
}

export interface SmartNotification {
  id: string;
  type: 'info' | 'warning' | 'error' | 'success';
  title: string;
  message: string;
  priority: NotificationPriority;
  source: 'device' | 'invoice' | 'maintenance' | 'system' | 'payment';
  roomId?: string;
  read: boolean;
  createdAt: string;
}

export interface BackupSnapshot {
  id: string;
  ownerTenantId?: string;
  label: string;
  trigger: 'realtime' | 'manual' | 'restore';
  roomCount: number;
  tenantCount: number;
  invoiceCount: number;
  ticketCount: number;
  checksum: string;
  cloudSynced: boolean;
  createdAt: string;
}

export type AuthProvider = 'email' | 'google' | 'facebook';
export type ContactMethod = 'zalo' | 'facebook_messenger' | 'phone_call';

export interface AuthSession {
  userId: string;
  email: string;
  fullName: string;
  role: UserRole; // Immutable once registered; changing role requires logout
  provider: AuthProvider;
  providerId: string;
  avatarUrl?: string;
  tenantId?: string; // Renter profile ID when role === 'tenant'
  landlordTenantId?: string; // Multi-tenant isolation namespace (Landlord's tenant_id)
  isLandlordVerified?: boolean;
  lastLoginAt: string;
}

export interface RegisteredAccount {
  id: string;
  email: string;
  passwordHash?: string;
  fullName: string;
  role: UserRole;
  provider: AuthProvider;
  providerId: string;
  tenantId?: string;
  landlordTenantId?: string;
  cccdVerified?: boolean;
  createdAt: string;
}

export interface UtilityReading {
  id: string;
  ownerTenantId?: string;
  roomId: string;
  period: string; // YYYY-MM
  type: 'electricity' | 'water';
  previousReading: number;
  currentReading: number;
  readingMethod: 'manual' | 'ocr';
  ocrImageUrl?: string;
  ocrRawText?: string;
  ocrConfidence?: number; // 0..1
  verified: boolean;
  createdAt: string;
}

export interface ContactLog {
  id: string;
  ownerTenantId?: string;
  tenantId: string;
  tenantName: string;
  roomId: string;
  roomNumber: string;
  listingTitle: string;
  landlordId: string;
  landlordName: string;
  method: ContactMethod;
  timestamp: string;
}

export interface SubscriptionPlan {
  id: SubscriptionPlanId;
  name: string;
  priceMonthly: number; // VND / month
  maxRooms: number; // Explicit cap: Free 20, Pro 100, Business 1000
  maxTenants: number; // Free 50, Pro/Business -1 (unlimited)
  trialDays: number;
  highlight?: boolean;
  features: string[];
}

export interface LandlordSubscription {
  id: string;
  ownerTenantId?: string;
  planId: SubscriptionPlanId;
  status: SubscriptionStatus;
  trialStartDate: string;
  trialEndDate: string;
  subscriptionStartDate?: string;
  nextBillingDate?: string;
  paymentMethod?: PaymentMethod;
  updatedAt: string;
}

export interface PaymentTransaction {
  id: string;
  ownerTenantId?: string;
  userId: string;
  userName: string;
  roomNumber?: string;
  invoiceId?: string;
  type: PaymentType;
  amount: number;
  currency: 'VND';
  method: PaymentMethod;
  status: PaymentStatus;
  referenceId: string;
  description: string;
  createdAt: string;
  completedAt?: string;
}

export interface RentalListing {
  id: string;
  ownerTenantId?: string;
  roomId?: string;
  buildingName: string;
  roomNumber: string;
  title: string;
  address: string;
  district: string;
  coordinates: GeoCoords;
  type: RoomType;
  area: number;
  monthlyRent: number;
  electricityRate: number;
  waterRate: number;
  amenities: string[];
  available: boolean;
  landlordName: string;
  landlordPhone: string;
  facebookPage?: string;
}

export interface CPMWorkspaceData {
  version: number;
  ownerTenantId?: string;
  building: Building;
  rooms: Room[];
  tenants: Tenant[];
  invoices: Invoice[];
  devices: Device[];
  maintenance: MaintenanceTicket[];
  zaloRules: ZaloRule[];
  notifications: SmartNotification[];
  subscription: LandlordSubscription;
  paymentTransactions: PaymentTransaction[];
  partnerListings: RentalListing[];
  utilityReadings: UtilityReading[];
  contactLogs: ContactLog[];
  quietHoursEnabled: boolean;
  autoBackupEnabled: boolean;
  updatedAt: string;
}

export type ActiveTab =
  | 'viewport3d'
  | 'dashboard'
  | 'rooms'
  | 'invoices'
  | 'zalo_chat'
  | 'maintenance'
  | 'subscription'
  | 'deployment';

export type TenantTab =
  | 'tenant_dashboard'
  | 'tenant_payments'
  | 'tenant_search';
