import type {
  LandlordSubscription,
  PaymentMethod,
  PaymentTransaction,
  PaymentType,
  SubscriptionPlan,
  SubscriptionPlanId,
} from '../types/cpm';

export const SUBSCRIPTION_PLANS: Record<SubscriptionPlanId, SubscriptionPlan> = {
  free: {
    id: 'free',
    name: 'Free',
    priceMonthly: 0,
    maxRooms: 20,
    maxTenants: 50,
    trialDays: 30,
    features: [
      'Miễn phí mãi mãi · Tối đa 20 phòng & 50 khách thuê',
      'Nhập tay chỉ số điện nước (Manual)',
      'Lập hóa đơn & theo dõi trạng thái thu tiền',
      'Xem mô hình tòa nhà 3D cơ bản',
      'Dùng thử Pro miễn phí 30 ngày · Dữ liệu cách ly riêng',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    priceMonthly: 120000,
    maxRooms: 100,
    maxTenants: -1,
    trialDays: 30,
    highlight: true,
    features: [
      'Quản lý tới 100+ phòng · Không giới hạn khách thuê',
      'Chụp hóa đơn OCR tự động tính tiền (Tesseract.js)',
      '3D đầy đủ + Upload GLB + Ghim phòng trực quan',
      'Zalo OA tự động, Tìm phòng theo nơi làm việc & Analytics',
      'Hóa đơn, thanh toán online MoMo/ZaloPay & Hỗ trợ ưu tiên',
    ],
  },
  business: {
    id: 'business',
    name: 'Business',
    priceMonthly: 500000,
    maxRooms: 1000,
    maxTenants: -1,
    trialDays: 30,
    features: [
      'Quản lý tới 1.000 phòng & đa tòa nhà · Không giới hạn khách thuê',
      'Toàn bộ tính năng Pro + OCR hóa đơn hàng loạt',
      'Tối ưu Database Indexing & Phân trang tốc độ cao cho 1.000 phòng',
      'Cách ly Multi-tenant PostgreSQL RLS + Sao lưu thời gian thực',
      'Hỗ trợ ưu tiên 24/7 & Xác thực chủ nhà CCCD',
    ],
  },
};

export function getTrialDaysRemaining(
  sub: LandlordSubscription,
  now: Date = new Date()
): number {
  if (sub.status !== 'trial') return 0;
  const end = new Date(sub.trialEndDate).getTime();
  const diffMs = end - now.getTime();
  if (diffMs <= 0) return 0;
  return Math.ceil(diffMs / (1000 * 60 * 60 * 24));
}

/**
 * Resolves effective subscription status:
 * If a Pro trial has expired without paid activation, automatically downgrades to Free (20 rooms).
 */
export function resolveEffectiveSubscription(
  sub: LandlordSubscription,
  now: Date = new Date()
): LandlordSubscription {
  if (sub.status === 'trial') {
    const remaining = getTrialDaysRemaining(sub, now);
    if (remaining <= 0) {
      return {
        ...sub,
        planId: 'free',
        status: 'expired',
        updatedAt: now.toISOString(),
      };
    }
  }
  return sub;
}

/**
 * Pro (trial or active) and Business plans unlock Bill OCR scanning.
 * Free plan uses manual electricity/water input.
 */
export function canUseBillOcr(
  sub: LandlordSubscription,
  now: Date = new Date()
): boolean {
  const effective = resolveEffectiveSubscription(sub, now);
  return effective.planId === 'pro' || effective.planId === 'business';
}

export function canAddRoomUnderPlan(
  sub: LandlordSubscription,
  currentRoomCount: number,
  now: Date = new Date()
): { allowed: boolean; maxRooms: number; reason?: string } {
  const effective = resolveEffectiveSubscription(sub, now);
  const plan = SUBSCRIPTION_PLANS[effective.planId];
  if (currentRoomCount >= plan.maxRooms) {
    const nextTier =
      effective.planId === 'free'
        ? 'Pro (100 phòng)'
        : effective.planId === 'pro'
        ? 'Business (1.000 phòng)'
        : 'Enterprise';
    return {
      allowed: false,
      maxRooms: plan.maxRooms,
      reason: `Gói ${plan.name} giới hạn tối đa ${plan.maxRooms} phòng. Vui lòng nâng cấp lên gói ${nextTier}.`,
    };
  }
  return { allowed: true, maxRooms: plan.maxRooms };
}

export function canAddTenantUnderPlan(
  sub: LandlordSubscription,
  currentTenantCount: number,
  now: Date = new Date()
): { allowed: boolean; maxTenants: number; reason?: string } {
  const effective = resolveEffectiveSubscription(sub, now);
  const plan = SUBSCRIPTION_PLANS[effective.planId];
  if (plan.maxTenants !== -1 && currentTenantCount >= plan.maxTenants) {
    return {
      allowed: false,
      maxTenants: plan.maxTenants,
      reason: `Gói ${plan.name} giới hạn tối đa ${plan.maxTenants} khách thuê. Vui lòng nâng cấp gói Pro hoặc Business để không giới hạn khách thuê.`,
    };
  }
  return { allowed: true, maxTenants: plan.maxTenants };
}

export function createPaymentTransaction(params: {
  userId: string;
  userName: string;
  roomNumber?: string;
  invoiceId?: string;
  type: PaymentType;
  amount: number;
  method: PaymentMethod;
  description: string;
  now?: Date;
}): PaymentTransaction {
  const timestamp = (params.now ?? new Date()).toISOString();
  const prefixMap: Record<PaymentMethod, string> = {
    momo: 'MOMO',
    zalopay: 'ZLP',
    bank_transfer: 'VIETQR',
    card: 'CARD',
  };
  const suffix = Math.random().toString(36).slice(2, 8).toUpperCase();
  const ref = `CPM-${prefixMap[params.method]}-${timestamp.slice(0, 10).replace(/-/g, '')}-${suffix}`;

  return {
    id: `tx-${Date.now().toString(36)}-${suffix.toLowerCase()}`,
    userId: params.userId,
    userName: params.userName,
    roomNumber: params.roomNumber,
    invoiceId: params.invoiceId,
    type: params.type,
    amount: Math.max(0, Math.round(params.amount)),
    currency: 'VND',
    method: params.method,
    status: 'completed',
    referenceId: ref,
    description: params.description,
    createdAt: timestamp,
    completedAt: timestamp,
  };
}
