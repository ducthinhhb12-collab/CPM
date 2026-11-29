import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  Home,
  MapPin,
  MessageCircle,
  Navigation,
  PhoneCall,
  Search,
  Wrench,
  X,
} from 'lucide-react';
import type {
  Building,
  ContactMethod,
  Invoice,
  MaintenanceTicket,
  PaymentMethod,
  PaymentTransaction,
  RentalListing,
  Room,
  RoomType,
  Tenant,
  TenantTab,
} from '../types/cpm';
import { formatVnd } from '../utils/invoiceCalculator';
import {
  filterAndRankListings,
  HCMC_WORKPLACE_PRESETS,
  type RankedRentalListing,
} from '../utils/rentalSearch';
import { buildExternalContactUrl } from '../utils/authRegistry';
import {
  extractPublicListingsFromWorkspace,
  scopeDataForTenantUser,
} from '../utils/tenantIsolation';

interface TenantPortalViewProps {
  activeTab: TenantTab;
  onChangeTab: (tab: TenantTab) => void;
  building: Building;
  userId: string;
  tenant: Tenant;
  room: Room | undefined;
  rooms: Room[];
  tenants: Tenant[];
  invoices: Invoice[];
  maintenance: MaintenanceTicket[];
  transactions: PaymentTransaction[];
  partnerListings: RentalListing[];
  publicDirectoryListings: RentalListing[];
  onPayInvoiceOnline: (invoiceId: string, method: PaymentMethod) => void;
  onTrackContact: (params: {
    roomId: string;
    roomNumber: string;
    listingTitle: string;
    landlordName: string;
    method: ContactMethod;
  }) => void;
  onCreateTenantTicket: (roomId: string, title: string, description: string) => void;
}

const PAYMENT_METHOD_META: Record<
  PaymentMethod,
  { label: string; subtitle: string; badge: string }
> = {
  momo: {
    label: 'Ví MoMo',
    subtitle: 'Quét mã hoặc xác nhận tức thì qua ví MoMo',
    badge: 'MoMo',
  },
  zalopay: {
    label: 'ZaloPay',
    subtitle: 'Liên kết tài khoản Zalo thanh toán 1 chạm',
    badge: 'ZaloPay',
  },
  bank_transfer: {
    label: 'Chuyển khoản VietQR',
    subtitle: 'Miễn phí giao dịch · Tự động đối soát 24/7',
    badge: 'VietQR',
  },
  card: {
    label: 'Thẻ nội địa / Visa',
    subtitle: 'Hỗ trợ Napas, Visa, Mastercard',
    badge: 'Card',
  },
};

