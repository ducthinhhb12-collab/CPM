import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  MessageCircle,
  PhoneCall,
  Send,
  TrendingUp,
  Users,
} from 'lucide-react';
import type {
  ContactLog,
  ContactMethod,
  Invoice,
  Room,
  RoomStatus,
  Tenant,
  ZaloDispatchLog,
  ZaloRule,
} from '../types/cpm';
import { formatVnd } from '../utils/invoiceCalculator';
import {
  buildZaloDeepLink,
  normalizeVietnamPhone,
  renderZaloTemplate,
  selectZaloDispatchMethod,
} from '../utils/zaloHelpers';

interface ZaloChatViewProps {
  rooms: Room[];
  tenants: Tenant[];
  invoices: Invoice[];
  zaloRules: ZaloRule[];
  zaloLogs: ZaloDispatchLog[];
  contactLogs: ContactLog[];
  onDispatchZalo: (log: ZaloDispatchLog, roomId: string) => void;
  onUpdateRoomStatus: (roomId: string, status: RoomStatus) => void;
}

const METHOD_LABEL = {
  oa_api: 'Zalo OA API (Tương tác <7 ngày)',
  zns: 'ZNS Template (Theo SĐT)',
  zalo_me: 'Zalo.me Deep Link',
};

const CONTACT_METHOD_META: Record<ContactMethod, { label: string; colorClass: string }> = {
  zalo: { label: 'Nhắn Zalo', colorClass: 'text-sky-600 dark:text-sky-400' },
  facebook_messenger: { label: 'Facebook Messenger', colorClass: 'text-indigo-600 dark:text-indigo-400' },
  phone_call: { label: 'Gọi điện', colorClass: 'text-emerald-600 dark:text-emerald-400' },
};

