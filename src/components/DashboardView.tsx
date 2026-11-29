import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BellOff,
  CheckCheck,
  Clock,
  Eye,
  Layers,
  ShieldCheck,
} from 'lucide-react';
import type {
  BackupSnapshot,
  ContactLog,
  Device,
  Invoice,
  MaintenanceTicket,
  Room,
  SmartNotification,
  Tenant,
} from '../types/cpm';
import { formatVnd } from '../utils/invoiceCalculator';
import {
  filterVisibleNotifications,
  groupNotificationsBySourceAndRoom,
  isWithinQuietHours,
} from '../utils/notificationEngine';

interface DashboardViewProps {
  rooms: Room[];
  tenants: Tenant[];
  invoices: Invoice[];
  devices: Device[];
  maintenance: MaintenanceTicket[];
  notifications: SmartNotification[];
  backups: BackupSnapshot[];
  contactLogs: ContactLog[];
  quietHoursEnabled: boolean;
  onToggleQuietHours: () => void;
  onMarkNotificationRead: (id: string) => void;
  onMarkAllNotificationsRead: () => void;
  onJumpToRoom3D: (roomId: string) => void;
}

const ROOM_STATUS_STYLE: Record<Room['status'], { label: string; textClass: string }> = {
  da_thue: { label: 'Đang thuê', textClass: 'text-emerald-600 dark:text-emerald-400' },
  trong: { label: 'Trống', textClass: 'text-slate-500 dark:text-slate-400' },
  dat_coc: { label: 'Đặt cọc', textClass: 'text-sky-600 dark:text-sky-400' },
  bao_tri: { label: 'Bảo trì', textClass: 'text-rose-600 dark:text-rose-400' },
};

