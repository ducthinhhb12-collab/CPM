import React, { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Crown,
  Eye,
  Plus,
  Search,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  LandlordSubscription,
  Room,
  RoomStatus,
  RoomType,
  Tenant,
} from '../types/cpm';
import { formatVnd } from '../utils/invoiceCalculator';
import { toE164VietnamPhone } from '../utils/zaloHelpers';
import {
  canAddRoomUnderPlan,
  canAddTenantUnderPlan,
  resolveEffectiveSubscription,
  SUBSCRIPTION_PLANS,
} from '../utils/subscriptionEngine';
import { paginateItems } from '../utils/tenantIsolation';

interface RoomsTenantsViewProps {
  rooms: Room[];
  tenants: Tenant[];
  subscription: LandlordSubscription;
  onAddRoom: (room: Omit<Room, 'id' | 'buildingId' | 'updatedAt' | 'services'>) => void;
  onUpdateRoomStatus: (roomId: string, status: RoomStatus) => void;
  onDeleteRoom: (roomId: string) => void;
  onAssignTenant: (
    roomId: string,
    tenantInput: { fullName: string; phone: string; email?: string; cccd?: string }
  ) => void;
  onUnassignTenant: (roomId: string) => void;
  onJumpToRoom3D: (roomId: string) => void;
  onUpgradePlan: () => void;
}

const ROOM_TYPE_LABEL: Record<RoomType, string> = {
  chung_cu: 'Căn hộ',
  phong_tro: 'Phòng tiêu chuẩn',
  van_phong: 'Văn phòng',
  kho: 'Kho lưu trữ',
};

const ROOM_STATUS_LABEL: Record<RoomStatus, { text: string; color: string }> = {
  da_thue: { text: 'Đang thuê', color: 'text-emerald-600 dark:text-emerald-400' },
  trong: { text: 'Phòng trống', color: 'text-slate-600 dark:text-slate-400' },
  dat_coc: { text: 'Đã đặt cọc', color: 'text-sky-600 dark:text-sky-400' },
  bao_tri: { text: 'Bảo trì', color: 'text-rose-600 dark:text-rose-400' },
};

const PAGE_SIZE_OPTIONS = [10, 20, 50];

