import React, { useState } from 'react';
import { Check, CreditCard, Crown, ShieldAlert, ShieldCheck, Sparkles } from 'lucide-react';
import type {
  LandlordSubscription,
  PaymentMethod,
  PaymentTransaction,
  SubscriptionPlanId,
} from '../types/cpm';
import {
  getTrialDaysRemaining,
  resolveEffectiveSubscription,
  SUBSCRIPTION_PLANS,
} from '../utils/subscriptionEngine';
import { formatVnd } from '../utils/invoiceCalculator';

interface SubscriptionViewProps {
  subscription: LandlordSubscription;
  roomCount: number;
  tenantCount: number;
  transactions: PaymentTransaction[];
  onActivatePlan: (planId: SubscriptionPlanId, method: PaymentMethod) => void;
  onSimulateTrialExpiry: () => void;
}

export const SubscriptionView: React.FC<SubscriptionViewProps> = ({
  subscription,
  roomCount,
  tenantCount,
  transactions,
  onActivatePlan,
  onSimulateTrialExpiry,
}) => {
  const [payMethod, setPayMethod] = useState<PaymentMethod>('momo');

  const effective = resolveEffectiveSubscription(subscription);
  const currentPlan = SUBSCRIPTION_PLANS[effective.planId];
  const trialDaysLeft = getTrialDaysRemaining(effective);
  const roomUsageRatio = Math.min(100, Math.round((roomCount / currentPlan.maxRooms) * 100));
  const isOverQuota = roomCount > currentPlan.maxRooms;
  const isTenantOverQuota = currentPlan.maxTenants !== -1 && tenantCount > currentPlan.maxTenants;

  const subTransactions = transactions.filter((t) => t.type === 'subscription_payment');

  return (
    <div className="h-full overflow-y-auto p-6 bg-slate-50 dark:bg-[#0F172A]">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Current Plan & Trial Status Banner */}
        <section className="rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 shadow-xs p-5 grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
          <div className="lg:col-span-7 space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Crown className="w-4 h-4 text-[#D4A853]" />
              <span className="font-mono uppercase tracking-wider font-semibold text-[#9A7422] dark:text-[#D4A853]">
                Gói hiện tại: {currentPlan.name}
              </span>
              <span className="text-slate-300 dark:text-slate-600">·</span>
              <span
                className={
                  effective.status === 'active'
                    ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                    : effective.status === 'trial'
                    ? 'text-sky-600 dark:text-sky-400 font-medium'
                    : 'text-rose-600 dark:text-rose-400 font-medium'
                }
              >
                {effective.status === 'trial'
                  ? `Đang dùng thử miễn phí Pro (còn ${trialDaysLeft} ngày)`
                  : effective.status === 'active'
                  ? 'Đang hoạt động'
                  : 'Hết hạn dùng thử — đã tự động hạ về Free (20 phòng)'}
              </span>
            </div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Mô hình định giá & Thanh toán cho Chủ nhà (20 · 100+ · 1.000 phòng)
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Gói Free miễn phí mãi mãi với tối đa <strong>20 phòng</strong> &amp; 50 khách thuê. Dùng thử gói Pro (<strong>100+ phòng</strong> + OCR hóa đơn) miễn phí 30 ngày hoặc nâng cấp Business (<strong>1.000 phòng</strong> + tối ưu indexing &amp; PostgreSQL RLS).
            </p>
          </div>

          <div className="lg:col-span-5 space-y-3 rounded-xl bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700/80 p-4 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-600 dark:text-slate-400">Hạn mức phòng quản lý</span>
              <span
                className={`font-mono font-semibold tabular-nums ${
                  isOverQuota ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {roomCount} / {currentPlan.maxRooms.toLocaleString('vi-VN')} phòng
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  isOverQuota ? 'bg-rose-500' : 'bg-[#D4A853]'
                }`}
                style={{ width: `${roomUsageRatio}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
              <span>
                Khách thuê:{' '}
                <strong
                  className={`font-mono ${
                    isTenantOverQuota
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-slate-900 dark:text-slate-200'
                  }`}
                >
                  {tenantCount} / {currentPlan.maxTenants === -1 ? 'Không giới hạn' : currentPlan.maxTenants}
                </strong>
              </span>
              {effective.status === 'trial' && (
                <button
                  type="button"
                  onClick={onSimulateTrialExpiry}
                  className="text-[11px] text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-300 underline"
                >
                  Thử kịch bản hết hạn trial
                </button>
              )}
            </div>
            {(isOverQuota || isTenantOverQuota) && (
              <p className="text-rose-600 dark:text-rose-400 flex items-center gap-1.5 text-[11px]">
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Vượt giới hạn gói {currentPlan.name}. Nâng cấp Pro (100+ phòng) hoặc Business (1.000 phòng).
                </span>
              </p>
            )}
          </div>
        </section>

        {/* Payment Method Selector */}
        <section className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 shadow-xs text-xs">
          <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
            <CreditCard className="w-4 h-4 text-[#D4A853]" />
            <span>Phương thức thanh toán gói quản lý:</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ['momo', 'Ví MoMo'],
                ['zalopay', 'ZaloPay'],
                ['bank_transfer', 'Chuyển khoản VietQR'],
                ['card', 'Thẻ Visa / Napas'],
              ] as [PaymentMethod, string][]
            ).map(([method, label]) => (
              <button
                key={method}
                type="button"
                onClick={() => setPayMethod(method)}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors whitespace-nowrap ${
                  payMethod === method
                    ? 'bg-[#D4A853] text-[#0F172A]'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </section>

        {/* 3 Pricing Tiers */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {(['free', 'pro', 'business'] as SubscriptionPlanId[]).map((planId) => {
            const plan = SUBSCRIPTION_PLANS[planId];
            const isCurrent = effective.planId === planId;
            return (
              <article
                key={plan.id}
                className={`rounded-2xl p-6 flex flex-col justify-between gap-6 border transition-shadow ${
                  plan.highlight
                    ? 'bg-white dark:bg-[#1E293B] border-[#D4A853] ring-1 ring-[#D4A853]/30 shadow-md dark:shadow-none'
                    : 'bg-white dark:bg-[#1E293B] border-slate-200 dark:border-slate-700/80 shadow-xs dark:shadow-none'
                }`}
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                        {plan.name}
                      </h3>
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {plan.id === 'pro'
                          ? '100+ phòng · Unlimited tenant'
                          : plan.id === 'business'
                          ? '1.000 phòng · Unlimited tenant'
                          : '20 phòng · 50 tenant'}
                      </p>
                    </div>
                    {plan.highlight && (
                      <span className="text-[11px] font-mono font-semibold text-[#9A7422] dark:text-[#D4A853] bg-[#D4A853]/12 px-2.5 py-1 rounded-full flex items-center gap-1">
                        <Sparkles className="w-3.5 h-3.5" />
                        Phổ biến nhất
                      </span>
                    )}
                  </div>

                  <div>
                    <p className="text-3xl font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {plan.priceMonthly === 0 ? 'Miễn phí' : formatVnd(plan.priceMonthly)}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      {plan.priceMonthly === 0
                        ? 'Miễn phí mãi mãi · Không cần thẻ'
                        : '/ tháng · Hủy bất kỳ lúc nào'}
                    </p>
                  </div>

                  <ul className="space-y-2.5 pt-3 border-t border-slate-200 dark:border-slate-700/80 text-xs text-slate-700 dark:text-slate-300">
                    {plan.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2">
                        <Check className="w-4 h-4 text-[#D4A853] shrink-0 mt-0.5" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={() => onActivatePlan(plan.id, payMethod)}
                  disabled={isCurrent && effective.status === 'active'}
                  className={`w-full py-2.5 rounded-xl text-xs font-semibold transition-colors ${
                    isCurrent && effective.status === 'active'
                      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 cursor-default'
                      : plan.highlight
                      ? 'bg-[#D4A853] hover:bg-[#E5B864] text-[#0F172A]'
                      : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {isCurrent && effective.status === 'active'
                    ? 'Đang sử dụng gói này'
                    : plan.priceMonthly === 0
                    ? 'Chuyển về gói Free (20 phòng)'
                    : `Kích hoạt gói ${plan.name} (${formatVnd(plan.priceMonthly)})`}
                </button>
              </article>
            );
          })}
        </div>

        {/* Multi-tenant Data Isolation Assurance Strip */}
        <section className="rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="text-slate-700 dark:text-slate-300">
              <strong>Cách ly Multi-tenant mặc định ở mọi gói:</strong> Mỗi chủ nhà sở hữu không gian dữ liệu độc lập (`tenant_id` + PostgreSQL RLS).
            </span>
          </div>
          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
            Owner Namespace: {subscription.ownerTenantId ?? 'tenant-acc-landlord-01'}
          </span>
        </section>

        {/* Subscription Payment History */}
        <section className="rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700/80">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Lịch sử thanh toán gói dịch vụ ({subTransactions.length})
            </h3>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-700/60 text-xs">
            {subTransactions.length === 0 ? (
              <p className="p-5 text-center text-slate-500 dark:text-slate-400">
                Hiện đang trong kỳ dùng thử 30 ngày miễn phí hoặc gói Free — chưa phát sinh phí thanh toán.
              </p>
            ) : (
              subTransactions.map((tx) => (
                <div key={tx.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-slate-800 dark:text-slate-200 font-medium">{tx.description}</p>
                    <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                      {tx.referenceId} · {new Date(tx.createdAt).toLocaleString('vi-VN')}
                    </p>
                  </div>
                  <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums whitespace-nowrap">
                    {formatVnd(tx.amount)}
                  </span>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
