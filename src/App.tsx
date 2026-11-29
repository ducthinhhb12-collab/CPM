import React, { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Box,
  Building2,
  Cloud,
  CreditCard,
  Crown,
  FileSpreadsheet,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Navigation,
  Server,
  ShieldCheck,
  Wrench,
  X,
} from 'lucide-react';
import type {
  ActiveTab,
  AuthSession,
  BackupSnapshot,
  ContactMethod,
  CPMWorkspaceData,
  Invoice,
  MaintenanceStatus,
  MaintenanceTicket,
  PaymentMethod,
  RentalListing,
  Room,
  RoomStatus,
  SubscriptionPlanId,
  TenantTab,
  UtilityReading,
  ZaloDispatchLog,
} from './types/cpm';
import {
  createSecondLandlordSeedWorkspace,
  createSeedWorkspace,
  DEFAULT_PARTNER_LISTINGS,
  DEFAULT_SUBSCRIPTION,
} from './data/seedData';
import { storageService } from './services/storageService';
import { eventBus } from './services/eventBus';
import {
  auth,
  fetchCloudBackupSnapshots,
  pushCloudBackupSnapshot,
  signInWithGoogle,
  signOutUser,
  syncRoomSnapshotToCloud,
  testFirestoreConnection,
  upsertUserProfile,
} from './services/firebase';
import { computeWorkspaceChecksum, validateBackupPayload } from './utils/backupChecksum';
import { formatVnd } from './utils/invoiceCalculator';
import {
  normalizeVietnamPhone,
  renderZaloTemplate,
  selectZaloDispatchMethod,
} from './utils/zaloHelpers';
import {
  canAddRoomUnderPlan,
  canAddTenantUnderPlan,
  createPaymentTransaction,
  SUBSCRIPTION_PLANS,
} from './utils/subscriptionEngine';
import {
  createContactLogEntry,
  loadSavedAuthSession,
  saveAuthSession,
} from './utils/authRegistry';
import {
  createIsolatedLandlordWorkspace,
  DEFAULT_DEMO_TENANT_ID,
  extractPublicListingsFromWorkspace,
  resolveWorkspaceTenantId,
  SECOND_DEMO_TENANT_ID,
  stampWorkspaceTenant,
} from './utils/tenantIsolation';
import { ErrorBoundary } from './components/ErrorBoundary';
import { DarkModeToggle } from './components/DarkModeToggle';
import { DashboardView } from './components/DashboardView';

const Viewport3D = React.lazy(() =>
  import('./components/Viewport3D').then((m) => ({ default: m.Viewport3D }))
);
import { RoomsTenantsView } from './components/RoomsTenantsView';
import { InvoicesView } from './components/InvoicesView';
import { ZaloChatView } from './components/ZaloChatView';
import { MaintenanceView } from './components/MaintenanceView';
import { DeploymentBackupView } from './components/DeploymentBackupView';
import { RolePortalGate } from './components/RolePortalGate';
import { TenantPortalView } from './components/TenantPortalView';
import { SubscriptionView } from './components/SubscriptionView';

const LANDLORD_NAV_ITEMS: Array<{
  id: ActiveTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'viewport3d', label: 'Trực quan 3D', icon: Box },
  { id: 'dashboard', label: 'Tổng quan', icon: LayoutDashboard },
  { id: 'rooms', label: 'Phòng & Khách', icon: Building2 },
  { id: 'invoices', label: 'Điện nước & Hóa đơn', icon: FileSpreadsheet },
  { id: 'zalo_chat', label: 'Zalo & Liên hệ', icon: MessageSquare },
  { id: 'maintenance', label: 'Bảo trì', icon: Wrench },
  { id: 'subscription', label: 'Gói quản lý & Phí', icon: Crown },
  { id: 'deployment', label: 'Triển khai & Sao lưu', icon: Server },
];

const TENANT_NAV_ITEMS: Array<{
  id: TenantTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'tenant_dashboard', label: 'Phòng & Chi phí', icon: Home },
  { id: 'tenant_payments', label: 'Thanh toán Online', icon: CreditCard },
  { id: 'tenant_search', label: 'Tìm nhà gần nơi làm', icon: Navigation },
];

function loadOrCreateWorkspaceForSession(session: AuthSession | null): CPMWorkspaceData {
  const tenantId = resolveWorkspaceTenantId(session);
  const stored = storageService.loadWorkspace(tenantId);

  if (stored && validateBackupPayload(stored)) {
    return stampWorkspaceTenant(
      {
        ...stored,
        version: Math.max(stored.version ?? 1, 4),
        subscription: stored.subscription ?? { ...DEFAULT_SUBSCRIPTION, ownerTenantId: tenantId },
        paymentTransactions: stored.paymentTransactions ?? [],
        partnerListings: stored.partnerListings ?? DEFAULT_PARTNER_LISTINGS,
        utilityReadings: stored.utilityReadings ?? [],
        contactLogs: stored.contactLogs ?? [],
      },
      tenantId
    );
  }

  if (tenantId === DEFAULT_DEMO_TENANT_ID) {
    const demoA = createSeedWorkspace();
    storageService.saveWorkspace(demoA, tenantId);
    storageService.syncPublicListingsForTenant(
      tenantId,
      extractPublicListingsFromWorkspace(demoA, 'Ban Quản Lý An Gia — Quận 3')
    );
    return demoA;
  }

  if (tenantId === SECOND_DEMO_TENANT_ID) {
    const demoB = createSecondLandlordSeedWorkspace();
    storageService.saveWorkspace(demoB, tenantId);
    storageService.syncPublicListingsForTenant(
      tenantId,
      extractPublicListingsFromWorkspace(demoB, 'Trần Thị B — An Gia Garden')
    );
    return demoB;
  }

  const fresh = createIsolatedLandlordWorkspace({
    tenantId,
    ownerName: session?.fullName ?? 'Chủ nhà An Gia',
    partnerListings: DEFAULT_PARTNER_LISTINGS,
  });
  storageService.saveWorkspace(fresh, tenantId);
  return fresh;
}

