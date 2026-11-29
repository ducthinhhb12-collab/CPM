import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import {
  AlertTriangle,
  Box,
  ChevronDown,
  ChevronUp,
  Layers,
  MapPin,
  Power,
  RotateCcw,
  Upload,
  X,
} from 'lucide-react';
import type { Device, Invoice, MaintenanceTicket, Room, Tenant } from '../types/cpm';
import { createBuildingMaterials } from '../three/buildingMaterials';
import {
  buildArchitecturalTower,
  syncTowerRoomVisuals,
  type TowerSceneHandles,
} from '../three/buildArchitecturalTower';
import { storageService } from '../services/storageService';
import { formatVnd } from '../utils/invoiceCalculator';

interface Viewport3DProps {
  tenantId: string;
  buildingName: string;
  rooms: Room[];
  tenants: Tenant[];
  devices: Device[];
  invoices: Invoice[];
  maintenance: MaintenanceTicket[];
  selectedRoomId: string | null;
  onSelectRoom: (roomId: string | null) => void;
  onToggleDevice: (deviceId: string) => void;
  onPinRoom3D: (roomId: string, pos: { x: number; y: number; z: number }) => void;
  onNavigateTab: (tab: 'invoices' | 'zalo_chat' | 'maintenance') => void;
  customModelName?: string;
  onCustomModelChange: (name?: string) => void;
}

type CameraPresetKey = 'overview' | 'front' | 'top' | 'rear';

const CAMERA_PRESETS: Record<CameraPresetKey, { pos: [number, number, number]; target: [number, number, number] }> = {
  overview: { pos: [16.5, 12.2, 17.8], target: [0, 5.8, 0] },
  front: { pos: [0, 6.8, 22.5], target: [0, 5.8, 0] },
  top: { pos: [0.5, 27.0, 9.5], target: [0, 4.5, 0] },
  rear: { pos: [-15.5, 11.5, -16.5], target: [0, 5.8, 0] },
};

const STATUS_LABELS: Record<Room['status'], { label: string; colorClass: string }> = {
  da_thue: { label: 'Đang thuê', colorClass: 'text-emerald-600 dark:text-emerald-400' },
  trong: { label: 'Phòng trống', colorClass: 'text-slate-500 dark:text-slate-400' },
  dat_coc: { label: 'Đã đặt cọc', colorClass: 'text-sky-600 dark:text-sky-400' },
  bao_tri: { label: 'Cần bảo trì', colorClass: 'text-rose-600 dark:text-rose-400' },
};

function detectSoftwareWebGL(): { supported: boolean; isSoftwareGl: boolean } {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return { supported: false, isSoftwareGl: true };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    return { supported: true, isSoftwareGl };
  } catch {
    return { supported: false, isSoftwareGl: true };
  }
}