export const TenantPortalView: React.FC<TenantPortalViewProps> = ({
  activeTab,
  onChangeTab,
  building,
  userId,
  tenant,
  room,
  rooms,
  tenants,
  invoices,
  maintenance,
  transactions,
  partnerListings,
  publicDirectoryListings,
  onPayInvoiceOnline,
  onTrackContact,
  onCreateTenantTicket,
}) => {
  const [checkoutInvoiceId, setCheckoutInvoiceId] = useState<string | null>(null);
  const [selectedPayMethod, setSelectedPayMethod] = useState<PaymentMethod>('momo');

  const [workplaceId, setWorkplaceId] = useState<string>(HCMC_WORKPLACE_PRESETS[0].id);
  const [searchQuery, setSearchQuery] = useState('');
  const [maxRadiusKm, setMaxRadiusKm] = useState<number>(10);
  const [maxPrice, setMaxPrice] = useState<number>(10000000);
  const [roomTypeFilter, setRoomTypeFilter] = useState<RoomType | 'all'>('all');
  const [sortBy, setSortBy] = useState<'commute' | 'distance' | 'price_asc'>('commute');
  const [selectedListing, setSelectedListing] = useState<RankedRentalListing | null>(null);

  const [ticketTitle, setTicketTitle] = useState('');
  const [ticketDesc, setTicketDesc] = useState('');
  const [contactFeedback, setContactFeedback] = useState<string | null>(null);

  // Strict Tenant-level data isolation: Tenant A NEVER sees Tenant B's invoices, tickets, or transactions
  const scoped = useMemo(
    () =>
      scopeDataForTenantUser({
        rooms,
        tenants,
        invoices,
        maintenance,
        transactions,
        tenantProfileId: tenant.id,
        userId,
      }),
    [rooms, tenants, invoices, maintenance, transactions, tenant.id, userId]
  );

  const myInvoices = useMemo(
    () => [...scoped.invoices].sort((a, b) => b.period.localeCompare(a.period)),
    [scoped.invoices]
  );
  const unpaidInvoices = myInvoices.filter((inv) => inv.status !== 'da_thanh_toan');
  const totalDue = unpaidInvoices.reduce(
    (sum, inv) => sum + Math.max(0, inv.totalAmount - inv.paidAmount),
    0
  );
  const myTickets = scoped.maintenance;
  const myTransactions = scoped.transactions;

  // Combine explicitly published vacant rooms + cross-landlord public directory + partner listings
  const allSearchListings = useMemo<RentalListing[]>(() => {
    const internalPublished = extractPublicListingsFromWorkspace(
      {
        version: 4,
        ownerTenantId: building.ownerTenantId,
        building,
        rooms,
        tenants: [],
        invoices: [],
        devices: [],
        maintenance: [],
        zaloRules: [],
        notifications: [],
        subscription: {
          id: 'pub',
          planId: 'free',
          status: 'active',
          trialStartDate: '',
          trialEndDate: '',
          updatedAt: '',
        },
        paymentTransactions: [],
        partnerListings: [],
        utilityReadings: [],
        contactLogs: [],
        quietHoursEnabled: true,
        autoBackupEnabled: true,
        updatedAt: '',
      },
      'Ban Quản Lý An Gia'
    );
    const byId = new Map<string, RentalListing>();
    [...internalPublished, ...publicDirectoryListings, ...partnerListings].forEach((lst) => {
      byId.set(lst.id, lst);
    });
    return Array.from(byId.values());
  }, [rooms, building, partnerListings, publicDirectoryListings]);

  const activeWorkplace =
    HCMC_WORKPLACE_PRESETS.find((w) => w.id === workplaceId) ?? HCMC_WORKPLACE_PRESETS[0];

  const rankedListings = useMemo(
    () =>
      filterAndRankListings(allSearchListings, {
        query: searchQuery,
        workplaceCoords: activeWorkplace.coordinates,
        maxRadiusKm,
        maxPrice,
        roomType: roomTypeFilter,
        sortBy,
      }),
    [allSearchListings, searchQuery, activeWorkplace, maxRadiusKm, maxPrice, roomTypeFilter, sortBy]
  );

  const checkoutInvoice = myInvoices.find((i) => i.id === checkoutInvoiceId) ?? null;

  const handleConfirmPayment = () => {
    if (!checkoutInvoice) return;
    onPayInvoiceOnline(checkoutInvoice.id, selectedPayMethod);
    setCheckoutInvoiceId(null);
  };

  const handleSubmitTicket = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticketTitle.trim()) return;
    onCreateTenantTicket(tenant.roomId, ticketTitle.trim(), ticketDesc.trim());
    setTicketTitle('');
    setTicketDesc('');
  };

  const handleExternalContact = (params: {
    roomId: string;
    roomNumber: string;
    listingTitle: string;
    landlordName: string;
    method: ContactMethod;
  }) => {
    onTrackContact(params);
    const label =
      params.method === 'zalo'
        ? 'Zalo'
        : params.method === 'facebook_messenger'
        ? 'Facebook Messenger'
        : 'Gọi điện';
    setContactFeedback(
      `Đã ghi nhận lượt liên hệ qua ${label} tới ${params.landlordName} (${params.roomNumber}).`
    );
  };

  return (
    <div className="h-full overflow-y-auto p-6 bg-slate-50 dark:bg-[#0F172A]">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* TAB 1: TENANT DASHBOARD */}
        {activeTab === 'tenant_dashboard' && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 shadow-xs p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">Phòng đang thuê</p>
                <p className="text-2xl font-mono font-semibold text-slate-900 dark:text-slate-100 mt-1">
                  {room?.roomNumber ?? '—'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
                  {room?.name ?? 'Chưa gán phòng'}
                </p>
              </div>
              <div className="rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 shadow-xs p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">Tiền phòng cơ bản</p>
                <p className="text-2xl font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums mt-1">
                  {room ? formatVnd(room.monthlyRent) : '0 ₫'}
                </p>
                <p className="text-xs text-slate-500 mt-1 font-mono">
                  {room ? `${room.area} m² · Tầng ${room.floor}` : '—'}
                </p>
              </div>
              <div className="rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 shadow-xs p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">Cần thanh toán kỳ này</p>
                <p
                  className={`text-2xl font-mono font-semibold tabular-nums mt-1 ${
                    totalDue > 0
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {formatVnd(totalDue)}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {unpaidInvoices.length > 0
                    ? `${unpaidInvoices.length} hóa đơn chờ thanh toán`
                    : 'Đã hoàn tất mọi hóa đơn'}
                </p>
              </div>
              <div className="rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 shadow-xs p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">Phiếu hỗ trợ / bảo trì</p>
                <p className="text-2xl font-mono font-semibold text-slate-900 dark:text-slate-100 mt-1">
                  {myTickets.filter((t) => t.status !== 'dong' && t.status !== 'hoan_thanh').length}
                </p>
                <p className="text-xs text-slate-500 mt-1">Tổng {myTickets.length} yêu cầu đã gửi</p>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <section className="lg:col-span-7 rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 shadow-xs p-5 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-700/80 pb-4">
                  <div className="flex items-center gap-2.5">
                    <Home className="w-4 h-4 text-[#D4A853]" />
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Chi tiết Phòng &amp; Chi phí Tháng này
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {building.name} · {building.address}
                      </p>
                    </div>
                  </div>
                  {unpaidInvoices[0] && (
                    <button
                      type="button"
                      onClick={() => {
                        setCheckoutInvoiceId(unpaidInvoices[0].id);
                        onChangeTab('tenant_payments');
                      }}
                      className="px-3.5 py-2 rounded-lg bg-[#D4A853] hover:bg-[#E5B864] text-[#0F172A] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <CreditCard className="w-3.5 h-3.5" />
                      <span>Thanh toán ngay</span>
                    </button>
                  )}
                </div>

                {myInvoices[0] ? (
                  <div className="space-y-3 text-xs">
                    <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                      <span>
                        Hóa đơn gần nhất: Kỳ{' '}
                        <strong className="font-mono text-slate-900 dark:text-slate-100">
                          {myInvoices[0].period}
                        </strong>
                      </span>
                      <span
                        className={
                          myInvoices[0].status === 'da_thanh_toan'
                            ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                            : myInvoices[0].status === 'qua_han'
                            ? 'text-rose-600 dark:text-rose-400 font-medium'
                            : 'text-amber-600 dark:text-amber-400 font-medium'
                        }
                      >
                        {myInvoices[0].status === 'da_thanh_toan'
                          ? 'Đã thanh toán'
                          : myInvoices[0].status === 'qua_han'
                          ? 'Quá hạn thanh toán'
                          : 'Chờ thanh toán'}
                      </span>
                    </div>

                    <div className="divide-y divide-slate-200 dark:divide-slate-700/60 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700/80">
                      {myInvoices[0].items.map((item, idx) => (
                        <div key={idx} className="px-4 py-2.5 flex items-center justify-between">
                          <div>
                            <p className="text-slate-900 dark:text-slate-200 font-medium">{item.name}</p>
                            <p className="text-[11px] text-slate-500 font-mono">
                              {item.quantity} {item.unit} {item.notes ? `· ${item.notes}` : ''}
                            </p>
                          </div>
                          <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 font-medium whitespace-nowrap">
                            {formatVnd(item.total)}
                          </span>
                        </div>
                      ))}
                      <div className="px-4 py-3 flex items-center justify-between bg-slate-100/70 dark:bg-slate-800/40">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          Tổng cộng kỳ {myInvoices[0].period}
                        </span>
                        <span className="text-base font-mono font-semibold text-[#9A7422] dark:text-[#D4A853] tabular-nums whitespace-nowrap">
                          {formatVnd(myInvoices[0].totalAmount)}
                        </span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Chưa có hóa đơn nào cho phòng này.
                  </p>
                )}

                {room?.amenities && room.amenities.length > 0 && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-700/80">
                    <p className="text-xs text-slate-500 dark:text-slate-400 mb-2">
                      Tiện ích phòng đi kèm
                    </p>
                    <div className="flex flex-wrap gap-2 text-xs text-slate-700 dark:text-slate-200">
                      {room.amenities.map((a) => (
                        <span
                          key={a}
                          className="px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                        >
                          {a}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </section>

              <section className="lg:col-span-5 rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 shadow-xs p-5 space-y-4">
                <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-700/80 pb-3">
                  <Wrench className="w-4 h-4 text-[#D4A853]" />
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Báo sự cố kỹ thuật nhanh
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Đồng bộ trực tiếp cảnh báo tới Ban Quản lý
                    </p>
                  </div>
                </div>

                <form onSubmit={handleSubmitTicket} className="space-y-3 text-xs">
                  <input
                    type="text"
                    required
                    placeholder="Tiêu đề sự cố (VD: Đèn hành lang nhấp nháy, vòi nước rỉ...)"
                    value={ticketTitle}
                    onChange={(e) => setTicketTitle(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  />
                  <textarea
                    rows={3}
                    placeholder="Mô tả chi tiết và khung giờ thuận tiện để kỹ thuật viên kiểm tra..."
                    value={ticketDesc}
                    onChange={(e) => setTicketDesc(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="submit"
                    className="w-full py-2 rounded-lg bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white font-medium transition-colors"
                  >
                    Gửi yêu cầu bảo trì
                  </button>
                </form>

                {myTickets.length > 0 && (
                  <div className="pt-3 border-t border-slate-200 dark:border-slate-700/80 space-y-2">
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                      Yêu cầu gần đây
                    </p>
                    {myTickets.slice(0, 3).map((t) => (
                      <div
                        key={t.id}
                        className="p-3 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700/80 text-xs flex items-center justify-between gap-2"
                      >
                        <span className="text-slate-800 dark:text-slate-200 truncate">{t.title}</span>
                        <span className="font-mono text-[11px] text-[#9A7422] dark:text-[#D4A853] whitespace-nowrap">
                          {t.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="pt-3 border-t border-slate-200 dark:border-slate-700/80 space-y-2.5">
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                    Liên hệ trực tiếp Ban Quản Lý (Zalo / Messenger / Điện thoại)
                  </p>
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <a
                      href={buildExternalContactUrl({
                        method: 'zalo',
                        landlordPhone: '0912345678',
                      })}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() =>
                        handleExternalContact({
                          roomId: room?.id ?? tenant.roomId,
                          roomNumber: room?.roomNumber ?? tenant.roomId,
                          listingTitle: `${room?.name ?? 'Phòng đang thuê'} — ${building.name}`,
                          landlordName: 'Ban Quản Lý An Gia',
                          method: 'zalo',
                        })
                      }
                      className="py-2 px-2.5 rounded-lg bg-sky-50 dark:bg-sky-500/15 hover:bg-sky-100 dark:hover:bg-sky-500/25 border border-sky-200 dark:border-sky-500/35 text-sky-700 dark:text-sky-300 font-medium flex items-center justify-center gap-1.5"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>Nhắn Zalo</span>
                    </a>
                    <a
                      href={buildExternalContactUrl({
                        method: 'facebook_messenger',
                        landlordPhone: '0912345678',
                        facebookPage: 'angia.smarthome.hcm',
                      })}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() =>
                        handleExternalContact({
                          roomId: room?.id ?? tenant.roomId,
                          roomNumber: room?.roomNumber ?? tenant.roomId,
                          listingTitle: `${room?.name ?? 'Phòng đang thuê'} — ${building.name}`,
                          landlordName: 'Ban Quản Lý An Gia',
                          method: 'facebook_messenger',
                        })
                      }
                      className="py-2 px-2.5 rounded-lg bg-indigo-50 dark:bg-indigo-500/15 hover:bg-indigo-100 dark:hover:bg-indigo-500/25 border border-indigo-200 dark:border-indigo-500/35 text-indigo-700 dark:text-indigo-300 font-medium flex items-center justify-center gap-1.5"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Messenger</span>
                    </a>
                    <a
                      href={buildExternalContactUrl({
                        method: 'phone_call',
                        landlordPhone: '0912345678',
                      })}
                      onClick={() =>
                        handleExternalContact({
                          roomId: room?.id ?? tenant.roomId,
                          roomNumber: room?.roomNumber ?? tenant.roomId,
                          listingTitle: `${room?.name ?? 'Phòng đang thuê'} — ${building.name}`,
                          landlordName: 'Ban Quản Lý An Gia',
                          method: 'phone_call',
                        })
                      }
                      className="py-2 px-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 border border-emerald-200 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-300 font-medium flex items-center justify-center gap-1.5"
                    >
                      <PhoneCall className="w-3.5 h-3.5" />
                      <span>Gọi điện</span>
                    </a>
                  </div>
                  {contactFeedback && (
                    <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                      {contactFeedback}
                    </p>
                  )}
                </div>
              </section>
            </div>
          </>
        )}

        {/* TAB 2: TENANT ONLINE PAYMENTS */}
        {activeTab === 'tenant_payments' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <section className="lg:col-span-7 rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 shadow-xs overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-[#D4A853]" />
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Hóa đơn của tôi ({myInvoices.length})
                  </h2>
                </div>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Hỗ trợ MoMo · ZaloPay · VietQR
                </span>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-700/60">
                {myInvoices.map((inv) => {
                  const isPaid = inv.status === 'da_thanh_toan';
                  return (
                    <div
                      key={inv.id}
                      className="p-4 flex flex-wrap items-center justify-between gap-4 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                            Kỳ {inv.period}
                          </span>
                          <span className="text-slate-300 dark:text-slate-600">·</span>
                          <span className="text-slate-600 dark:text-slate-400">
                            Điện {inv.electricityCurr - inv.electricityPrev} kWh · Nước{' '}
                            {inv.waterCurr - inv.waterPrev} m³
                          </span>
                        </div>
                        <p className="text-slate-500 font-mono">
                          Hạn thanh toán: {inv.dueDate}
                          {inv.paidDate ? ` · Đã trả ngày ${inv.paidDate}` : ''}
                        </p>
                      </div>

                      <div className="flex items-center gap-3">
                        <div className="text-right">
                          <p className="text-sm font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
                            {formatVnd(inv.totalAmount)}
                          </p>
                          <p
                            className={`text-[11px] font-medium ${
                              isPaid
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : inv.status === 'qua_han'
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {isPaid
                              ? 'Đã thanh toán'
                              : inv.status === 'qua_han'
                              ? 'Quá hạn'
                              : 'Chưa thanh toán'}
                          </p>
                        </div>

                        {!isPaid && (
                          <button
                            type="button"
                            onClick={() => setCheckoutInvoiceId(inv.id)}
                            className="px-3.5 py-2 rounded-lg bg-[#D4A853] hover:bg-[#E5B864] text-[#0F172A] font-semibold whitespace-nowrap"
                          >
                            Thanh toán
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <div className="lg:col-span-5 space-y-6">
              {checkoutInvoice ? (
                <section className="rounded-xl bg-white dark:bg-[#1E293B] border border-[#D4A853]/60 shadow-xs p-5 space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700/80 pb-3">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Thanh toán Online — Kỳ {checkoutInvoice.period}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Phòng {room?.roomNumber ?? checkoutInvoice.roomId}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label="Đóng khung thanh toán"
                      onClick={() => setCheckoutInvoiceId(null)}
                      className="text-slate-400 hover:text-slate-900 dark:hover:text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
                    <span className="text-xs text-slate-600 dark:text-slate-400">
                      Số tiền thanh toán
                    </span>
                    <span className="text-lg font-mono font-semibold text-[#9A7422] dark:text-[#D4A853] tabular-nums">
                      {formatVnd(checkoutInvoice.totalAmount)}
                    </span>
                  </div>

                  <div className="space-y-2">
                    <p className="text-xs text-slate-600 dark:text-slate-400 font-medium">
                      Chọn phương thức thanh toán
                    </p>
                    {(['momo', 'zalopay', 'bank_transfer'] as PaymentMethod[]).map((method) => {
                      const m = PAYMENT_METHOD_META[method];
                      const active = selectedPayMethod === method;
                      return (
                        <button
                          key={method}
                          type="button"
                          onClick={() => setSelectedPayMethod(method)}
                          className={`w-full text-left p-3 rounded-lg border transition-colors flex items-center justify-between ${
                            active
                              ? 'bg-[#D4A853]/12 border-[#D4A853] text-slate-900 dark:text-slate-100'
                              : 'bg-slate-50 dark:bg-[#0F172A] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600'
                          }`}
                        >
                          <div>
                            <p className="text-xs font-semibold">{m.label}</p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {m.subtitle}
                            </p>
                          </div>
                          <span className="font-mono text-[11px] text-[#9A7422] dark:text-[#D4A853]">
                            {m.badge}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={handleConfirmPayment}
                    className="w-full py-2.5 rounded-lg bg-[#D4A853] hover:bg-[#E5B864] text-[#0F172A] text-xs font-semibold flex items-center justify-center gap-2"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      Xác nhận thanh toán qua {PAYMENT_METHOD_META[selectedPayMethod].label}
                    </span>
                  </button>
                </section>
              ) : (
                <section className="rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 shadow-xs p-5 text-xs text-slate-600 dark:text-slate-400">
                  Chọn nút <strong className="text-slate-900 dark:text-slate-200">Thanh toán</strong> ở hóa đơn chưa trả bên trái để thanh toán tức thì qua MoMo, ZaloPay hoặc VietQR.
                </section>
              )}

              <section className="rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 shadow-xs overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-700/80">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Lịch sử giao dịch của tôi ({myTransactions.length})
                  </h3>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-700/60 text-xs max-h-[280px] overflow-y-auto">
                  {myTransactions.length === 0 ? (
                    <p className="p-5 text-center text-slate-500">
                      Chưa có giao dịch thanh toán nào.
                    </p>
                  ) : (
                    myTransactions.map((tx) => (
                      <div key={tx.id} className="px-4 py-3 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-slate-800 dark:text-slate-200 font-medium truncate">
                            {tx.description}
                          </p>
                          <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                            {tx.referenceId} · {PAYMENT_METHOD_META[tx.method].badge}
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
        )}

        {/* TAB 3: WORKPLACE & RADIUS RENTAL SEARCH */}
        {activeTab === 'tenant_search' && (
          <div className="space-y-5">
            <section className="rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 shadow-xs p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Navigation className="w-4 h-4 text-[#D4A853]" />
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Tìm nhà trọ theo Địa chỉ &amp; Thời gian đi làm
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Tính khoảng cách Haversine và ước tính thời gian di chuyển giờ cao điểm từ nơi làm việc
                    </p>
                  </div>
                </div>
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  Tìm thấy {rankedListings.length} phòng phù hợp
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
                <label className="space-y-1 lg:col-span-2 block">
                  <span className="text-slate-600 dark:text-slate-400">Nơi làm việc / Điểm đến chính</span>
                  <select
                    value={workplaceId}
                    onChange={(e) => setWorkplaceId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  >
                    {HCMC_WORKPLACE_PRESETS.map((wp) => (
                      <option key={wp.id} value={wp.id}>
                        {wp.label} ({wp.district})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1 block">
                  <span className="text-slate-600 dark:text-slate-400">Từ khóa địa chỉ / tiện ích</span>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="VD: Quận 3, ban công..."
                      className="w-full pl-8 pr-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </label>

                <label className="space-y-1 block">
                  <span className="text-slate-600 dark:text-slate-400">
                    Bán kính tối đa:{' '}
                    <strong className="font-mono text-[#9A7422] dark:text-[#D4A853]">
                      {maxRadiusKm} km
                    </strong>
                  </span>
                  <input
                    type="range"
                    min={2}
                    max={18}
                    step={1}
                    value={maxRadiusKm}
                    onChange={(e) => setMaxRadiusKm(Number(e.target.value))}
                    className="w-full accent-[#D4A853] mt-2"
                  />
                </label>

                <label className="space-y-1 block">
                  <span className="text-slate-600 dark:text-slate-400">Sắp xếp theo</span>
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as 'commute' | 'distance' | 'price_asc')}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  >
                    <option value="commute">Đi làm nhanh nhất</option>
                    <option value="distance">Khoảng cách gần nhất</option>
                    <option value="price_asc">Giá thuê thấp nhất</option>
                  </select>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100 dark:border-slate-700/60 text-xs">
                <span className="text-slate-500 dark:text-slate-400">Loại phòng:</span>
                {(
                  [
                    ['all', 'Tất cả'],
                    ['chung_cu', 'Căn hộ / Studio'],
                    ['phong_tro', 'Phòng trọ'],
                    ['van_phong', 'Văn phòng'],
                  ] as [RoomType | 'all', string][]
                ).map(([typeKey, label]) => (
                  <button
                    key={typeKey}
                    type="button"
                    onClick={() => setRoomTypeFilter(typeKey)}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                      roomTypeFilter === typeKey
                        ? 'bg-[#D4A853] text-[#0F172A]'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {label}
                  </button>
                ))}

                <div className="ml-auto flex items-center gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Ngân sách tối đa:</span>
                  <select
                    value={maxPrice}
                    onChange={(e) => setMaxPrice(Number(e.target.value))}
                    className="px-2.5 py-1 rounded-md bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 font-mono"
                  >
                    <option value={5000000}>≤ 5.000.000 ₫</option>
                    <option value={7000000}>≤ 7.000.000 ₫</option>
                    <option value={10000000}>≤ 10.000.000 ₫</option>
                    <option value={15000000}>≤ 15.000.000 ₫</option>
                  </select>
                </div>
              </div>
            </section>

            {/* Search Result Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {rankedListings.map((item) => (
                <article
                  key={item.id}
                  className="rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 hover:border-[#D4A853] shadow-xs transition-colors p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono text-[#9A7422] dark:text-[#D4A853] font-semibold">
                        {item.roomNumber} · {item.district}
                      </span>
                      <span className="font-mono text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        ~{item.motorbikeMinutes} phút xe máy
                      </span>
                    </div>

                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                      {item.title}
                    </h3>

                    <p className="text-xs text-slate-600 dark:text-slate-400 flex items-start gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                      <span>{item.address}</span>
                    </p>

                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {item.amenities.slice(0, 3).map((a) => (
                        <span
                          key={a}
                          className="text-[11px] px-2 py-0.5 rounded bg-slate-100 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                        >
                          {a}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-200 dark:border-slate-700/80 flex items-center justify-between gap-2">
                    <div>
                      <p className="text-base font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                        {formatVnd(item.monthlyRent)}
                      </p>
                      <p className="text-[11px] text-slate-500 font-mono">
                        {item.area} m² · cách {item.distanceKm} km
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedListing(item)}
                      className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap"
                    >
                      Xem chi tiết
                    </button>
                  </div>
                </article>
              ))}
            </div>

            {/* Listing Detail Modal */}
            {selectedListing && (
              <div className="fixed inset-0 z-50 bg-slate-900/55 dark:bg-black/70 flex items-center justify-center p-4">
                <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700 shadow-xl p-6 space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-mono text-[#9A7422] dark:text-[#D4A853]">
                        {selectedListing.buildingName} · {selectedListing.roomNumber}
                      </p>
                      <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                        {selectedListing.title}
                      </h3>
                    </div>
                    <button
                      type="button"
                      aria-label="Đóng chi tiết phòng"
                      onClick={() => setSelectedListing(null)}
                      className="p-1 text-slate-400 hover:text-slate-900 dark:hover:text-white"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>

                  <p className="text-xs text-slate-600 dark:text-slate-400">{selectedListing.address}</p>

                  <div className="grid grid-cols-3 gap-3 text-xs">
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700">
                      <p className="text-slate-500">Giá thuê</p>
                      <p className="font-mono font-semibold text-[#9A7422] dark:text-[#D4A853] mt-1">
                        {formatVnd(selectedListing.monthlyRent)}
                      </p>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700">
                      <p className="text-slate-500">Đi làm xe máy</p>
                      <p className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 mt-1">
                        ~{selectedListing.motorbikeMinutes} phút
                      </p>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700">
                      <p className="text-slate-500">Khoảng cách</p>
                      <p className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-1">
                        {selectedListing.distanceKm} km ({selectedListing.area} m²)
                      </p>
                    </div>
                  </div>

                  <div className="text-xs text-slate-700 dark:text-slate-300 space-y-1 pt-2 border-t border-slate-200 dark:border-slate-700">
                    <p>
                      Điện:{' '}
                      <span className="font-mono text-slate-900 dark:text-slate-100">
                        {formatVnd(selectedListing.electricityRate)}/kWh
                      </span>{' '}
                      · Nước:{' '}
                      <span className="font-mono text-slate-900 dark:text-slate-100">
                        {formatVnd(selectedListing.waterRate)}/m³
                      </span>
                    </p>
                    <p>
                      Quản lý:{' '}
                      <span className="text-slate-900 dark:text-slate-100 font-medium">
                        {selectedListing.landlordName}
                      </span>{' '}
                      ({selectedListing.landlordPhone})
                    </p>
                  </div>

                  <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-700">
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                      Liên hệ trực tiếp chủ nhà để đặt lịch xem phòng (Zalo / Facebook Messenger / Điện thoại)
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <a
                        href={buildExternalContactUrl({
                          method: 'zalo',
                          landlordPhone: selectedListing.landlordPhone,
                        })}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() =>
                          handleExternalContact({
                            roomId: selectedListing.roomId ?? selectedListing.id,
                            roomNumber: selectedListing.roomNumber,
                            listingTitle: selectedListing.title,
                            landlordName: selectedListing.landlordName,
                            method: 'zalo',
                          })
                        }
                        className="py-2.5 px-3 rounded-lg bg-[#D4A853] hover:bg-[#E5B864] text-[#0F172A] text-xs font-semibold flex items-center justify-center gap-1.5"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>Nhắn tin qua Zalo</span>
                      </a>
                      <a
                        href={buildExternalContactUrl({
                          method: 'facebook_messenger',
                          landlordPhone: selectedListing.landlordPhone,
                          facebookPage: selectedListing.facebookPage,
                        })}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() =>
                          handleExternalContact({
                            roomId: selectedListing.roomId ?? selectedListing.id,
                            roomNumber: selectedListing.roomNumber,
                            listingTitle: selectedListing.title,
                            landlordName: selectedListing.landlordName,
                            method: 'facebook_messenger',
                          })
                        }
                        className="py-2.5 px-3 rounded-lg bg-indigo-50 dark:bg-indigo-500/20 hover:bg-indigo-100 dark:hover:bg-indigo-500/30 border border-indigo-200 dark:border-indigo-500/40 text-indigo-700 dark:text-indigo-200 text-xs font-semibold flex items-center justify-center gap-1.5"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Facebook Messenger</span>
                      </a>
                      <a
                        href={buildExternalContactUrl({
                          method: 'phone_call',
                          landlordPhone: selectedListing.landlordPhone,
                        })}
                        onClick={() =>
                          handleExternalContact({
                            roomId: selectedListing.roomId ?? selectedListing.id,
                            roomNumber: selectedListing.roomNumber,
                            listingTitle: selectedListing.title,
                            landlordName: selectedListing.landlordName,
                            method: 'phone_call',
                          })
                        }
                        className="py-2.5 px-3 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 border border-emerald-200 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-300 text-xs font-semibold flex items-center justify-center gap-1.5"
                      >
                        <PhoneCall className="w-3.5 h-3.5" />
                        <span>Gọi {selectedListing.landlordPhone}</span>
                      </a>
                    </div>
                    {contactFeedback && (
                      <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                        {contactFeedback}
                      </p>
                    )}
                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={() => setSelectedListing(null)}
                        className="px-3.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs text-slate-700 dark:text-slate-300"
                      >
                        Đóng
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