function CPMAppShell() {
  const [authSession, setAuthSession] = useState<AuthSession | null>(() => loadSavedAuthSession());
  const activeTenantNamespace = resolveWorkspaceTenantId(authSession);

  const [workspace, setWorkspace] = useState<CPMWorkspaceData>(() =>
    loadOrCreateWorkspaceForSession(loadSavedAuthSession())
  );
  const [publicDirectory, setPublicDirectory] = useState<RentalListing[]>(() =>
    storageService.loadPublicListingsDirectory()
  );

  const [activeTenantId, setActiveTenantId] = useState<string>(
    () => loadSavedAuthSession()?.tenantId ?? 'ten-03'
  );
  const [activeTab, setActiveTab] = useState<ActiveTab>('viewport3d');
  const [tenantTab, setTenantTab] = useState<TenantTab>('tenant_dashboard');
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [zaloLogs, setZaloLogs] = useState<ZaloDispatchLog[]>([]);
  const [backups, setBackups] = useState<Array<BackupSnapshot & { data?: CPMWorkspaceData }>>([]);

  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMessage(null), 3800);
  }, []);

  // Reload isolated tenant workspace, IndexedDB Zalo logs & backups whenever active tenant namespace changes
  useEffect(() => {
    const nextWs = loadOrCreateWorkspaceForSession(authSession);
    setWorkspace(nextWs);
    setSelectedRoomId(null);
    setPublicDirectory(storageService.loadPublicListingsDirectory());

    storageService.getAllZaloLogs(activeTenantNamespace).then(setZaloLogs);
    storageService.listLocalBackups(activeTenantNamespace).then((list) => {
      if (list.length > 0) {
        setBackups(list);
      } else {
        const initialSnap: BackupSnapshot = {
          id: `bkp-init-${activeTenantNamespace}-${Date.now()}`,
          ownerTenantId: activeTenantNamespace,
          label: `Khởi tạo không gian dữ liệu (${nextWs.building.name})`,
          trigger: 'realtime',
          roomCount: nextWs.rooms.length,
          tenantCount: nextWs.tenants.length,
          invoiceCount: nextWs.invoices.length,
          ticketCount: nextWs.maintenance.length,
          checksum: computeWorkspaceChecksum(nextWs),
          cloudSynced: false,
          createdAt: new Date().toISOString(),
        };
        void storageService.saveLocalBackupSnapshot(initialSnap, nextWs, activeTenantNamespace);
        setBackups([{ ...initialSnap, data: nextWs }]);
      }
    });
  }, [authSession, activeTenantNamespace]);

  // Boot: verify Firestore connection, subscribe to Firebase Auth + cross-tab Event Bus (tenant-scoped)
  useEffect(() => {
    void testFirestoreConnection();

    const unsubAuth = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser && nextUser.emailVerified) {
        try {
          await upsertUserProfile(
            nextUser.uid,
            nextUser.displayName || nextUser.email || 'Quản trị viên An Gia',
            workspace.building.name
          );
          const cloudSnaps = await fetchCloudBackupSnapshots(nextUser.uid);
          if (cloudSnaps.length > 0) {
            setBackups((prev) => {
              const map = new Map<string, BackupSnapshot & { data?: CPMWorkspaceData }>();
              prev.forEach((b) => map.set(b.id, b));
              cloudSnaps.forEach((c) => {
                if (!map.has(c.id)) map.set(c.id, c);
              });
              return Array.from(map.values()).sort(
                (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
              );
            });
          }
        } catch (err) {
          console.error('Cloud profile sync warning:', err);
        }
      }
    });

    const unsubBus = eventBus.subscribe((evt) => {
      if (evt.type === 'WORKSPACE_SYNCED') {
        const payload = evt.payload as { tenantId?: string } | undefined;
        if (!payload?.tenantId || payload.tenantId === activeTenantNamespace) {
          const latest = storageService.loadWorkspace(activeTenantNamespace);
          if (latest && validateBackupPayload(latest)) {
            setWorkspace(stampWorkspaceTenant(latest, activeTenantNamespace));
          }
        }
        setPublicDirectory(storageService.loadPublicListingsDirectory());
      } else if (evt.type === 'ZALO_DISPATCHED') {
        storageService.getAllZaloLogs(activeTenantNamespace).then(setZaloLogs);
      }
    });

    return () => {
      unsubAuth();
      unsubBus();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTenantNamespace]);

  // Core state mutation pipeline: strictly scoped to activeTenantNamespace
  const commitWorkspace = useCallback(
    (updater: (prev: CPMWorkspaceData) => CPMWorkspaceData, backupLabel?: string) => {
      setWorkspace((prev) => {
        const next: CPMWorkspaceData = stampWorkspaceTenant(
          {
            ...updater(prev),
            updatedAt: new Date().toISOString(),
          },
          activeTenantNamespace
        );
        storageService.saveWorkspace(next, activeTenantNamespace);

        // Sync only explicitly published vacant rooms to public search directory
        const pubListings = extractPublicListingsFromWorkspace(
          next,
          authSession?.fullName ?? next.building.name
        );
        storageService.syncPublicListingsForTenant(activeTenantNamespace, pubListings);
        setPublicDirectory(storageService.loadPublicListingsDirectory());

        eventBus.post('WORKSPACE_SYNCED', {
          tenantId: activeTenantNamespace,
          updatedAt: next.updatedAt,
        });

        if (next.autoBackupEnabled && backupLabel) {
          const snap: BackupSnapshot = {
            id: `bkp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            ownerTenantId: activeTenantNamespace,
            label: backupLabel,
            trigger: 'realtime',
            roomCount: next.rooms.length,
            tenantCount: next.tenants.length,
            invoiceCount: next.invoices.length,
            ticketCount: next.maintenance.length,
            checksum: computeWorkspaceChecksum(next),
            cloudSynced: Boolean(auth.currentUser?.emailVerified),
            createdAt: new Date().toISOString(),
          };
          void storageService.saveLocalBackupSnapshot(snap, next, activeTenantNamespace);
          setBackups((bPrev) => [{ ...snap, data: next }, ...bPrev].slice(0, 30));

          if (auth.currentUser?.emailVerified) {
            void pushCloudBackupSnapshot(auth.currentUser.uid, snap).catch(() => {});
          }
        }
        return next;
      });
    },
    [activeTenantNamespace, authSession?.fullName]
  );

  // Handlers
  const handleToggleDevice = (deviceId: string) => {
    commitWorkspace((prev) => {
      const devices = prev.devices.map((d) => {
        if (d.id !== deviceId) return d;
        const nextStatus: 'on' | 'off' =
          d.status === 'error' || d.status === 'warning'
            ? 'on'
            : d.status === 'on'
            ? 'off'
            : 'on';
        return { ...d, status: nextStatus, lastSeen: new Date().toISOString() };
      });
      return { ...prev, devices };
    }, 'Cập nhật trạng thái thiết bị Smart Home');
    eventBus.post('DEVICE_TOGGLED', { deviceId });
  };

  const handlePinRoom3D = (roomId: string, pos: { x: number; y: number; z: number }) => {
    let updatedRoom: Room | undefined;
    commitWorkspace((prev) => {
      const rooms = prev.rooms.map((r) => {
        if (r.id !== roomId) return r;
        updatedRoom = {
          ...r,
          pin3D: { ...r.pin3D, position: pos },
          updatedAt: new Date().toISOString(),
        };
        return updatedRoom;
      });
      return { ...prev, rooms };
    }, `Cập nhật ghim 3D phòng ${roomId}`);

    if (updatedRoom && auth.currentUser?.emailVerified) {
      void syncRoomSnapshotToCloud(auth.currentUser.uid, updatedRoom).catch(() => {});
    }
    showToast(`Đã lưu tọa độ ghim 3D mới (X:${pos.x}, Y:${pos.y}, Z:${pos.z}).`);
  };

  const handleAddRoom = (input: Omit<Room, 'id' | 'buildingId' | 'updatedAt' | 'services'>) => {
    const quota = canAddRoomUnderPlan(workspace.subscription, workspace.rooms.length);
    if (!quota.allowed) {
      showToast(quota.reason ?? 'Đã đạt giới hạn số phòng của gói hiện tại.');
      setActiveTab('subscription');
      return;
    }

    const newRoom: Room = {
      ...input,
      id: `room-${Date.now().toString(36)}`,
      ownerTenantId: activeTenantNamespace,
      buildingId: workspace.building.id,
      services: [
        { name: 'Internet cáp quang', price: 150000 },
        { name: 'Vệ sinh & Rác', price: 60000 },
      ],
      updatedAt: new Date().toISOString(),
    };
    commitWorkspace(
      (prev) => ({ ...prev, rooms: [...prev.rooms, newRoom] }),
      `Thêm phòng ${newRoom.roomNumber}`
    );
    if (auth.currentUser?.emailVerified) {
      void syncRoomSnapshotToCloud(auth.currentUser.uid, newRoom).catch(() => {});
    }
    showToast(`Đã thêm phòng ${newRoom.roomNumber} vào dữ liệu riêng của bạn.`);
  };

  const handleUpdateRoomStatus = (roomId: string, status: RoomStatus) => {
    commitWorkspace(
      (prev) => ({
        ...prev,
        rooms: prev.rooms.map((r) =>
          r.id === roomId
            ? { ...r, status, isPublished: status === 'trong' && r.type !== 'kho', updatedAt: new Date().toISOString() }
            : r
        ),
      }),
      `Đổi trạng thái phòng ${roomId}`
    );
  };

  const handleDeleteRoom = (roomId: string) => {
    commitWorkspace(
      (prev) => ({
        ...prev,
        rooms: prev.rooms.filter((r) => r.id !== roomId),
        devices: prev.devices.filter((d) => d.roomId !== roomId),
      }),
      `Xóa phòng ${roomId}`
    );
    if (selectedRoomId === roomId) setSelectedRoomId(null);
    showToast('Đã xóa phòng khỏi danh sách quản lý.');
  };

  const handleAssignTenant = (
    roomId: string,
    tenantInput: { fullName: string; phone: string; email?: string; cccd?: string }
  ) => {
    const activeCount = workspace.tenants.filter((t) => t.status !== 'da_chuyen_di').length;
    const quota = canAddTenantUnderPlan(workspace.subscription, activeCount);
    if (!quota.allowed) {
      showToast(quota.reason ?? 'Đã đạt giới hạn khách thuê của gói hiện tại.');
      setActiveTab('subscription');
      return;
    }

    const newTenantId = `ten-${Date.now().toString(36)}`;
    commitWorkspace(
      (prev) => ({
        ...prev,
        tenants: [
          ...prev.tenants,
          {
            id: newTenantId,
            ownerTenantId: activeTenantNamespace,
            fullName: tenantInput.fullName,
            phone: tenantInput.phone,
            email: tenantInput.email,
            cccd: tenantInput.cccd,
            moveInDate: new Date().toISOString().slice(0, 10),
            roomId,
            status: 'dang_thue',
          },
        ],
        rooms: prev.rooms.map((r) =>
          r.id === roomId ? { ...r, tenantId: newTenantId, status: 'da_thue', isPublished: false } : r
        ),
      }),
      `Gán khách thuê ${tenantInput.fullName}`
    );
    showToast(`Đã gán khách ${tenantInput.fullName} nhận phòng.`);
  };

  const handleUnassignTenant = (roomId: string) => {
    commitWorkspace(
      (prev) => ({
        ...prev,
        rooms: prev.rooms.map((r) =>
          r.id === roomId ? { ...r, tenantId: undefined, status: 'trong', isPublished: r.type !== 'kho' } : r
        ),
        tenants: prev.tenants.map((t) =>
          t.roomId === roomId ? { ...t, status: 'da_chuyen_di' } : t
        ),
      }),
      `Trả phòng ${roomId}`
    );
    showToast('Đã cập nhật trạng thái trả phòng.');
  };

  const handleCreateInvoice = (
    invoice: Invoice,
    newElecIndex: number,
    newWaterIndex: number,
    readingRecord?: UtilityReading
  ) => {
    commitWorkspace(
      (prev) => ({
        ...prev,
        invoices: [{ ...invoice, ownerTenantId: activeTenantNamespace }, ...prev.invoices],
        utilityReadings: readingRecord
          ? [{ ...readingRecord, ownerTenantId: activeTenantNamespace }, ...prev.utilityReadings]
          : prev.utilityReadings,
        rooms: prev.rooms.map((r) =>
          r.id === invoice.roomId
            ? { ...r, lastElectricityIndex: newElecIndex, lastWaterIndex: newWaterIndex }
            : r
        ),
        notifications: [
          {
            id: `nt-${Date.now()}`,
            type: 'info',
            title: `Hóa đơn mới kỳ ${invoice.period}`,
            message: `Đã lập hóa đơn tổng ${formatVnd(invoice.totalAmount)} (${readingRecord?.readingMethod === 'ocr' ? 'OCR Pro' : 'Nhập tay'}, hạn ${invoice.dueDate}).`,
            priority: 3,
            source: 'invoice',
            roomId: invoice.roomId,
            read: false,
            createdAt: new Date().toISOString(),
          },
          ...prev.notifications,
        ],
      }),
      `Xuất hóa đơn ${invoice.id}`
    );
    showToast(
      `Đã xuất hóa đơn kỳ ${invoice.period} (${formatVnd(invoice.totalAmount)}) — ${readingRecord?.readingMethod === 'ocr' ? 'chốt bằng OCR Pro' : 'nhập tay'}.`
    );
  };

  const handleMarkInvoicePaid = (invoiceId: string) => {
    commitWorkspace(
      (prev) => ({
        ...prev,
        invoices: prev.invoices.map((inv) =>
          inv.id === invoiceId
            ? {
                ...inv,
                status: 'da_thanh_toan',
                paidAmount: inv.totalAmount,
                paidDate: new Date().toISOString().slice(0, 10),
              }
            : inv
        ),
      }),
      `Xác nhận thu tiền hóa đơn ${invoiceId}`
    );
    showToast('Đã xác nhận thanh toán hóa đơn.');
  };

  const handleDispatchZalo = (log: ZaloDispatchLog, _roomId: string) => {
    const scopedLog: ZaloDispatchLog = { ...log, ownerTenantId: activeTenantNamespace };
    void storageService.saveZaloLog(scopedLog, activeTenantNamespace);
    setZaloLogs((prev) => [scopedLog, ...prev]);
    eventBus.post('ZALO_DISPATCHED', scopedLog);
  };

  const handleSendInvoiceZalo = (invoiceId: string) => {
    const inv = workspace.invoices.find((i) => i.id === invoiceId);
    if (!inv) return;
    const room = workspace.rooms.find((r) => r.id === inv.roomId);
    const tenant = workspace.tenants.find((t) => t.id === inv.tenantId);
    const rule = workspace.zaloRules[0];
    if (!room || !tenant || !rule) {
      showToast('Phòng này chưa có thông tin khách thuê để gửi Zalo.');
      return;
    }
    const content = renderZaloTemplate(rule.messageTemplate, {
      tenant_name: tenant.fullName,
      room: room.roomNumber,
      period: inv.period,
      amount: formatVnd(inv.totalAmount),
      due_date: inv.dueDate,
    });
    handleDispatchZalo(
      {
        id: `zl-inv-${Date.now()}`,
        ownerTenantId: activeTenantNamespace,
        ruleId: rule.id,
        roomNumber: room.roomNumber,
        recipientName: tenant.fullName,
        recipientPhone: normalizeVietnamPhone(tenant.phone),
        method: selectZaloDispatchMethod(tenant),
        content,
        status: 'delivered',
        sentAt: new Date().toISOString(),
      },
      room.id
    );
    showToast(`Đã gửi hóa đơn Zalo cho ${tenant.fullName} (${room.roomNumber}).`);
  };

  const handleCreateTicket = (input: Omit<MaintenanceTicket, 'id' | 'createdAt'>) => {
    const newTicket: MaintenanceTicket = {
      ...input,
      id: `mt-${Date.now().toString(36)}`,
      createdAt: new Date().toISOString(),
    };
    const isUrgent = input.priority === 'khan_cap' || input.priority === 'cao';
    commitWorkspace(
      (prev) => ({
        ...prev,
        maintenance: [newTicket, ...prev.maintenance],
        rooms: isUrgent
          ? prev.rooms.map((r) => (r.id === input.roomId ? { ...r, status: 'bao_tri' } : r))
          : prev.rooms,
        notifications: [
          {
            id: `nt-mt-${Date.now()}`,
            type: isUrgent ? 'error' : 'warning',
            title: `Bảo trì: ${input.title}`,
            message: `Phụ trách: ${input.assignedTo}`,
            priority: isUrgent ? 1 : 2,
            source: 'maintenance',
            roomId: input.roomId,
            read: false,
            createdAt: new Date().toISOString(),
          },
          ...prev.notifications,
        ],
      }),
      `Tạo phiếu bảo trì ${newTicket.id}`
    );
    showToast('Đã tạo phiếu bảo trì và đồng bộ cảnh báo trên mô hình 3D.');
  };

  const handleUpdateTicketStatus = (ticketId: string, status: MaintenanceStatus) => {
    commitWorkspace((prev) => {
      const target = prev.maintenance.find((t) => t.id === ticketId);
      const nextMaintenance = prev.maintenance.map((t) =>
        t.id === ticketId
          ? {
              ...t,
              status,
              resolvedAt:
                status === 'hoan_thanh' || status === 'dong'
                  ? new Date().toISOString()
                  : undefined,
            }
          : t
      );
      let nextRooms = prev.rooms;
      if (target && (status === 'hoan_thanh' || status === 'dong')) {
        const stillHasUrgent = nextMaintenance.some(
          (t) => t.roomId === target.roomId && t.status !== 'hoan_thanh' && t.status !== 'dong'
        );
        if (!stillHasUrgent) {
          nextRooms = prev.rooms.map((r) =>
            r.id === target.roomId && r.status === 'bao_tri'
              ? { ...r, status: r.tenantId ? 'da_thue' : 'trong' }
              : r
          );
        }
      }
      return { ...prev, maintenance: nextMaintenance, rooms: nextRooms };
    }, `Cập nhật phiếu bảo trì ${ticketId}`);
  };

  const handleManualBackup = () => {
    const snap: BackupSnapshot = {
      id: `bkp-manual-${Date.now()}`,
      ownerTenantId: activeTenantNamespace,
      label: `Sao lưu thủ công (${workspace.building.name})`,
      trigger: 'manual',
      roomCount: workspace.rooms.length,
      tenantCount: workspace.tenants.length,
      invoiceCount: workspace.invoices.length,
      ticketCount: workspace.maintenance.length,
      checksum: computeWorkspaceChecksum(workspace),
      cloudSynced: Boolean(auth.currentUser?.emailVerified),
      createdAt: new Date().toISOString(),
    };
    void storageService.saveLocalBackupSnapshot(snap, workspace, activeTenantNamespace);
    setBackups((prev) => [{ ...snap, data: workspace }, ...prev].slice(0, 30));
    if (auth.currentUser?.emailVerified) {
      void pushCloudBackupSnapshot(auth.currentUser.uid, snap).catch(() => {});
    }
    showToast(`Đã tạo bản sao lưu ${snap.checksum}.`);
  };

  const handleRestoreBackup = (data: CPMWorkspaceData, label: string) => {
    const stamped = stampWorkspaceTenant(data, activeTenantNamespace);
    storageService.saveWorkspace(stamped, activeTenantNamespace);
    setWorkspace(stamped);
    eventBus.post('WORKSPACE_SYNCED', { tenantId: activeTenantNamespace, restored: label });
    showToast(`Đã khôi phục dữ liệu từ bản sao lưu ${label}.`);
  };

  const handleImportJson = (raw: unknown): { ok: boolean; message: string } => {
    if (!validateBackupPayload(raw)) {
      return { ok: false, message: 'Cấu trúc tệp JSON không đúng chuẩn sao lưu An Gia / CPM.' };
    }
    handleRestoreBackup(raw, 'Tệp JSON tải lên');
    return { ok: true, message: 'Khôi phục dữ liệu vào không gian riêng của bạn thành công.' };
  };

  const handleSignInCloud = async () => {
    setAuthError(null);
    try {
      await signInWithGoogle();
      showToast('Đã kết nối tài khoản đám mây — bật sao lưu Firestore thời gian thực.');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Không thể đăng nhập Google.');
    }
  };

  const handleJumpToRoom3D = (roomId: string) => {
    setSelectedRoomId(roomId);
    setActiveTab('viewport3d');
  };

  const handleAuthenticated = (session: AuthSession) => {
    saveAuthSession(session);
    setAuthSession(session);
    if (session.tenantId) {
      setActiveTenantId(session.tenantId);
    }
    setActiveTab('viewport3d');
    setTenantTab('tenant_dashboard');
    showToast(
      `Đăng nhập thành công (${session.role === 'landlord' ? 'Chủ nhà' : 'Khách thuê'} · Namespace: ${resolveWorkspaceTenantId(session)}).`
    );
  };

  const handleLogout = async () => {
    saveAuthSession(null);
    setAuthSession(null);
    setMobileNavOpen(false);
    if (auth.currentUser) {
      await signOutUser().catch(() => {});
    }
  };

  const handleTenantPayInvoiceOnline = (invoiceId: string, method: PaymentMethod) => {
    const inv = workspace.invoices.find((i) => i.id === invoiceId);
    if (!inv || inv.status === 'da_thanh_toan') return;
    const room = workspace.rooms.find((r) => r.id === inv.roomId);
    const tenant = workspace.tenants.find((t) => t.id === (inv.tenantId ?? activeTenantId));
    const tx = createPaymentTransaction({
      userId: tenant?.id ?? activeTenantId,
      userName: tenant?.fullName ?? 'Khách thuê An Gia',
      roomNumber: room?.roomNumber,
      invoiceId: inv.id,
      type: 'rent_payment',
      amount: inv.totalAmount,
      method,
      description: `Thanh toán hóa đơn kỳ ${inv.period} — Phòng ${room?.roomNumber ?? inv.roomId}`,
    });

    commitWorkspace(
      (prev) => ({
        ...prev,
        invoices: prev.invoices.map((item) =>
          item.id === invoiceId
            ? {
                ...item,
                status: 'da_thanh_toan',
                paidAmount: item.totalAmount,
                paidDate: new Date().toISOString().slice(0, 10),
                paymentMethod: method,
              }
            : item
        ),
        paymentTransactions: [tx, ...prev.paymentTransactions],
        notifications: [
          {
            id: `nt-pay-${Date.now()}`,
            type: 'success',
            title: `Thanh toán online ${room?.roomNumber ?? inv.roomId}`,
            message: `${tx.userName} đã thanh toán ${formatVnd(tx.amount)} (${tx.referenceId}).`,
            priority: 2,
            source: 'payment',
            roomId: inv.roomId,
            read: false,
            createdAt: new Date().toISOString(),
          },
          ...prev.notifications,
        ],
      }),
      `Thanh toán online hóa đơn ${invoiceId}`
    );
    showToast(`Thanh toán thành công ${formatVnd(tx.amount)} · Mã GD ${tx.referenceId}`);
  };

  const handleTrackContact = (params: {
    roomId: string;
    roomNumber: string;
    listingTitle: string;
    landlordName: string;
    method: ContactMethod;
  }) => {
    const tenant = workspace.tenants.find((t) => t.id === activeTenantId);
    const entry = createContactLogEntry({
      tenantId: tenant?.id ?? authSession?.userId ?? 'tenant-guest',
      tenantName: authSession?.fullName ?? tenant?.fullName ?? 'Khách thuê An Gia',
      roomId: params.roomId,
      roomNumber: params.roomNumber,
      listingTitle: params.listingTitle,
      landlordId: activeTenantNamespace,
      landlordName: params.landlordName,
      method: params.method,
    });
    const methodLabel =
      params.method === 'zalo'
        ? 'Zalo'
        : params.method === 'facebook_messenger'
        ? 'Facebook Messenger'
        : 'Gọi điện';

    commitWorkspace(
      (prev) => ({
        ...prev,
        contactLogs: [entry, ...prev.contactLogs],
        notifications: [
          {
            id: `nt-contact-${Date.now()}`,
            type: 'info',
            title: `Liên hệ mới cho ${params.roomNumber} (${methodLabel})`,
            message: `${entry.tenantName} đã mở ${methodLabel} để liên hệ thuê phòng ${params.roomNumber}.`,
            priority: 2,
            source: 'system',
            roomId: params.roomId,
            read: false,
            createdAt: entry.timestamp,
          },
          ...prev.notifications,
        ],
      }),
      `Ghi nhận liên hệ ${methodLabel} phòng ${params.roomNumber}`
    );
  };

  const handleCreateTenantTicket = (roomId: string, title: string, description: string) => {
    handleCreateTicket({
      roomId,
      title,
      description: description || 'Yêu cầu bảo trì gửi từ Cổng Khách thuê.',
      priority: 'trung_binh',
      status: 'mo',
      assignedTo: 'Tổ bảo trì cơ điện',
    });
  };

  const handleActivatePlan = (planId: SubscriptionPlanId, method: PaymentMethod) => {
    const plan = SUBSCRIPTION_PLANS[planId];
    const now = new Date();
    const nextBilling = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
    const tx =
      plan.priceMonthly > 0
        ? createPaymentTransaction({
            userId: user?.uid ?? authSession?.userId ?? 'landlord-angia',
            userName: authSession?.fullName ?? user?.displayName ?? 'Ban Quản Lý An Gia',
            type: 'subscription_payment',
            amount: plan.priceMonthly,
            method,
            description: `Đăng ký gói An Gia ${plan.name} (1 tháng · ${plan.maxRooms} phòng)`,
            now,
          })
        : null;

    commitWorkspace(
      (prev) => ({
        ...prev,
        subscription: {
          ...prev.subscription,
          ownerTenantId: activeTenantNamespace,
          planId,
          status: 'active',
          subscriptionStartDate: now.toISOString(),
          nextBillingDate: plan.priceMonthly > 0 ? nextBilling : undefined,
          paymentMethod: plan.priceMonthly > 0 ? method : undefined,
          updatedAt: now.toISOString(),
        },
        paymentTransactions: tx ? [tx, ...prev.paymentTransactions] : prev.paymentTransactions,
      }),
      `Kích hoạt gói quản lý ${plan.name}`
    );
    showToast(
      tx
        ? `Đã kích hoạt gói ${plan.name} (${formatVnd(plan.priceMonthly)}/tháng · ${plan.maxRooms} phòng) · Mã ${tx.referenceId}`
        : `Đã chuyển sang gói ${plan.name} miễn phí (${plan.maxRooms} phòng).`
    );
  };

  const handleSimulateTrialExpiry = () => {
    const expiredDate = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    commitWorkspace(
      (prev) => ({
        ...prev,
        subscription: {
          ...prev.subscription,
          planId: 'free',
          status: 'expired',
          trialEndDate: expiredDate,
          updatedAt: new Date().toISOString(),
        },
      }),
      'Hết hạn dùng thử 30 ngày — tự động chuyển về gói Free (20 phòng)'
    );
    showToast('Kỳ dùng thử 30 ngày đã kết thúc — hệ thống tự động hạ về gói Free (tối đa 20 phòng).');
  };

  // Public Authentication Gate
  if (!authSession) {
    return (
      <RolePortalGate
        buildingName={workspace.building.name}
        buildingAddress={workspace.building.address}
        rooms={workspace.rooms}
        tenants={workspace.tenants}
        selectedTenantId={activeTenantId}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const activeRole = authSession.role;
  const activeTenant =
    workspace.tenants.find((t) => t.id === activeTenantId) ??
    workspace.tenants.find((t) => t.status === 'dang_thue') ??
    workspace.tenants[0];
  const activeTenantRoom = workspace.rooms.find((r) => r.id === activeTenant?.roomId);

  const currentLandlordNav = LANDLORD_NAV_ITEMS.find((item) => item.id === activeTab)!;
  const currentTenantNav = TENANT_NAV_ITEMS.find((item) => item.id === tenantTab)!;
  const currentHeaderTitle =
    activeRole === 'landlord' ? currentLandlordNav.label : currentTenantNav.label;
  const unreadNotifs = workspace.notifications.filter((n) => !n.read).length;

  return (
    <div className="h-screen w-screen flex bg-slate-50 dark:bg-[#0F172A] text-slate-900 dark:text-slate-100 overflow-hidden transition-colors duration-200">
      {/* Desktop Sidebar Navigation (240px) */}
      <aside className="hidden md:flex w-60 shrink-0 flex-col bg-white dark:bg-[#0F172A] border-r border-slate-200 dark:border-slate-800">
        <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center min-w-0">
            <span className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
              An Gia 3D
            </span>
            <span className="ml-2 text-xs font-mono font-semibold text-[#9A7422] dark:text-[#D4A853] truncate">
              {activeRole === 'landlord' ? 'Chủ nhà' : 'Khách thuê'}
            </span>
          </div>
          <span className="text-[10px] font-mono uppercase text-slate-500">
            {authSession.provider}
          </span>
        </div>

        <nav aria-label="Điều hướng chính An Gia 3D" className="flex-1 p-3 space-y-1 overflow-y-auto">
          {activeRole === 'landlord'
            ? LANDLORD_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#D4A853]/16 text-[#7C5B14] dark:text-[#F2D08B]'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active ? 'text-[#9A7422] dark:text-[#D4A853]' : 'text-slate-400 dark:text-slate-500'
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.id === 'dashboard' && unreadNotifs > 0 && (
                      <span className="font-mono text-xs text-[#9A7422] dark:text-[#D4A853] tabular-nums">
                        {unreadNotifs}
                      </span>
                    )}
                  </button>
                );
              })
            : TENANT_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = tenantTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTenantTab(item.id)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#D4A853]/16 text-[#7C5B14] dark:text-[#F2D08B]'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        active ? 'text-[#9A7422] dark:text-[#D4A853]' : 'text-slate-400 dark:text-slate-500'
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
        </nav>

        {/* Multi-Tenant Isolated Profile Card */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 text-xs space-y-1.5 bg-slate-50/70 dark:bg-[#0F172A]">
          <p className="font-semibold text-slate-900 dark:text-slate-200 truncate">
            {activeRole === 'landlord'
              ? authSession.fullName
              : `${activeTenant?.fullName ?? authSession.fullName} (${activeTenantRoom?.roomNumber ?? '—'})`}
          </p>
          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
            {authSession.email}
          </p>
          <p className="text-[10px] font-mono text-emerald-700 dark:text-emerald-400 flex items-center gap-1 truncate">
            <ShieldCheck className="w-3 h-3 shrink-0" />
            <span className="truncate">Isolated: {activeTenantNamespace}</span>
          </p>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div className="w-64 bg-white dark:bg-[#0F172A] border-r border-slate-200 dark:border-slate-800 flex flex-col">
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
              <span className="text-base font-bold text-slate-900 dark:text-slate-100">An Gia 3D</span>
              <button
                type="button"
                aria-label="Đóng thanh điều hướng"
                onClick={() => setMobileNavOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {activeRole === 'landlord'
                ? LANDLORD_NAV_ITEMS.map((item) => {
                    const Icon = item.icon;
                    const active = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setActiveTab(item.id);
                          setMobileNavOpen(false);
                        }}
                        className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium ${
                          active
                            ? 'bg-[#D4A853]/16 text-[#7C5B14] dark:text-[#F2D08B]'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })
                : TENANT_NAV_ITEMS.map((item) => {
                    const Icon = item.icon;
                    const active = tenantTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setTenantTab(item.id);
                          setMobileNavOpen(false);
                        }}
                        className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium ${
                          active
                            ? 'bg-[#D4A853]/16 text-[#7C5B14] dark:text-[#F2D08B]'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
            </nav>
          </div>
          <button
            type="button"
            aria-label="Đóng nền tối"
            onClick={() => setMobileNavOpen(false)}
            className="flex-1 bg-slate-900/50 dark:bg-black/60"
          />
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean 1-Row Top Bar with Dark Mode Toggle */}
        <header className="h-14 shrink-0 px-4 md:px-6 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Mở menu điều hướng"
              onClick={() => setMobileNavOpen(true)}
              className="md:hidden p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-500 hidden sm:inline whitespace-nowrap">
                {workspace.building.name}
              </span>
              <span className="text-slate-300 dark:text-slate-600 hidden sm:inline" aria-hidden="true">/</span>
              <h1 className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {currentHeaderTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <DarkModeToggle />

            {activeRole === 'landlord' && !user && (
              <button
                type="button"
                onClick={handleSignInCloud}
                className="px-3 py-1.5 rounded-lg bg-[#D4A853] hover:bg-[#E5B864] text-[#0F172A] text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <Cloud className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Đồng bộ Đám mây</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleLogout()}
              className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5 text-[#9A7422] dark:text-[#D4A853]" />
              <span>Đăng xuất</span>
            </button>
          </div>
        </header>

        {/* Auth Error Inline Notice if any */}
        {authError && (
          <div className="px-6 py-2 bg-rose-50 dark:bg-rose-500/15 border-b border-rose-200 dark:border-rose-500/30 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between">
            <span>{authError}</span>
            <button type="button" onClick={() => setAuthError(null)} className="underline">
              Đóng
            </button>
          </div>
        )}

        {/* Active Module Viewport */}
        <main className="flex-1 min-h-0 relative">
          {activeRole === 'tenant' && activeTenant ? (
            <TenantPortalView
              activeTab={tenantTab}
              onChangeTab={setTenantTab}
              building={workspace.building}
              userId={authSession.userId}
              tenant={activeTenant}
              room={activeTenantRoom}
              rooms={workspace.rooms}
              tenants={workspace.tenants}
              invoices={workspace.invoices}
              maintenance={workspace.maintenance}
              transactions={workspace.paymentTransactions}
              partnerListings={workspace.partnerListings}
              publicDirectoryListings={publicDirectory}
              onPayInvoiceOnline={handleTenantPayInvoiceOnline}
              onTrackContact={handleTrackContact}
              onCreateTenantTicket={handleCreateTenantTicket}
            />
          ) : (
            <>
              {activeTab === 'viewport3d' && (
                <React.Suspense
                  fallback={
                    <div className="h-full w-full flex flex-col items-center justify-center gap-2 bg-slate-50 dark:bg-slate-900 text-xs text-slate-600 dark:text-slate-300">
                      <div className="w-7 h-7 rounded-full border-2 border-[#D4A853] border-t-transparent animate-spin" />
                      <span>Đang tải không gian 3D Smart Home...</span>
                    </div>
                  }
                >
                  <Viewport3D
                    tenantId={activeTenantNamespace}
                    buildingName={workspace.building.name}
                    rooms={workspace.rooms}
                    tenants={workspace.tenants}
                    devices={workspace.devices}
                    invoices={workspace.invoices}
                    maintenance={workspace.maintenance}
                    selectedRoomId={selectedRoomId}
                    onSelectRoom={setSelectedRoomId}
                    onToggleDevice={handleToggleDevice}
                    onPinRoom3D={handlePinRoom3D}
                    onNavigateTab={(t) => setActiveTab(t)}
                    customModelName={workspace.building.customModelName}
                    onCustomModelChange={(name) =>
                      commitWorkspace((prev) => ({
                        ...prev,
                        building: { ...prev.building, customModelName: name },
                      }))
                    }
                  />
                </React.Suspense>
              )}

              {activeTab === 'dashboard' && (
                <DashboardView
                  rooms={workspace.rooms}
                  tenants={workspace.tenants}
                  invoices={workspace.invoices}
                  devices={workspace.devices}
                  maintenance={workspace.maintenance}
                  notifications={workspace.notifications}
                  backups={backups}
                  contactLogs={workspace.contactLogs}
                  quietHoursEnabled={workspace.quietHoursEnabled}
                  onToggleQuietHours={() =>
                    commitWorkspace((prev) => ({
                      ...prev,
                      quietHoursEnabled: !prev.quietHoursEnabled,
                    }))
                  }
                  onMarkNotificationRead={(id) =>
                    commitWorkspace((prev) => ({
                      ...prev,
                      notifications: prev.notifications.map((n) =>
                        n.id === id ? { ...n, read: true } : n
                      ),
                    }))
                  }
                  onMarkAllNotificationsRead={() =>
                    commitWorkspace((prev) => ({
                      ...prev,
                      notifications: prev.notifications.map((n) => ({ ...n, read: true })),
                    }))
                  }
                  onJumpToRoom3D={handleJumpToRoom3D}
                />
              )}

              {activeTab === 'rooms' && (
                <RoomsTenantsView
                  rooms={workspace.rooms}
                  tenants={workspace.tenants}
                  subscription={workspace.subscription}
                  onAddRoom={handleAddRoom}
                  onUpdateRoomStatus={handleUpdateRoomStatus}
                  onDeleteRoom={handleDeleteRoom}
                  onAssignTenant={handleAssignTenant}
                  onUnassignTenant={handleUnassignTenant}
                  onJumpToRoom3D={handleJumpToRoom3D}
                  onUpgradePlan={() => setActiveTab('subscription')}
                />
              )}

              {activeTab === 'invoices' && (
                <InvoicesView
                  rooms={workspace.rooms}
                  tenants={workspace.tenants}
                  invoices={workspace.invoices}
                  subscription={workspace.subscription}
                  utilityReadings={workspace.utilityReadings}
                  onCreateInvoice={handleCreateInvoice}
                  onMarkPaid={handleMarkInvoicePaid}
                  onSendInvoiceZalo={handleSendInvoiceZalo}
                  onUpgradePro={() => setActiveTab('subscription')}
                />
              )}

              {activeTab === 'zalo_chat' && (
                <ZaloChatView
                  rooms={workspace.rooms}
                  tenants={workspace.tenants}
                  invoices={workspace.invoices}
                  zaloRules={workspace.zaloRules}
                  zaloLogs={zaloLogs}
                  contactLogs={workspace.contactLogs}
                  onDispatchZalo={handleDispatchZalo}
                  onUpdateRoomStatus={handleUpdateRoomStatus}
                />
              )}

              {activeTab === 'maintenance' && (
                <MaintenanceView
                  rooms={workspace.rooms}
                  tickets={workspace.maintenance}
                  onCreateTicket={handleCreateTicket}
                  onUpdateTicketStatus={handleUpdateTicketStatus}
                  onJumpToRoom3D={handleJumpToRoom3D}
                />
              )}

              {activeTab === 'subscription' && (
                <SubscriptionView
                  subscription={workspace.subscription}
                  roomCount={workspace.rooms.length}
                  tenantCount={workspace.tenants.length}
                  transactions={workspace.paymentTransactions}
                  onActivatePlan={handleActivatePlan}
                  onSimulateTrialExpiry={handleSimulateTrialExpiry}
                />
              )}

              {activeTab === 'deployment' && (
                <DeploymentBackupView
                  workspace={workspace}
                  backups={backups}
                  autoBackupEnabled={workspace.autoBackupEnabled}
                  isCloudSignedIn={Boolean(user)}
                  cloudUserEmail={user?.email}
                  onToggleAutoBackup={() =>
                    commitWorkspace((prev) => ({
                      ...prev,
                      autoBackupEnabled: !prev.autoBackupEnabled,
                    }))
                  }
                  onTriggerManualBackup={handleManualBackup}
                  onRestoreBackup={handleRestoreBackup}
                  onSignInCloud={handleSignInCloud}
                  onImportJson={handleImportJson}
                />
              )}
            </>
          )}

          {/* Transient Non-blocking Feedback Toast */}
          {toastMessage && (
            <div
              role="status"
              className="fixed bottom-5 right-5 z-40 px-4 py-2.5 rounded-lg bg-white dark:bg-[#1E293B] border border-[#D4A853] text-xs text-slate-900 dark:text-slate-100 shadow-xl"
            >
              {toastMessage}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <CPMAppShell />
    </ErrorBoundary>
  );
}