export const Viewport3D: React.FC<Viewport3DProps> = ({
  tenantId,
  buildingName,
  rooms,
  tenants,
  devices,
  invoices,
  maintenance,
  selectedRoomId,
  onSelectRoom,
  onToggleDevice,
  onPinRoom3D,
  onNavigateTab,
  customModelName,
  onCustomModelChange,
}) => {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [viewMode, setViewMode] = useState<'3d' | '2d'>('3d');
  const [webglError, setWebglError] = useState<string | null>(null);
  const [dockOpen, setDockOpen] = useState(true);
  const [activeFloor, setActiveFloor] = useState<number | 'all'>('all');
  const [explodedRatio, setExplodedRatio] = useState<number>(0);
  const [pinMode, setPinMode] = useState(false);
  const [cameraPreset, setCameraPreset] = useState<CameraPresetKey>('overview');
  const [glbStatus, setGlbStatus] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  // Refs bridging React state into stable Three.js instance without re-mounting WebGLRenderer
  const propsRef = useRef({
    tenantId,
    rooms,
    devices,
    maintenance,
    selectedRoomId,
    pinMode,
    activeFloor,
    explodedRatio,
    onSelectRoom,
    onPinRoom3D,
  });
  propsRef.current = {
    tenantId,
    rooms,
    devices,
    maintenance,
    selectedRoomId,
    pinMode,
    activeFloor,
    explodedRatio,
    onSelectRoom,
    onPinRoom3D,
  };

  const sceneBridgeRef = useRef<{
    requestRender: () => void;
    flyToPreset: (preset: CameraPresetKey) => void;
    loadGLBBlob: (blob: Blob) => Promise<void>;
    restoreDefaultTower: () => void;
    syncVisuals: () => void;
  } | null>(null);

  // Mount WebGLRenderer & Three.js scene ONCE per viewMode/tenantId
  useEffect(() => {
    if (viewMode !== '3d') return;
    const container = canvasMountRef.current;
    if (!container) return;

    const probe = detectSoftwareWebGL();
    if (!probe.supported) {
      setWebglError('Trình duyệt không hỗ trợ WebGL — tự động chuyển sang sơ đồ mặt bằng 2D.');
      setViewMode('2d');
      return;
    }

    const isSoftwareGl = probe.isSoftwareGl;
    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 320);

    const isDarkNow = () => document.documentElement.classList.contains('dark');
    const getSceneBgHex = (dark: boolean) => (dark ? 0x0f172a : 0xf1f5f9);

    const scene = new THREE.Scene();
    const initialBg = getSceneBgHex(isDarkNow());
    scene.background = new THREE.Color(initialBg);
    scene.fog = new THREE.FogExp2(initialBg, 0.0075);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.2, 160);
    camera.position.set(...CAMERA_PRESETS.overview.pos);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: isSoftwareGl,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = isDarkNow() ? 1.22 : 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Studio PBR Reflections via RoomEnvironment (same on GPU & Software WebGL)
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    // Warm Key + Cool Hemisphere Fill + Subtle Rim Light (3-point architectural lighting)
    const hemiLight = new THREE.HemisphereLight(0xd0e4ff, 0x242e42, 1.15);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff4dd, 2.4);
    keyLight.position.set(16, 24, 14);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 65;
    keyLight.shadow.camera.left = -18;
    keyLight.shadow.camera.right = 18;
    keyLight.shadow.camera.top = 18;
    keyLight.shadow.camera.bottom = -18;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x84b6f8, 1.0);
    rimLight.position.set(-14, 12, -16);
    scene.add(rimLight);

    // OrbitControls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...CAMERA_PRESETS.overview.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.maxPolarAngle = Math.PI / 2 - 0.04;
    controls.minDistance = 8;
    controls.maxDistance = 42;
    controls.update();

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const materials = createBuildingMaterials(maxAniso, isSoftwareGl);
    const tower: TowerSceneHandles = buildArchitecturalTower(propsRef.current.rooms, materials);
    scene.add(tower.rootGroup);

    let customModelGroup: THREE.Object3D | null = null;

    syncTowerRoomVisuals(
      tower,
      propsRef.current.rooms,
      propsRef.current.devices,
      propsRef.current.maintenance,
      propsRef.current.selectedRoomId
    );

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Pre-allocated math helpers outside render loop (zero GC)
    const _targetCamPos = new THREE.Vector3(...CAMERA_PRESETS.overview.pos);
    const _targetLookAt = new THREE.Vector3(...CAMERA_PRESETS.overview.target);
    const _raycaster = new THREE.Raycaster();
    const _pointer = new THREE.Vector2();
    let isCameraTransitioning = false;
    let currentExploded = propsRef.current.explodedRatio;
    let lastTime = performance.now();

    // Coalesced on-demand renderer with bounded afterDraw fence sync for Software WebGL
    let rafId = 0;
    let timerId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;

    const afterDraw = (cb: () => void) => {
      if (disposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (gl && typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        let attempts = 0;
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          attempts += 1;
          const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
          if (state === gl.UNSIGNALED && attempts < 20) {
            timerId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            timerId = window.setTimeout(cb, 80);
          }
        };
        timerId = window.setTimeout(poll, 5);
      } else {
        timerId = window.setTimeout(cb, 80);
      }
    };

    const drawFrame = (): boolean => {
      const now = performance.now();
      const dt = Math.min((now - lastTime) / 1000, 0.1);
      lastTime = now;
      let needsAnotherFrame = false;

      // Smooth camera preset transition (exponential damping)
      if (isCameraTransitioning) {
        if (isSoftwareGl) {
          camera.position.copy(_targetCamPos);
          controls.target.copy(_targetLookAt);
          isCameraTransitioning = false;
        } else {
          const alpha = 1 - Math.exp(-7 * dt);
          camera.position.lerp(_targetCamPos, alpha);
          controls.target.lerp(_targetLookAt, alpha);
          if (
            camera.position.distanceTo(_targetCamPos) < 0.06 &&
            controls.target.distanceTo(_targetLookAt) < 0.06
          ) {
            camera.position.copy(_targetCamPos);
            controls.target.copy(_targetLookAt);
            isCameraTransitioning = false;
          } else {
            needsAnotherFrame = true;
          }
        }
      }

      // Smooth exploded-view separation
      const targetExploded = propsRef.current.explodedRatio;
      if (Math.abs(currentExploded - targetExploded) > 0.002) {
        currentExploded = isSoftwareGl
          ? targetExploded
          : THREE.MathUtils.damp(currentExploded, targetExploded, 8, dt);
        if (Math.abs(currentExploded - targetExploded) > 0.002) {
          needsAnotherFrame = true;
        } else {
          currentExploded = targetExploded;
        }
      }

      const isolated = propsRef.current.activeFloor;
      tower.floorGroups.forEach((fg) => {
        const offset = (fg.floor - 1) * currentExploded * 2.1;
        fg.group.position.y = fg.baseY + offset;
        fg.group.visible = isolated === 'all' || isolated === fg.floor;
      });
      tower.roofGroup.position.y = tower.roofBaseY + 4 * currentExploded * 2.1;
      tower.roofGroup.visible = isolated === 'all' || isolated === 4;

      controls.update();
      renderer.render(scene, camera);
      return needsAnotherFrame;
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      rafId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        const needsAnotherFrame = drawFrame();

        const done = () => {
          renderBusy = false;
          if (renderDirty || needsAnotherFrame) {
            requestRender();
          }
        };

        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    const onControlStart = () => {
      isCameraTransitioning = false;
    };
    const onControlChange = () => {
      requestRender();
    };
    controls.addEventListener('start', onControlStart);
    controls.addEventListener('change', onControlChange);

    // Click raycasting for room selection OR 3D room pinning
    let pointerDownX = 0;
    let pointerDownY = 0;
    const onPointerDown = (ev: PointerEvent) => {
      pointerDownX = ev.clientX;
      pointerDownY = ev.clientY;
    };
    const onPointerUp = (ev: PointerEvent) => {
      const dist = Math.hypot(ev.clientX - pointerDownX, ev.clientY - pointerDownY);
      if (dist > 6) return; // drag orbit, not click

      const rect = renderer.domElement.getBoundingClientRect();
      _pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      _pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      _raycaster.setFromCamera(_pointer, camera);

      const { pinMode: isPinning, selectedRoomId: selId } = propsRef.current;

      if (isPinning && selId) {
        const surfaceHits = _raycaster.intersectObjects(
          customModelGroup ? [customModelGroup] : tower.pinnableMeshes,
          Boolean(customModelGroup)
        );
        if (surfaceHits.length > 0) {
          const pt = surfaceHits[0].point;
          propsRef.current.onPinRoom3D(selId, {
            x: Number(pt.x.toFixed(2)),
            y: Number(pt.y.toFixed(2)),
            z: Number(pt.z.toFixed(2)),
          });
          setPinMode(false);
          requestRender();
        }
        return;
      }

      const hits = _raycaster.intersectObjects(tower.clickableMeshes, false);
      if (hits.length > 0) {
        const hitRoomId = hits[0].object.userData.roomId as string | undefined;
        if (hitRoomId) {
          propsRef.current.onSelectRoom(hitRoomId);
          requestRender();
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    // WebGL context loss resilience
    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('WebGL tạm ngưng — đã kích hoạt sơ đồ 2D dự phòng.');
      setViewMode('2d');
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    // Responsive ResizeObserver (skip no-op setSize calls that would wipe the WebGL buffer)
    let lastWidth = Math.round(width);
    let lastHeight = Math.round(height);
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.round(Math.max(entry.contentRect.width, 300));
        const h = Math.round(Math.max(entry.contentRect.height, 300));
        if (w === lastWidth && h === lastHeight) continue;
        lastWidth = w;
        lastHeight = h;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        requestRender();
      }
    });
    resizeObserver.observe(container);

    // GLB Loader helper (DRACOLoader + Box3 auto-center)
    const loadGLBBlob = async (blob: Blob) => {
      const buffer = await blob.arrayBuffer();
      const loader = new GLTFLoader();
      const dracoLoader = new DRACOLoader();
      dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.6/');
      loader.setDRACOLoader(dracoLoader);

      await new Promise<void>((resolve, reject) => {
        loader.parse(
          buffer,
          '',
          (gltf) => {
            if (customModelGroup) {
              scene.remove(customModelGroup);
            }
            const model = gltf.scene;
            const box = new THREE.Box3().setFromObject(model);
            const size = box.getSize(new THREE.Vector3());
            const center = box.getCenter(new THREE.Vector3());
            const maxDim = Math.max(size.x, size.y, size.z, 0.001);
            const scale = 14 / maxDim;
            model.scale.setScalar(scale);
            model.position.set(-center.x * scale, -box.min.y * scale + 0.36, -center.z * scale);
            tower.rootGroup.visible = false;
            customModelGroup = model;
            scene.add(model);
            dracoLoader.dispose();
            requestRender();
            resolve();
          },
          (err) => {
            dracoLoader.dispose();
            reject(err);
          }
        );
      });
    };

    const restoreDefaultTower = () => {
      if (customModelGroup) {
        scene.remove(customModelGroup);
        customModelGroup = null;
      }
      tower.rootGroup.visible = true;
      requestRender();
    };

    sceneBridgeRef.current = {
      requestRender,
      flyToPreset: (preset) => {
        const cfg = CAMERA_PRESETS[preset];
        _targetCamPos.set(...cfg.pos);
        _targetLookAt.set(...cfg.target);
        isCameraTransitioning = true;
        requestRender();
      },
      loadGLBBlob,
      restoreDefaultTower,
      syncVisuals: () => {
        syncTowerRoomVisuals(
          tower,
          propsRef.current.rooms,
          propsRef.current.devices,
          propsRef.current.maintenance,
          propsRef.current.selectedRoomId
        );
        requestRender();
      },
    };

    // Sync Three.js background & fog smoothly when Light / Dark mode toggles
    const onThemeChange = () => {
      const dark = isDarkNow();
      const bgHex = getSceneBgHex(dark);
      scene.background = new THREE.Color(bgHex);
      scene.fog = new THREE.FogExp2(bgHex, 0.0075);
      renderer.toneMappingExposure = dark ? 1.22 : 1.12;
      requestRender();
    };
    window.addEventListener('angia-theme-change', onThemeChange);

    // Hydrate any previously uploaded GLB from IndexedDB scoped to active tenantId
    storageService.loadGLB(propsRef.current.tenantId).then((saved) => {
      if (saved && !disposed) {
        loadGLBBlob(saved.blob).catch(() => {
          // fallback silently to procedural building
        });
      }
    });

    // Paint initial frame immediately so first composite never shows an empty buffer
    drawFrame();

    return () => {
      disposed = true;
      window.removeEventListener('angia-theme-change', onThemeChange);
      cancelAnimationFrame(rafId);
      clearTimeout(timerId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlStart);
      controls.removeEventListener('change', onControlChange);
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      envTarget.dispose();
      tower.dispose();
      materials.dispose();
      renderer.dispose();
      sceneBridgeRef.current = null;
    };
  }, [viewMode, tenantId]);

  // Sync room statuses, smart devices, floor filter, and exploded ratio into 3D scene without re-mounting
  useEffect(() => {
    sceneBridgeRef.current?.syncVisuals();
  }, [rooms, devices, maintenance, selectedRoomId, activeFloor, explodedRatio]);

  // Keyboard shortcut H to toggle bottom HUD
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key.toLowerCase() === 'h') {
        setDockOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const handleGLBFile = async (file: File) => {
    if (!file.name.toLowerCase().endsWith('.glb') && !file.name.toLowerCase().endsWith('.gltf')) {
      setGlbStatus('Chỉ hỗ trợ định dạng mô hình .glb hoặc .gltf');
      return;
    }
    try {
      setGlbStatus(`Đang tải ${file.name} vào IndexedDB (Tenant riêng)...`);
      await storageService.saveGLB(file.name, file, tenantId);
      if (sceneBridgeRef.current) {
        await sceneBridgeRef.current.loadGLBBlob(file);
      }
      onCustomModelChange(file.name);
      setGlbStatus(`Đã nạp mô hình ${file.name}`);
    } catch {
      setGlbStatus('Không thể phân tích tệp GLB này — giữ nguyên tòa nhà 3D mặc định.');
    }
  };

  const handleRestoreDefault = async () => {
    await storageService.clearGLB(tenantId);
    sceneBridgeRef.current?.restoreDefaultTower();
    onCustomModelChange(undefined);
    setGlbStatus('Đã khôi phục mô hình 4 tầng mặc định.');
  };

  const selectedRoom = rooms.find((r) => r.id === selectedRoomId) ?? null;
  const selectedTenant = selectedRoom
    ? tenants.find((t) => t.id === selectedRoom.tenantId)
    : undefined;
  const selectedDevices = selectedRoom
    ? devices.filter((d) => d.roomId === selectedRoom.id)
    : [];
  const selectedInvoice = selectedRoom
    ? invoices.find((inv) => inv.roomId === selectedRoom.id)
    : undefined;
  const selectedTickets = selectedRoom
    ? maintenance.filter((t) => t.roomId === selectedRoom.id && t.status !== 'dong')
    : [];

  return (
    <div
      className="relative w-full h-full overflow-hidden bg-slate-100 dark:bg-[#0F172A] select-none transition-colors"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={() => setIsDraggingFile(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingFile(false);
        const file = e.dataTransfer.files?.[0];
        if (file) void handleGLBFile(file);
      }}
    >
      {/* Isolated WebGL Canvas Container */}
      {viewMode === '3d' ? (
        <div
          ref={canvasMountRef}
          data-testid="threejs-viewport"
          className="absolute inset-0 w-full h-full"
        />
      ) : (
        /* Graceful 2D Floor Plan Fallback */
        <div className="absolute inset-0 overflow-y-auto p-6 pb-28 bg-slate-50 dark:bg-[#0F172A]">
          <div className="max-w-5xl mx-auto space-y-6">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-4">
              <div>
                <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Sơ đồ Mặt bằng Tầng (Chế độ 2D)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {webglError ?? 'Chế độ xem mặt bằng nhanh đồng bộ trực tiếp với trạng thái phòng và thiết bị.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setWebglError(null);
                  setViewMode('3d');
                }}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#D4A853] text-[#0F172A] hover:bg-[#E5B864] transition-colors whitespace-nowrap shrink-0"
              >
                Quay lại 3D
              </button>
            </div>
            {[4, 3, 2, 1].map((floor) => {
              const floorRooms = rooms.filter((r) => r.floor === floor);
              if (floorRooms.length === 0) return null;
              return (
                <div key={floor} className="space-y-2.5">
                  <h3 className="text-sm font-medium text-slate-700 dark:text-slate-300">
                    Tầng {floor}
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {floorRooms.map((r) => {
                      const st = STATUS_LABELS[r.status];
                      const active = r.id === selectedRoomId;
                      return (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => onSelectRoom(r.id)}
                          className={`text-left p-4 rounded-xl border transition-colors ${
                            active
                              ? 'bg-amber-50/70 dark:bg-slate-800 border-[#D4A853]'
                              : 'bg-white dark:bg-[#1E293B] border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {r.roomNumber}
                            </span>
                            <span className={`text-xs font-medium ${st.colorClass}`}>{st.label}</span>
                          </div>
                          <p className="text-sm text-slate-700 dark:text-slate-300 mt-1 truncate">
                            {r.name}
                          </p>
                          <p className="text-xs text-slate-500 mt-2 font-mono tabular-nums">
                            {r.area} m² · {formatVnd(r.monthlyRent)}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Drag & Drop GLB Overlay */}
      {isDraggingFile && (
        <div className="absolute inset-4 z-30 rounded-2xl border-2 border-dashed border-[#D4A853] bg-white/92 dark:bg-[#0F172A]/92 flex flex-col items-center justify-center pointer-events-none">
          <Upload className="w-10 h-10 text-[#D4A853] mb-3" />
          <p className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Thả tệp mô hình .GLB / .GLTF vào đây
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Tự động căn giữa và lưu cục bộ trong IndexedDB riêng của bạn
          </p>
        </div>
      )}

      {/* Minimal Top-Left Scene Legend (White + Dark compatible Glassmorphism) */}
      <div className="glass-panel absolute top-4 left-4 z-10 flex flex-wrap items-center gap-3 px-3.5 py-2 text-xs text-slate-600 dark:text-slate-300">
        <span className="font-semibold text-slate-900 dark:text-slate-100">{buildingName}</span>
        <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
        <span>{rooms.length} phòng</span>
        <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
        <span className="text-emerald-600 dark:text-emerald-400 font-medium">
          Đang thuê {rooms.filter((r) => r.status === 'da_thue').length}
        </span>
        <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
        <span className="text-rose-600 dark:text-rose-400 font-medium">
          Cảnh báo {rooms.filter((r) => r.status === 'bao_tri').length}
        </span>
        {customModelName && (
          <>
            <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
            <span className="text-[#9A7422] dark:text-[#D4A853] font-mono">{customModelName}</span>
            <button
              type="button"
              onClick={handleRestoreDefault}
              className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 underline ml-1"
            >
              Mặc định
            </button>
          </>
        )}
      </div>

      {/* Pin Mode Banner */}
      {pinMode && selectedRoom && (
        <div className="absolute top-16 left-4 z-20 flex items-center gap-3 px-3.5 py-2 rounded-lg bg-[#D4A853] text-[#0F172A] text-xs font-semibold shadow-md">
          <MapPin className="w-4 h-4 shrink-0" />
          <span>Nhấp trực tiếp lên bề mặt tòa nhà 3D để ghim tọa độ mới cho {selectedRoom.roomNumber}</span>
          <button
            type="button"
            onClick={() => setPinMode(false)}
            className="underline ml-2"
          >
            Hủy
          </button>
        </div>
      )}

      {glbStatus && (
        <div className="glass-panel absolute top-4 right-4 z-10 flex items-center gap-2 px-3 py-1.5 text-xs text-slate-800 dark:text-slate-200">
          <span>{glbStatus}</span>
          <button
            type="button"
            aria-label="Đóng thông báo mô hình"
            onClick={() => setGlbStatus(null)}
            className="text-slate-500 hover:text-slate-900 dark:hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Contextual Room Inspector Drawer */}
      {selectedRoom && (
        <aside
          aria-label={`Chi tiết phòng ${selectedRoom.roomNumber}`}
          className="glass-panel absolute top-16 right-4 bottom-24 z-20 w-[330px] max-w-[calc(100vw-2rem)] flex flex-col overflow-hidden"
        >
          <div className="flex items-start justify-between p-4 border-b border-slate-200 dark:border-slate-700/80">
            <div>
              <div className="flex items-center gap-2 text-xs">
                <span className="font-mono font-semibold text-[#9A7422] dark:text-[#D4A853]">
                  {selectedRoom.roomNumber}
                </span>
                <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                <span className={STATUS_LABELS[selectedRoom.status].colorClass}>
                  {STATUS_LABELS[selectedRoom.status].label}
                </span>
              </div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                {selectedRoom.name}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                Tầng {selectedRoom.floor} · {selectedRoom.area} m² ·{' '}
                {formatVnd(selectedRoom.monthlyRent)}/tháng
              </p>
            </div>
            <button
              type="button"
              aria-label="Đóng bảng chi tiết phòng"
              onClick={() => {
                setPinMode(false);
                onSelectRoom(null);
              }}
              className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
            {/* Tenant info */}
            <div className="space-y-1 pb-3 border-b border-slate-200 dark:border-slate-700/80">
              <p className="text-slate-500 dark:text-slate-400 font-medium">Khách thuê hiện tại</p>
              {selectedTenant ? (
                <div className="space-y-0.5">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {selectedTenant.fullName}
                  </p>
                  <p className="text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                    {selectedTenant.phone}
                  </p>
                  <p className="text-slate-500">Vào ở: {selectedTenant.moveInDate}</p>
                </div>
              ) : (
                <p className="text-slate-500">Chưa có khách thuê gán vào phòng này.</p>
              )}
            </div>

            {/* 3D Pin coordinates */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-700/80">
              <div>
                <p className="text-slate-500 dark:text-slate-400 font-medium">Tọa độ ghim 3D</p>
                <p className="font-mono text-slate-800 dark:text-slate-200 tabular-nums mt-0.5">
                  X:{selectedRoom.pin3D.position.x} · Y:{selectedRoom.pin3D.position.y} · Z:
                  {selectedRoom.pin3D.position.z}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPinMode((prev) => !prev)}
                className={`px-2.5 py-1.5 rounded-lg font-medium transition-colors whitespace-nowrap shrink-0 ${
                  pinMode
                    ? 'bg-[#D4A853] text-[#0F172A]'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700'
                }`}
              >
                {pinMode ? 'Đang ghim...' : 'Ghim lại 3D'}
              </button>
            </div>

            {/* Smart Home Devices */}
            <div className="space-y-2 pb-3 border-b border-slate-200 dark:border-slate-700/80">
              <div className="flex items-center justify-between">
                <p className="text-slate-500 dark:text-slate-400 font-medium">
                  Thiết bị thông minh ({selectedDevices.length})
                </p>
                <span className="text-slate-500 font-mono tabular-nums">
                  {selectedDevices.reduce((s, d) => s + (d.status === 'on' ? d.powerWatts : 0), 0)} W
                </span>
              </div>
              {selectedDevices.length === 0 ? (
                <p className="text-slate-500">Chưa ghép nối thiết bị IoT.</p>
              ) : (
                <div className="space-y-1.5">
                  {selectedDevices.map((dev) => {
                    const isOn = dev.status === 'on';
                    const isErr = dev.status === 'error' || dev.status === 'warning';
                    return (
                      <div
                        key={dev.id}
                        className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700/80"
                      >
                        <div className="min-w-0 pr-2">
                          <p className="text-slate-900 dark:text-slate-200 font-medium truncate">
                            {dev.name}
                          </p>
                          <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                            {isErr
                              ? 'Cảnh báo lỗi'
                              : isOn
                              ? `Đang bật · ${dev.powerWatts}W`
                              : 'Đang tắt'}
                          </p>
                        </div>
                        <button
                          type="button"
                          aria-label={`Chuyển trạng thái ${dev.name}`}
                          onClick={() => onToggleDevice(dev.id)}
                          className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
                            isErr
                              ? 'bg-rose-50 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/30 hover:bg-rose-100'
                              : isOn
                              ? 'bg-[#D4A853] text-[#0F172A] hover:bg-[#E5B864]'
                              : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          <Power className="w-3 h-3" />
                          <span>{isErr ? 'Khôi phục' : isOn ? 'Tắt' : 'Bật'}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Active Maintenance Alerts */}
            {selectedTickets.length > 0 && (
              <div className="space-y-1.5 pb-3 border-b border-slate-200 dark:border-slate-700/80">
                <p className="text-rose-600 dark:text-rose-400 font-medium flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Phiếu bảo trì đang mở ({selectedTickets.length})</span>
                </p>
                {selectedTickets.map((t) => (
                  <p key={t.id} className="text-slate-700 dark:text-slate-300 leading-relaxed">
                    {t.title}
                  </p>
                ))}
              </div>
            )}

            {/* Latest Invoice Summary */}
            {selectedInvoice && (
              <div className="space-y-1">
                <p className="text-slate-500 dark:text-slate-400 font-medium">
                  Hóa đơn kỳ {selectedInvoice.period}
                </p>
                <div className="flex items-center justify-between">
                  <span className="text-sm font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                    {formatVnd(selectedInvoice.totalAmount)}
                  </span>
                  <span
                    className={
                      selectedInvoice.status === 'da_thanh_toan'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : selectedInvoice.status === 'qua_han'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }
                  >
                    {selectedInvoice.status === 'da_thanh_toan'
                      ? 'Đã thanh toán'
                      : selectedInvoice.status === 'qua_han'
                      ? 'Quá hạn'
                      : 'Chưa thanh toán'}
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="p-3 border-t border-slate-200 dark:border-slate-700/80 grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => onNavigateTab('invoices')}
              className="py-1.5 px-2 text-xs font-medium rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
            >
              Hóa đơn
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('zalo_chat')}
              className="py-1.5 px-2 text-xs font-medium rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
            >
              Gửi Zalo
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('maintenance')}
              className="py-1.5 px-2 text-xs font-semibold rounded-lg bg-[#D4A853] text-[#0F172A] hover:bg-[#E5B864] whitespace-nowrap"
            >
              Bảo trì
            </button>
          </div>
        </aside>
      )}

      {/* Unified Collapsible Bottom Control Dock */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center max-w-[94vw]">
        <button
          type="button"
          onClick={() => setDockOpen((prev) => !prev)}
          className="glass-panel mb-1.5 px-3 py-1 rounded-full! text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white flex items-center gap-1.5 whitespace-nowrap"
        >
          {dockOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          <span>{dockOpen ? 'Ẩn điều khiển (H)' : 'Hiện điều khiển 3D (H)'}</span>
        </button>

        {dockOpen && (
          <div className="glass-panel flex flex-wrap lg:flex-nowrap items-center justify-center gap-2 px-3 py-2 text-xs">
            {/* Camera Presets */}
            <div className="flex items-center gap-1 pr-2 border-r border-slate-200 dark:border-slate-700">
              {(
                [
                  ['overview', 'Toàn cảnh'],
                  ['front', 'Mặt tiền'],
                  ['top', 'Từ trên'],
                  ['rear', 'Mặt sau'],
                ] as [CameraPresetKey, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setCameraPreset(key);
                    sceneBridgeRef.current?.flyToPreset(key);
                  }}
                  className={`px-2 py-1 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 ${
                    cameraPreset === key
                      ? 'bg-[#D4A853] text-[#0F172A]'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Floor Isolation */}
            <div className="flex items-center gap-1 pr-2 border-r border-slate-200 dark:border-slate-700">
              <Layers className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 mr-0.5 shrink-0" />
              {(['all', 1, 2, 3, 4] as const).map((fl) => (
                <button
                  key={String(fl)}
                  type="button"
                  onClick={() => setActiveFloor(fl)}
                  className={`px-1.5 py-1 rounded-md font-mono font-medium transition-colors whitespace-nowrap shrink-0 ${
                    activeFloor === fl
                      ? 'bg-slate-900 dark:bg-slate-700 text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {fl === 'all' ? 'Tất cả' : `T${fl}`}
                </button>
              ))}
            </div>

            {/* Exploded View Slider */}
            <label className="flex items-center gap-1.5 pr-2 border-r border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 whitespace-nowrap">
              <span>Tách tầng</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={explodedRatio}
                onChange={(e) => setExplodedRatio(Number(e.target.value))}
                className="w-16 accent-[#D4A853]"
              />
            </label>

            {/* Upload GLB + 2D Toggle */}
            <div className="flex items-center gap-1.5">
              <input
                ref={fileInputRef}
                type="file"
                accept=".glb,.gltf"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleGLBFile(file);
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5 text-[#D4A853]" />
                <span>Tải GLB</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode((m) => (m === '3d' ? '2d' : '3d'))}
                className="px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <Box className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                <span>{viewMode === '3d' ? 'Sơ đồ 2D' : 'Mô hình 3D'}</span>
              </button>
              <button
                type="button"
                aria-label="Đặt lại góc nhìn 3D"
                onClick={() => {
                  setActiveFloor('all');
                  setExplodedRatio(0);
                  setCameraPreset('overview');
                  sceneBridgeRef.current?.flyToPreset('overview');
                }}
                className="p-1 rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