export const DashboardView: React.FC<DashboardViewProps> = ({
  rooms,
  tenants,
  invoices,
  devices,
  maintenance,
  notifications,
  backups,
  contactLogs,
  quietHoursEnabled,
  onToggleQuietHours,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onJumpToRoom3D,
}) => {
  const [groupMode, setGroupMode] = useState<'list' | 'grouped'>('list');

  const occupiedCount = rooms.filter((r) => r.status === 'da_thue').length;
  const occupancyRate = rooms.length > 0 ? Math.round((occupiedCount / rooms.length) * 100) : 0;

  const collectedRevenue = invoices
    .filter((i) => i.status === 'da_thanh_toan')
    .reduce((sum, i) => sum + i.paidAmount, 0);
  const pendingRevenue = invoices
    .filter((i) => i.status !== 'da_thanh_toan')
    .reduce((sum, i) => sum + (i.totalAmount - i.paidAmount), 0);

  const activeDevices = devices.filter((d) => d.status === 'on').length;
  const totalPowerWatts = devices.reduce((s, d) => s + (d.status === 'on' ? d.powerWatts : 0), 0);
  const openTickets = maintenance.filter((m) => m.status !== 'hoan_thanh' && m.status !== 'dong');

  const floorsDesc = useMemo(() => {
    const unique = Array.from(new Set(rooms.map((r) => r.floor)));
    if (unique.length === 0) return [4, 3, 2, 1];
    return unique.sort((a, b) => b - a);
  }, [rooms]);

  const currentHour = new Date().getHours();
  const visibleNotifications = filterVisibleNotifications(
    notifications,
    quietHoursEnabled,
    currentHour
  );
  const groupedNotifications = groupNotificationsBySourceAndRoom(visibleNotifications);

  return (
    <div className="h-full overflow-y-auto p-6 space-y-6 bg-slate-50 dark:bg-[#0F172A]">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* KPI Strip */}
        <section
          aria-label="Chỉ số vận hành tổng quan"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
        >
          <div className="p-5 rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-1.5">
            <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
              Tỷ lệ lấp đầy tòa nhà
            </p>
            <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {occupancyRate}%
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {occupiedCount}/{rooms.length} phòng ·{' '}
              {tenants.filter((t) => t.status === 'dang_thue').length} cư dân
            </p>
          </div>

          <div className="p-5 rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-1.5">
            <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
              Doanh thu đã thu kỳ này
            </p>
            <p className="text-2xl font-semibold font-mono tabular-nums text-[#9A7422] dark:text-[#D4A853]">
              {formatVnd(collectedRevenue)}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              Còn phải thu: {formatVnd(pendingRevenue)}
            </p>
          </div>

          <div className="p-5 rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-1.5">
            <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
              Hệ thống Smart Home
            </p>
            <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {activeDevices}/{devices.length} bật
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              Phụ tải hiện tại: {totalPowerWatts} W
            </p>
          </div>

          <div className="p-5 rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-1.5">
            <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
              Liên hệ khách &amp; Bảo trì
            </p>
            <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {contactLogs.length} lượt liên hệ
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {openTickets.length} phiếu bảo trì mở · {backups.length} bản sao lưu
            </p>
          </div>
        </section>

        {/* Main 2-Column Operations Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Floor-by-Floor Building Matrix */}
          <section className="lg:col-span-7 rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-[#D4A853]" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Sơ đồ Trạng thái Phòng theo Tầng
                </h2>
              </div>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Nhấp phòng để định vị trên 3D
              </span>
            </div>

            {rooms.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Tòa nhà của bạn chưa có phòng nào. Mở mục <strong>Phòng &amp; Khách</strong> để thêm phòng đầu tiên.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-700/80 max-h-[520px] overflow-y-auto">
                {floorsDesc.map((floor) => {
                  const floorRooms = rooms.filter((r) => r.floor === floor);
                  if (floorRooms.length === 0) return null;
                  return (
                    <div key={floor} className="p-4 flex flex-col sm:flex-row sm:items-center gap-3">
                      <div className="w-16 shrink-0 font-mono text-xs font-semibold text-slate-500 dark:text-slate-400">
                        Tầng {floor}
                      </div>
                      <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        {floorRooms.slice(0, 12).map((r) => {
                          const st = ROOM_STATUS_STYLE[r.status];
                          const tenant = tenants.find((t) => t.id === r.tenantId);
                          return (
                            <button
                              key={r.id}
                              type="button"
                              onClick={() => onJumpToRoom3D(r.id)}
                              className="text-left p-3 rounded-lg bg-slate-50 dark:bg-[#0F172A] hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700/80 hover:border-[#D4A853] transition-colors"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                                  {r.roomNumber}
                                </span>
                                <span className={`text-[11px] font-medium ${st.textClass}`}>
                                  {st.label}
                                </span>
                              </div>
                              <p className="text-xs text-slate-600 dark:text-slate-300 truncate mt-1">
                                {tenant ? tenant.fullName : 'Sẵn sàng cho thuê'}
                              </p>
                              <p className="text-[11px] text-slate-500 font-mono tabular-nums mt-1">
                                {formatVnd(r.monthlyRent)}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Smart Notification Center */}
          <section className="lg:col-span-5 rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Trung tâm Thông báo Thông minh
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Ưu tiên 3 cấp · Giờ yên lặng 22:00–07:00
                  {quietHoursEnabled && isWithinQuietHours(currentHour) ? ' (Đang lọc khẩn cấp)' : ''}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onToggleQuietHours}
                  className={`px-2.5 py-1 text-xs rounded-md border transition-colors flex items-center gap-1 whitespace-nowrap ${
                    quietHoursEnabled
                      ? 'bg-[#D4A853]/15 border-[#D4A853]/40 text-[#7C5B14] dark:text-[#E8C57B]'
                      : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <BellOff className="w-3.5 h-3.5" />
                  <span>Giờ yên lặng</span>
                </button>
                <button
                  type="button"
                  onClick={() => setGroupMode((m) => (m === 'list' ? 'grouped' : 'list'))}
                  className="px-2.5 py-1 text-xs rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
                >
                  {groupMode === 'list' ? 'Gom nhóm' : 'Danh sách'}
                </button>
                <button
                  type="button"
                  aria-label="Đánh dấu tất cả đã đọc"
                  onClick={onMarkAllNotificationsRead}
                  className="p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <CheckCheck className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-700/80 max-h-[380px] overflow-y-auto">
              {visibleNotifications.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  Không có cảnh báo nào cần xử lý lúc này.
                </div>
              ) : groupMode === 'list' ? (
                visibleNotifications.map((n) => (
                  <div
                    key={n.id}
                    className={`p-4 flex items-start justify-between gap-3 ${
                      n.read ? 'opacity-60' : ''
                    }`}
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 text-xs">
                        {n.priority === 1 && (
                          <AlertTriangle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                        )}
                        <span
                          className={
                            n.priority === 1
                              ? 'text-rose-600 dark:text-rose-400 font-semibold'
                              : n.priority === 2
                              ? 'text-amber-600 dark:text-amber-400 font-medium'
                              : 'text-slate-500 dark:text-slate-400'
                          }
                        >
                          Ưu tiên {n.priority}
                        </span>
                        <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                        <span className="text-slate-500 font-mono text-[11px]">
                          {new Date(n.createdAt).toLocaleTimeString('vi-VN', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                        {n.title}
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                        {n.message}
                      </p>
                    </div>
                    <div className="flex flex-col gap-1.5 shrink-0">
                      {n.roomId && (
                        <button
                          type="button"
                          onClick={() => onJumpToRoom3D(n.roomId!)}
                          className="px-2 py-1 text-[11px] font-medium rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center gap-1 whitespace-nowrap"
                        >
                          <Eye className="w-3 h-3" />
                          <span>3D</span>
                        </button>
                      )}
                      {!n.read && (
                        <button
                          type="button"
                          onClick={() => onMarkNotificationRead(n.id)}
                          className="px-2 py-1 text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                        >
                          Đã xem
                        </button>
                      )}
                    </div>
                  </div>
                ))
              ) : (
                groupedNotifications.map((grp) => (
                  <div key={grp.groupKey} className="p-4 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono text-slate-700 dark:text-slate-300">
                        {grp.groupKey}
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {grp.items.length} thông báo
                      </span>
                    </div>
                    {grp.items.map((item) => (
                      <p key={item.id} className="text-xs text-slate-600 dark:text-slate-300">
                        • {item.title}: {item.message}
                      </p>
                    ))}
                  </div>
                ))
              )}
            </div>

            {/* Latest Real-time Backup Summary Footer inside Card */}
            <div className="px-5 py-3 bg-slate-50 dark:bg-[#0F172A]/70 border-t border-slate-200 dark:border-slate-700/80 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>
                  Sao lưu gần nhất:{' '}
                  <span className="font-mono text-slate-800 dark:text-slate-200">
                    {backups[0]?.checksum ?? 'Đang khởi tạo'}
                  </span>
                </span>
              </div>
              <span className="flex items-center gap-1 font-mono text-[11px]">
                <Clock className="w-3 h-3" />
                {backups[0]
                  ? new Date(backups[0].createdAt).toLocaleTimeString('vi-VN', {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })
                  : '--:--'}
              </span>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
