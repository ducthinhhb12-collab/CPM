import React, { useState } from 'react';
import { AlertTriangle, Eye, Plus, Wrench } from 'lucide-react';
import type {
  MaintenancePriority,
  MaintenanceStatus,
  MaintenanceTicket,
  Room,
} from '../types/cpm';

interface MaintenanceViewProps {
  rooms: Room[];
  tickets: MaintenanceTicket[];
  onCreateTicket: (ticket: Omit<MaintenanceTicket, 'id' | 'createdAt'>) => void;
  onUpdateTicketStatus: (ticketId: string, status: MaintenanceStatus) => void;
  onJumpToRoom3D: (roomId: string) => void;
}

const PRIORITY_META: Record<MaintenancePriority, { label: string; colorClass: string }> = {
  khan_cap: { label: 'Khẩn cấp', colorClass: 'text-rose-600 dark:text-rose-400' },
  cao: { label: 'Cao', colorClass: 'text-amber-600 dark:text-amber-400' },
  trung_binh: { label: 'Trung bình', colorClass: 'text-sky-600 dark:text-sky-400' },
  thap: { label: 'Thấp', colorClass: 'text-slate-500 dark:text-slate-400' },
};

const STATUS_LABEL: Record<MaintenanceStatus, string> = {
  mo: 'Mở mới',
  dang_xu_ly: 'Đang xử lý',
  cho_vat_tu: 'Chờ vật tư',
  hoan_thanh: 'Hoàn thành',
  dong: 'Đã đóng',
};

export const MaintenanceView: React.FC<MaintenanceViewProps> = ({
  rooms,
  tickets,
  onCreateTicket,
  onUpdateTicketStatus,
  onJumpToRoom3D,
}) => {
  const [roomId, setRoomId] = useState(rooms[0]?.id ?? '');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<MaintenancePriority>('cao');
  const [assignedTo, setAssignedTo] = useState('Kỹ thuật viên Lê Văn Hùng');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!rooms.length) {
      setError('Vui lòng thêm phòng trước khi tạo phiếu bảo trì.');
      return;
    }
    if (!title.trim()) {
      setError('Vui lòng nhập tiêu đề sự cố bảo trì.');
      return;
    }
    onCreateTicket({
      roomId: roomId || rooms[0].id,
      title: title.trim(),
      description: description.trim() || 'Kiểm tra thực tế tại hiện trường.',
      priority,
      status: 'mo',
      assignedTo: assignedTo.trim() || 'Tổ kỹ thuật An Gia',
    });
    setTitle('');
    setDescription('');
    setError(null);
  };

  return (
    <div className="h-full overflow-y-auto p-6 bg-slate-50 dark:bg-[#0F172A]">
      <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Create Ticket Form */}
        <section className="lg:col-span-4 rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 shadow-xs p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-700/80 pb-3">
            <Plus className="w-4 h-4 text-[#D4A853]" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Tạo phiếu bảo trì mới
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Phiếu Cao/Khẩn cấp tự bật cảnh báo đỏ trên mô hình 3D
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3 text-xs">
            <label className="space-y-1 block">
              <span className="text-slate-700 dark:text-slate-300">Phòng gặp sự cố</span>
              <select
                value={roomId}
                onChange={(e) => setRoomId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              >
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.roomNumber} — {r.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 block">
              <span className="text-slate-700 dark:text-slate-300">Tiêu đề sự cố *</span>
              <input
                type="text"
                placeholder="VD: Rò rỉ nước van khóa lavabo"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              />
            </label>

            <label className="space-y-1 block">
              <span className="text-slate-700 dark:text-slate-300">Mô tả chi tiết</span>
              <textarea
                rows={3}
                placeholder="Ghi nhận hiện trạng và thiết bị liên quan..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full p-3 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1 block">
                <span className="text-slate-700 dark:text-slate-300">Mức độ ưu tiên</span>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as MaintenancePriority)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                >
                  <option value="khan_cap">Khẩn cấp</option>
                  <option value="cao">Cao</option>
                  <option value="trung_binh">Trung bình</option>
                  <option value="thap">Thấp</option>
                </select>
              </label>

              <label className="space-y-1 block">
                <span className="text-slate-700 dark:text-slate-300">Phụ trách</span>
                <input
                  type="text"
                  value={assignedTo}
                  onChange={(e) => setAssignedTo(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                />
              </label>
            </div>

            {error && <p className="text-rose-600 dark:text-rose-400">{error}</p>}

            <button
              type="submit"
              className="w-full py-2.5 rounded-lg bg-[#D4A853] hover:bg-[#E5B864] text-[#0F172A] font-semibold transition-colors"
            >
              Khởi tạo phiếu &amp; Cảnh báo 3D
            </button>
          </form>
        </section>

        {/* Ticket List */}
        <section className="lg:col-span-8 rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Wrench className="w-4 h-4 text-[#D4A853]" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Danh sách Phiếu bảo trì &amp; Work Orders ({tickets.length})
              </h2>
            </div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-700/80">
            {tickets.length === 0 ? (
              <p className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Chưa có phiếu bảo trì nào trong không gian dữ liệu của bạn.
              </p>
            ) : (
              tickets.map((t) => {
                const room = rooms.find((r) => r.id === t.roomId);
                const prio = PRIORITY_META[t.priority];
                return (
                  <div
                    key={t.id}
                    className="p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-semibold text-[#9A7422] dark:text-[#D4A853]">
                          {room?.roomNumber ?? t.roomId}
                        </span>
                        <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                        <span className={`font-medium flex items-center gap-1 ${prio.colorClass}`}>
                          {t.priority === 'khan_cap' && <AlertTriangle className="w-3.5 h-3.5" />}
                          {prio.label}
                        </span>
                        <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                        <span className="text-slate-600 dark:text-slate-400">{t.assignedTo}</span>
                        <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                        <span className="font-mono text-slate-500">
                          {new Date(t.createdAt).toLocaleDateString('vi-VN')}
                        </span>
                      </div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {t.title}
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                        {t.description}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <select
                        aria-label={`Trạng thái phiếu ${t.title}`}
                        value={t.status}
                        onChange={(e) =>
                          onUpdateTicketStatus(t.id, e.target.value as MaintenanceStatus)
                        }
                        className="px-2.5 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 focus:outline-none focus:border-[#D4A853]"
                      >
                        {(Object.keys(STATUS_LABEL) as MaintenanceStatus[]).map((st) => (
                          <option key={st} value={st}>
                            {STATUS_LABEL[st]}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => onJumpToRoom3D(t.roomId)}
                        className="px-2.5 py-1.5 text-xs rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center gap-1 whitespace-nowrap"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Xem 3D</span>
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