export const RoomsTenantsView: React.FC<RoomsTenantsViewProps> = ({
  rooms,
  tenants,
  subscription,
  onAddRoom,
  onUpdateRoomStatus,
  onDeleteRoom,
  onAssignTenant,
  onUnassignTenant,
  onJumpToRoom3D,
  onUpgradePlan,
}) => {
  const [search, setSearch] = useState('');
  const [floorFilter, setFloorFilter] = useState<number | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<RoomStatus | 'all'>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  // Create Room Modal State
  const [showAddRoom, setShowAddRoom] = useState(false);
  const [roomNumber, setRoomNumber] = useState('');
  const [roomName, setRoomName] = useState('');
  const [floor, setFloor] = useState(1);
  const [type, setType] = useState<RoomType>('chung_cu');
  const [area, setArea] = useState(35);
  const [monthlyRent, setMonthlyRent] = useState(6000000);
  const [roomFormError, setRoomFormError] = useState<string | null>(null);

  // Assign Tenant Modal State
  const [assigningRoomId, setAssigningRoomId] = useState<string | null>(null);
  const [tenantName, setTenantName] = useState('');
  const [tenantPhone, setTenantPhone] = useState('');
  const [tenantEmail, setTenantEmail] = useState('');
  const [tenantCccd, setTenantCccd] = useState('');
  const [tenantFormError, setTenantFormError] = useState<string | null>(null);

  const effectiveSub = resolveEffectiveSubscription(subscription);
  const activePlan = SUBSCRIPTION_PLANS[effectiveSub.planId];
  const roomQuota = canAddRoomUnderPlan(effectiveSub, rooms.length);
  const activeTenantCount = tenants.filter((t) => t.status !== 'da_chuyen_di').length;
  const tenantQuota = canAddTenantUnderPlan(effectiveSub, activeTenantCount);

  // Dynamic floors list so 1..N floors work smoothly for 20 / 100 / 1000 rooms
  const availableFloors = useMemo(() => {
    const floorSet = new Set<number>([1, 2, 3, 4]);
    rooms.forEach((r) => floorSet.add(r.floor));
    return Array.from(floorSet).sort((a, b) => a - b);
  }, [rooms]);

  // Index tenants by ID for O(1) lookup even with 1,000 rooms
  const tenantsById = useMemo(() => {
    const map = new Map<string, Tenant>();
    tenants.forEach((t) => map.set(t.id, t));
    return map;
  }, [tenants]);

  const filteredRooms = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rooms.filter((r) => {
      if (floorFilter !== 'all' && r.floor !== floorFilter) return false;
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (q) {
        const tenant = r.tenantId ? tenantsById.get(r.tenantId) : undefined;
        const matchRoom =
          r.roomNumber.toLowerCase().includes(q) ||
          r.name.toLowerCase().includes(q) ||
          (tenant && (tenant.fullName.toLowerCase().includes(q) || tenant.phone.includes(q)));
        if (!matchRoom) return false;
      }
      return true;
    });
  }, [rooms, floorFilter, statusFilter, search, tenantsById]);

  const paged = useMemo(
    () => paginateItems(filteredRooms, page, pageSize),
    [filteredRooms, page, pageSize]
  );

  const handleCreateRoom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomQuota.allowed) {
      setRoomFormError(roomQuota.reason ?? 'Đã đạt giới hạn phòng của gói hiện tại.');
      return;
    }
    const cleanedNumber = roomNumber.trim();
    const cleanedName = roomName.trim();
    if (!cleanedNumber || !cleanedName) {
      setRoomFormError('Vui lòng nhập đầy đủ mã phòng và tên phòng.');
      return;
    }
    if (rooms.some((r) => r.roomNumber.toLowerCase() === cleanedNumber.toLowerCase())) {
      setRoomFormError(`Mã phòng ${cleanedNumber} đã tồn tại trong tòa nhà.`);
      return;
    }
    if (area <= 0 || monthlyRent < 0) {
      setRoomFormError('Diện tích phải lớn hơn 0 và giá thuê không âm.');
      return;
    }

    onAddRoom({
      floor,
      roomNumber: cleanedNumber,
      name: cleanedName,
      type,
      area,
      monthlyRent,
      status: 'trong',
      isPublished: type !== 'kho',
      pin3D: {
        position: { x: 0, y: 1.6 + (floor - 1) * 3, z: 3.1 },
        scale: 1,
      },
      lastElectricityIndex: 0,
      lastWaterIndex: 0,
    });

    setRoomNumber('');
    setRoomName('');
    setRoomFormError(null);
    setShowAddRoom(false);
  };

  const handleAssignTenantSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!assigningRoomId) return;
    if (!tenantQuota.allowed) {
      setTenantFormError(tenantQuota.reason ?? 'Đã đạt giới hạn khách thuê của gói hiện tại.');
      return;
    }
    if (!tenantName.trim() || !tenantPhone.trim()) {
      setTenantFormError('Vui lòng nhập họ tên và số điện thoại khách thuê.');
      return;
    }
    const e164 = toE164VietnamPhone(tenantPhone);
    if (e164.length < 11) {
      setTenantFormError('Số điện thoại Việt Nam chưa hợp lệ (cần ít nhất 10 chữ số).');
      return;
    }

    onAssignTenant(assigningRoomId, {
      fullName: tenantName.trim(),
      phone: e164,
      email: tenantEmail.trim() || undefined,
      cccd: tenantCccd.trim() || undefined,
    });

    setAssigningRoomId(null);
    setTenantName('');
    setTenantPhone('');
    setTenantEmail('');
    setTenantCccd('');
    setTenantFormError(null);
  };

  return (
    <div className="h-full overflow-y-auto p-6 bg-slate-50 dark:bg-[#0F172A]">
      <div className="max-w-7xl mx-auto space-y-5">
        {/* Quota Banner */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 shadow-xs text-xs">
          <div className="flex flex-wrap items-center gap-3 text-slate-600 dark:text-slate-300">
            <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-[#9A7422] dark:text-[#D4A853]">
              <Crown className="w-3.5 h-3.5" />
              Gói {activePlan.name}
            </span>
            <span className="text-slate-300 dark:text-slate-600">·</span>
            <span>
              Phòng:{' '}
              <strong className="font-mono text-slate-900 dark:text-slate-100">
                {rooms.length} / {activePlan.maxRooms.toLocaleString('vi-VN')}
              </strong>
            </span>
            <span className="text-slate-300 dark:text-slate-600">·</span>
            <span>
              Khách thuê:{' '}
              <strong className="font-mono text-slate-900 dark:text-slate-100">
                {activeTenantCount} /{' '}
                {activePlan.maxTenants === -1 ? 'Không giới hạn' : activePlan.maxTenants}
              </strong>
            </span>
          </div>
          {!roomQuota.allowed && (
            <button
              type="button"
              onClick={onUpgradePlan}
              className="px-3 py-1 rounded-lg bg-[#D4A853] hover:bg-[#E5B864] text-[#0F172A] font-semibold"
            >
              Nâng cấp hạn mức phòng
            </button>
          )}
        </div>

        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                aria-label="Tìm kiếm phòng hoặc khách thuê"
                placeholder="Tìm mã phòng, tên khách hoặc SĐT..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                className="w-full pl-9 pr-3 py-2 text-sm rounded-lg bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#D4A853]"
              />
            </div>

            <div className="flex items-center gap-1 p-1 rounded-lg bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700 text-xs overflow-x-auto max-w-full">
              {(['all', ...availableFloors.slice(0, 6)] as const).map((fl) => (
                <button
                  key={String(fl)}
                  type="button"
                  onClick={() => {
                    setFloorFilter(fl);
                    setPage(1);
                  }}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                    floorFilter === fl
                      ? 'bg-slate-900 dark:bg-slate-700 text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {fl === 'all' ? 'Tất cả tầng' : `Tầng ${fl}`}
                </button>
              ))}
            </div>

            <select
              aria-label="Lọc theo trạng thái phòng"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as RoomStatus | 'all');
                setPage(1);
              }}
              className="px-3 py-2 text-xs rounded-lg bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 focus:outline-none focus:border-[#D4A853]"
            >
              <option value="all">Mọi trạng thái</option>
              <option value="da_thue">Đang thuê</option>
              <option value="trong">Phòng trống</option>
              <option value="dat_coc">Đã đặt cọc</option>
              <option value="bao_tri">Đang bảo trì</option>
            </select>
          </div>

          <button
            type="button"
            onClick={() => {
              setRoomFormError(roomQuota.allowed ? null : roomQuota.reason ?? null);
              setShowAddRoom(true);
            }}
            className="px-4 py-2 rounded-lg bg-[#D4A853] hover:bg-[#E5B864] text-[#0F172A] text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Thêm phòng mới</span>
          </button>
        </div>

        {/* High-Density Rooms & Tenants Table (Paginated for up to 1,000 rooms) */}
        <div className="rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-700/80 text-xs text-slate-500 dark:text-slate-400 font-medium bg-slate-50 dark:bg-[#0F172A]/60">
                  <th className="py-3 px-4">Phòng</th>
                  <th className="py-3 px-4">Loại &amp; Diện tích</th>
                  <th className="py-3 px-4">Khách thuê</th>
                  <th className="py-3 px-4 text-right">Giá thuê/tháng</th>
                  <th className="py-3 px-4">Trạng thái</th>
                  <th className="py-3 px-4 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60 text-sm">
                {paged.items.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                      {rooms.length === 0
                        ? 'Không gian dữ liệu của bạn hiện chưa có phòng nào. Nhấn "Thêm phòng mới" để bắt đầu.'
                        : 'Không tìm thấy phòng phù hợp với bộ lọc hiện tại.'}
                    </td>
                  </tr>
                ) : (
                  paged.items.map((room) => {
                    const tenant = room.tenantId ? tenantsById.get(room.tenantId) : undefined;
                    const st = ROOM_STATUS_LABEL[room.status];
                    return (
                      <tr
                        key={room.id}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-3 px-4">
                          <div className="font-mono text-xs font-semibold text-[#9A7422] dark:text-[#D4A853]">
                            {room.roomNumber} · Tầng {room.floor}
                          </div>
                          <div className="text-sm text-slate-900 dark:text-slate-100 font-medium mt-0.5">
                            {room.name}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-700 dark:text-slate-300">
                          <div>{ROOM_TYPE_LABEL[room.type]}</div>
                          <div className="text-slate-500 font-mono tabular-nums mt-0.5">
                            {room.area} m²
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          {tenant ? (
                            <div>
                              <div className="text-sm text-slate-900 dark:text-slate-100 font-medium">
                                {tenant.fullName}
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                                {tenant.phone}
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setAssigningRoomId(room.id)}
                              className="text-xs text-[#9A7422] dark:text-[#D4A853] hover:underline font-medium flex items-center gap-1 whitespace-nowrap"
                            >
                              <UserPlus className="w-3.5 h-3.5" />
                              <span>Gán khách thuê</span>
                            </button>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-sm text-slate-900 dark:text-slate-100">
                          {formatVnd(room.monthlyRent)}
                        </td>
                        <td className="py-3 px-4">
                          <select
                            aria-label={`Trạng thái phòng ${room.roomNumber}`}
                            value={room.status}
                            onChange={(e) => onUpdateRoomStatus(room.id, e.target.value as RoomStatus)}
                            className={`bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1 text-xs font-medium focus:outline-none focus:border-[#D4A853] ${st.color}`}
                          >
                            <option value="da_thue" className="text-slate-900 dark:text-slate-100">Đang thuê</option>
                            <option value="trong" className="text-slate-900 dark:text-slate-100">Phòng trống</option>
                            <option value="dat_coc" className="text-slate-900 dark:text-slate-100">Đã đặt cọc</option>
                            <option value="bao_tri" className="text-slate-900 dark:text-slate-100">Bảo trì</option>
                          </select>
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => onJumpToRoom3D(room.id)}
                              className="px-2.5 py-1 text-xs rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center gap-1 whitespace-nowrap"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>3D</span>
                            </button>
                            {tenant && (
                              <button
                                type="button"
                                onClick={() => onUnassignTenant(room.id)}
                                className="px-2 py-1 text-xs rounded-md text-slate-500 dark:text-slate-400 hover:text-amber-600 dark:hover:text-amber-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                              >
                                Trả phòng
                              </button>
                            )}
                            <button
                              type="button"
                              aria-label={`Xóa phòng ${room.roomNumber}`}
                              onClick={() => onDeleteRoom(room.id)}
                              className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer (Optimized for 20 / 100 / 1,000 rooms) */}
          <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-[#0F172A]/50 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-400">
            <div className="flex items-center gap-3">
              <span className="font-mono tabular-nums">
                Hiển thị {paged.totalItems === 0 ? 0 : paged.startIndex + 1}–{paged.endIndex} /{' '}
                {paged.totalItems} phòng
              </span>
              <select
                aria-label="Số phòng mỗi trang"
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                className="px-2 py-1 rounded bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-mono"
              >
                {PAGE_SIZE_OPTIONS.map((sz) => (
                  <option key={sz} value={sz}>
                    {sz} / trang
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={paged.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1E293B] disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Trang trước"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="px-2 font-mono tabular-nums">
                Trang {paged.page} / {paged.totalPages}
              </span>
              <button
                type="button"
                disabled={paged.page >= paged.totalPages}
                onClick={() => setPage((p) => Math.min(paged.totalPages, p + 1))}
                className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1E293B] disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Trang sau"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Add Room Modal */}
      {showAddRoom && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 dark:bg-black/70 flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-room-title"
            className="w-full max-w-md rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700 shadow-xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 id="add-room-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Thêm phòng mới vào tòa nhà
              </h3>
              <button
                type="button"
                aria-label="Đóng hộp thoại thêm phòng"
                onClick={() => setShowAddRoom(false)}
                className="text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateRoom} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1 block">
                  <span className="text-slate-700 dark:text-slate-300">Mã phòng *</span>
                  <input
                    type="text"
                    placeholder="VD: P.404"
                    value={roomNumber}
                    onChange={(e) => setRoomNumber(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="text-slate-700 dark:text-slate-300">Tầng</span>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={floor}
                    onChange={(e) => setFloor(Math.max(1, Number(e.target.value)))}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </label>
              </div>

              <label className="space-y-1 block">
                <span className="text-slate-700 dark:text-slate-300">Tên phòng *</span>
                <input
                  type="text"
                  placeholder="VD: Căn hộ Studio Bắc 404"
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                />
              </label>

              <div className="grid grid-cols-3 gap-3">
                <label className="space-y-1 block">
                  <span className="text-slate-700 dark:text-slate-300">Loại phòng</span>
                  <select
                    value={type}
                    onChange={(e) => setType(e.target.value as RoomType)}
                    className="w-full px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  >
                    <option value="chung_cu">Căn hộ</option>
                    <option value="phong_tro">Phòng trọ</option>
                    <option value="van_phong">Văn phòng</option>
                    <option value="kho">Kho</option>
                  </select>
                </label>
                <label className="space-y-1 block">
                  <span className="text-slate-700 dark:text-slate-300">Diện tích (m²)</span>
                  <input
                    type="number"
                    min={5}
                    value={area}
                    onChange={(e) => setArea(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="text-slate-700 dark:text-slate-300">Giá thuê (₫)</span>
                  <input
                    type="number"
                    min={0}
                    step={100000}
                    value={monthlyRent}
                    onChange={(e) => setMonthlyRent(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </label>
              </div>

              {roomFormError && (
                <p className="text-rose-600 dark:text-rose-400 text-xs">{roomFormError}</p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddRoom(false)}
                  className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={!roomQuota.allowed}
                  className="px-4 py-2 rounded-lg bg-[#D4A853] text-[#0F172A] font-semibold hover:bg-[#E5B864] disabled:opacity-50"
                >
                  Lưu phòng
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Assign Tenant Modal */}
      {assigningRoomId && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 dark:bg-black/70 flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="assign-tenant-title"
            className="w-full max-w-md rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700 shadow-xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 id="assign-tenant-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Gán khách thuê cho {rooms.find((r) => r.id === assigningRoomId)?.roomNumber}
              </h3>
              <button
                type="button"
                aria-label="Đóng hộp thoại gán khách thuê"
                onClick={() => setAssigningRoomId(null)}
                className="text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAssignTenantSubmit} className="space-y-3 text-xs">
              <label className="space-y-1 block">
                <span className="text-slate-700 dark:text-slate-300">Họ và tên khách thuê *</span>
                <input
                  type="text"
                  placeholder="VD: Nguyễn Văn An"
                  value={tenantName}
                  onChange={(e) => setTenantName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                />
              </label>
              <label className="space-y-1 block">
                <span className="text-slate-700 dark:text-slate-300">Số điện thoại (Zalo) *</span>
                <input
                  type="tel"
                  placeholder="VD: 0912345678 hoặc +84912345678"
                  value={tenantPhone}
                  onChange={(e) => setTenantPhone(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1 block">
                  <span className="text-slate-700 dark:text-slate-300">Email</span>
                  <input
                    type="email"
                    placeholder="khach@email.vn"
                    value={tenantEmail}
                    onChange={(e) => setTenantEmail(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="text-slate-700 dark:text-slate-300">Số CCCD</span>
                  <input
                    type="text"
                    placeholder="079094..."
                    value={tenantCccd}
                    onChange={(e) => setTenantCccd(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </label>
              </div>

              {tenantFormError && (
                <p className="text-rose-600 dark:text-rose-400 text-xs">{tenantFormError}</p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAssigningRoomId(null)}
                  className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-[#D4A853] text-[#0F172A] font-semibold hover:bg-[#E5B864]"
                >
                  Xác nhận nhận phòng
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