export const ZaloChatView: React.FC<ZaloChatViewProps> = ({
  rooms,
  tenants,
  invoices,
  zaloRules,
  zaloLogs,
  contactLogs,
  onDispatchZalo,
  onUpdateRoomStatus,
}) => {
  const [selectedRuleId, setSelectedRuleId] = useState(zaloRules[0]?.id ?? '');
  const [targetRoomId, setTargetRoomId] = useState(
    rooms.find((r) => r.tenantId)?.id ?? rooms[0]?.id ?? ''
  );
  const [customMessage, setCustomMessage] = useState('');
  const [batchFeedback, setBatchFeedback] = useState<string | null>(null);

  const selectedRule = zaloRules.find((r) => r.id === selectedRuleId) ?? zaloRules[0];
  const selectedRoom = rooms.find((r) => r.id === targetRoomId);
  const selectedTenant = selectedRoom
    ? tenants.find((t) => t.id === selectedRoom.tenantId)
    : undefined;
  const latestInvoice = selectedRoom
    ? invoices.find((i) => i.roomId === selectedRoom.id)
    : undefined;

  const renderedPreview = selectedRule
    ? renderZaloTemplate(customMessage || selectedRule.messageTemplate, {
        tenant_name: selectedTenant?.fullName ?? 'Quý cư dân',
        room: selectedRoom?.roomNumber ?? 'P.101',
        period: latestInvoice?.period ?? '2026-11',
        amount: formatVnd(latestInvoice?.totalAmount ?? selectedRoom?.monthlyRent ?? 0),
        due_date: latestInvoice?.dueDate ?? '05/12/2026',
      })
    : '';

  const dispatchMethod = selectedTenant ? selectZaloDispatchMethod(selectedTenant) : 'zalo_me';
  const deepLinkUrl = selectedTenant
    ? buildZaloDeepLink(selectedTenant.phone, renderedPreview)
    : '';

  const handleSendSingleZalo = () => {
    if (!selectedRoom || !selectedTenant || !selectedRule) return;
    const log: ZaloDispatchLog = {
      id: `zl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ruleId: selectedRule.id,
      roomNumber: selectedRoom.roomNumber,
      recipientName: selectedTenant.fullName,
      recipientPhone: normalizeVietnamPhone(selectedTenant.phone),
      method: dispatchMethod,
      content: renderedPreview,
      status: 'delivered',
      sentAt: new Date().toISOString(),
    };
    onDispatchZalo(log, selectedRoom.id);
    setBatchFeedback(
      `Đã gửi tin nhắn qua ${METHOD_LABEL[dispatchMethod]} tới ${selectedTenant.fullName} (${log.recipientPhone}).`
    );
  };

  const handleBatchUnpaidZalo = () => {
    const unpaid = invoices.filter((i) => i.status !== 'da_thanh_toan');
    if (unpaid.length === 0) {
      setBatchFeedback('Tất cả hóa đơn đều đã thanh toán — không có khách cần nhắc.');
      return;
    }
    const rule = zaloRules.find((r) => r.trigger === 'hoa_don_moi') ?? zaloRules[0];
    let count = 0;
    for (const inv of unpaid) {
      const room = rooms.find((r) => r.id === inv.roomId);
      const tenant = tenants.find((t) => t.id === inv.tenantId);
      if (!room || !tenant || !rule) continue;
      const method = selectZaloDispatchMethod(tenant);
      const content = renderZaloTemplate(rule.messageTemplate, {
        tenant_name: tenant.fullName,
        room: room.roomNumber,
        period: inv.period,
        amount: formatVnd(inv.totalAmount),
        due_date: inv.dueDate,
      });
      onDispatchZalo(
        {
          id: `zl-batch-${Date.now()}-${count}`,
          ruleId: rule.id,
          roomNumber: room.roomNumber,
          recipientName: tenant.fullName,
          recipientPhone: normalizeVietnamPhone(tenant.phone),
          method,
          content,
          status: 'delivered',
          sentAt: new Date().toISOString(),
        },
        room.id
      );
      count++;
    }
    setBatchFeedback(
      `Đã phát hàng loạt ${count} thông báo hóa đơn qua bộ định tuyến Zalo 2 lớp (OA/ZNS/Deep Link).`
    );
  };

  const contactStats = useMemo(() => {
    const byMethod: Record<ContactMethod, number> = {
      zalo: 0,
      facebook_messenger: 0,
      phone_call: 0,
    };
    const byRoom = new Map<string, { roomNumber: string; roomId: string; count: number }>();

    for (const log of contactLogs) {
      byMethod[log.method] = (byMethod[log.method] ?? 0) + 1;
      const curr = byRoom.get(log.roomNumber) ?? {
        roomNumber: log.roomNumber,
        roomId: log.roomId,
        count: 0,
      };
      curr.count += 1;
      byRoom.set(log.roomNumber, curr);
    }

    return {
      byMethod,
      topRooms: Array.from(byRoom.values()).sort((a, b) => b.count - a.count),
    };
  }, [contactLogs]);

  return (
    <div className="h-full overflow-y-auto p-6 bg-slate-50 dark:bg-[#0F172A]">
      <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Zalo 2-Layer Rule Engine & Batch Dispatcher */}
        <section className="lg:col-span-6 space-y-5">
          <div className="rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 shadow-xs p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-700/80 pb-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Điều phối Zalo 2 lớp (OA / ZNS / Deep Link)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Tự động xử lý giới hạn 7 ngày của Zalo OA và chuẩn hóa SĐT Việt Nam
                </p>
              </div>
              <button
                type="button"
                onClick={handleBatchUnpaidZalo}
                className="px-3 py-1.5 rounded-lg bg-[#D4A853] hover:bg-[#E5B864] text-[#0F172A] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
              >
                <Users className="w-3.5 h-3.5" />
                <span>Gửi hàng loạt chưa thanh toán</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1 block">
                <span className="text-slate-700 dark:text-slate-300">Mẫu tin tự động</span>
                <select
                  value={selectedRuleId}
                  onChange={(e) => {
                    setSelectedRuleId(e.target.value);
                    setCustomMessage('');
                  }}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                >
                  {zaloRules.map((rule) => (
                    <option key={rule.id} value={rule.id}>
                      {rule.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 block">
                <span className="text-slate-700 dark:text-slate-300">Phòng / Cư dân nhận</span>
                <select
                  value={targetRoomId}
                  onChange={(e) => setTargetRoomId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                >
                  {rooms
                    .filter((r) => r.tenantId)
                    .map((r) => {
                      const t = tenants.find((x) => x.id === r.tenantId);
                      return (
                        <option key={r.id} value={r.id}>
                          {r.roomNumber} — {t?.fullName}
                        </option>
                      );
                    })}
                </select>
              </label>
            </div>

            <label className="space-y-1 block text-xs">
              <span className="text-slate-700 dark:text-slate-300">
                Biến động hỗ trợ:{' '}
                <span className="font-mono text-slate-500 dark:text-slate-400">
                  {'{tenant_name} · {room} · {period} · {amount} · {due_date}'}
                </span>
              </span>
              <textarea
                rows={3}
                value={customMessage || selectedRule?.messageTemplate || ''}
                onChange={(e) => setCustomMessage(e.target.value)}
                className="w-full p-3 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-xs leading-relaxed"
              />
            </label>

            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700/80 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
                <span>
                  Kênh chọn tự động:{' '}
                  <strong className="text-[#9A7422] dark:text-[#D4A853]">
                    {METHOD_LABEL[dispatchMethod]}
                  </strong>
                </span>
                {selectedTenant && (
                  <span className="font-mono text-slate-700 dark:text-slate-300">
                    {normalizeVietnamPhone(selectedTenant.phone)}
                  </span>
                )}
              </div>
              <p className="text-slate-800 dark:text-slate-200 leading-relaxed">{renderedPreview}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleSendSingleZalo}
                className="px-4 py-2 rounded-lg bg-[#D4A853] hover:bg-[#E5B864] text-[#0F172A] text-xs font-semibold flex items-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Gửi &amp; Lưu nhật ký</span>
              </button>
              {deepLinkUrl && (
                <a
                  href={deepLinkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-xs font-medium flex items-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Mở zalo.me</span>
                </a>
              )}
            </div>

            {batchFeedback && (
              <p className="text-xs text-emerald-600 dark:text-emerald-400 pt-1">{batchFeedback}</p>
            )}
          </div>

          {/* Zalo Dispatch Log */}
          <div className="rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 shadow-xs overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Nhật ký gửi Zalo ({zaloLogs.length})
              </h3>
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                IndexedDB · Tenant Isolated
              </span>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-700/60 max-h-[240px] overflow-y-auto text-xs">
              {zaloLogs.length === 0 ? (
                <p className="p-6 text-center text-slate-500 dark:text-slate-400">
                  Chưa có tin nhắn Zalo nào được gửi trong phiên này.
                </p>
              ) : (
                zaloLogs.map((log) => (
                  <div key={log.id} className="p-3.5 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {log.roomNumber} · {log.recipientName}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {log.method.toUpperCase()} ·{' '}
                        {new Date(log.sentAt).toLocaleTimeString('vi-VN', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-400 line-clamp-2">{log.content}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>

        {/* Right: Contact Tracking Analytics */}
        <section className="lg:col-span-6 space-y-5">
          <div className="rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 shadow-xs p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700/80 pb-3">
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-[#D4A853]" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Theo dõi Lượt Liên hệ Khách thuê (Contact Tracking)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Ghi nhận hành động liên hệ Zalo / Messenger / Gọi điện (không lưu nội dung tin nhắn)
                  </p>
                </div>
              </div>
              <span className="font-mono text-sm font-semibold text-[#9A7422] dark:text-[#D4A853]">
                {contactLogs.length} lượt
              </span>
            </div>

            <div className="grid grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700/80">
                <p className="text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <MessageCircle className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                  <span>Zalo</span>
                </p>
                <p className="text-xl font-mono font-semibold text-slate-900 dark:text-slate-100 mt-1">
                  {contactStats.byMethod.zalo}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700/80">
                <p className="text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <MessageCircle className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span>Messenger</span>
                </p>
                <p className="text-xl font-mono font-semibold text-slate-900 dark:text-slate-100 mt-1">
                  {contactStats.byMethod.facebook_messenger}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700/80">
                <p className="text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <PhoneCall className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Gọi điện</span>
                </p>
                <p className="text-xl font-mono font-semibold text-slate-900 dark:text-slate-100 mt-1">
                  {contactStats.byMethod.phone_call}
                </p>
              </div>
            </div>

            {contactStats.topRooms.length > 0 && (
              <div className="space-y-2 pt-1">
                <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                  Lượt quan tâm theo phòng
                </p>
                <div className="space-y-1.5">
                  {contactStats.topRooms.slice(0, 4).map((item) => {
                    const room = rooms.find(
                      (r) => r.id === item.roomId || r.roomNumber === item.roomNumber
                    );
                    return (
                      <div
                        key={item.roomNumber}
                        className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700/80 flex items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {item.roomNumber}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400 ml-2">
                            {item.count} lượt khách thuê liên hệ
                          </span>
                        </div>
                        {room && room.status === 'trong' && (
                          <button
                            type="button"
                            onClick={() => onUpdateRoomStatus(room.id, 'da_thue')}
                            className="px-2.5 py-1 rounded bg-emerald-50 dark:bg-emerald-500/15 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-[11px] font-medium flex items-center gap-1 whitespace-nowrap"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Chốt đã thuê</span>
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Live Contact Log Feed */}
          <div className="rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 shadow-xs overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Nhật ký Khách thuê Liên hệ gần đây
              </h3>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Chỉ lưu sự kiện · Bảo mật nội dung
              </span>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-700/60 max-h-[320px] overflow-y-auto text-xs">
              {contactLogs.length === 0 ? (
                <p className="p-6 text-center text-slate-500 dark:text-slate-400">
                  Chưa có lượt liên hệ nào từ Cổng Khách thuê.
                </p>
              ) : (
                contactLogs.map((log) => {
                  const meta = CONTACT_METHOD_META[log.method];
                  return (
                    <div key={log.id} className="px-5 py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-slate-900 dark:text-slate-100 font-medium truncate">
                          {log.tenantName} →{' '}
                          <span className="font-mono text-[#9A7422] dark:text-[#D4A853]">
                            {log.roomNumber}
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {log.listingTitle}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className={`font-medium ${meta.colorClass}`}>{meta.label}</p>
                        <p className="text-[11px] font-mono text-slate-500">
                          {new Date(log.timestamp).toLocaleTimeString('vi-VN', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
