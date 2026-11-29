import * as THREE from 'three';
import type { Device, MaintenanceTicket, Room } from '../types/cpm';
import type { ProceduralMaterialSet } from './buildingMaterials';

export interface FloorGroupRef {
  floor: number;
  baseY: number;
  group: THREE.Group;
}

export interface RoomVisualHandle {
  roomId: string;
  floor: number;
  coreMesh: THREE.Mesh;
  coreMaterial: THREE.MeshStandardMaterial;
  pinGroup: THREE.Group;
  pinHeadMaterial: THREE.MeshStandardMaterial;
  pinHalo: THREE.Mesh;
}

export interface TowerSceneHandles {
  rootGroup: THREE.Group;
  floorGroups: FloorGroupRef[];
  roofGroup: THREE.Group;
  roofBaseY: number;
  roomHandles: Map<string, RoomVisualHandle>;
  clickableMeshes: THREE.Object3D[];
  pinnableMeshes: THREE.Object3D[];
  dispose: () => void;
}

const FLOOR_HEIGHT = 3.0;
const BUILDING_WIDTH = 13.2;
const BUILDING_DEPTH = 6.2;

export function buildArchitecturalTower(
  rooms: Room[],
  materials: ProceduralMaterialSet
): TowerSceneHandles {
  const rootGroup = new THREE.Group();
  const floorGroups: FloorGroupRef[] = [];
  const roomHandles = new Map<string, RoomVisualHandle>();
  const clickableMeshes: THREE.Object3D[] = [];
  const pinnableMeshes: THREE.Object3D[] = [];
  const ownedGeometries: THREE.BufferGeometry[] = [];
  const ownedMaterials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    ownedGeometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    ownedMaterials.push(m);
    return m;
  };

  // 1. Grounded architectural site plinth + soft contact shadow
  const groundPlane = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(70, 70)),
    materials.groundPlinth
  );
  groundPlane.rotation.x = -Math.PI / 2;
  groundPlane.position.y = 0;
  groundPlane.receiveShadow = true;
  rootGroup.add(groundPlane);

  const contactShadow = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(12.5, 48)),
    trackMat(
      new THREE.MeshBasicMaterial({
        map: materials.contactShadowTexture,
        transparent: true,
        depthWrite: false,
        opacity: 0.65,
      })
    )
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.set(0, 0.02, 0);
  rootGroup.add(contactShadow);

  // Raised podium base (offset cleanly above ground)
  const podiumGeo = trackGeo(new THREE.BoxGeometry(BUILDING_WIDTH + 3.2, 0.36, BUILDING_DEPTH + 3.2));
  const podium = new THREE.Mesh(podiumGeo, materials.darkColumn);
  podium.position.set(0, 0.18, 0);
  podium.receiveShadow = true;
  podium.castShadow = true;
  rootGroup.add(podium);

  // Entrance lobby cantilevered canopy
  const canopy = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(4.4, 0.18, 1.9)),
    materials.champagneTrim
  );
  canopy.position.set(0, 2.75, BUILDING_DEPTH / 2 + 0.9);
  canopy.castShadow = true;
  rootGroup.add(canopy);

  // Composite architectural trees flanking the podium (bottom-center grounded)
  const treePositions: [number, number, number][] = [
    [-9.4, 0, 3.6],
    [-8.6, 0, -2.8],
    [9.4, 0, 3.4],
    [8.8, 0, -3.2],
  ];
  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.22, 1.5, 10));
  const canopyBottomGeo = trackGeo(new THREE.ConeGeometry(1.15, 1.9, 10));
  const canopyTopGeo = trackGeo(new THREE.ConeGeometry(0.82, 1.5, 10));
  const planterGeo = trackGeo(new THREE.CylinderGeometry(0.75, 0.85, 0.35, 12));

  treePositions.forEach(([tx, ty, tz], idx) => {
    const treeGroup = new THREE.Group();
    const scale = 0.9 + (idx % 2) * 0.18;
    const planter = new THREE.Mesh(planterGeo, materials.darkColumn);
    planter.position.y = 0.175;
    const trunk = new THREE.Mesh(trunkGeo, materials.trunk);
    trunk.position.y = 1.05;
    trunk.castShadow = true;
    const c1 = new THREE.Mesh(canopyBottomGeo, materials.foliage);
    c1.position.y = 2.25;
    c1.castShadow = true;
    const c2 = new THREE.Mesh(canopyTopGeo, materials.foliage);
    c2.position.y = 3.2;
    c2.castShadow = true;
    treeGroup.add(planter, trunk, c1, c2);
    treeGroup.position.set(tx, ty, tz);
    treeGroup.scale.setScalar(scale);
    rootGroup.add(treeGroup);
  });

  // Shared geometries for floors & room units
  const slabGeo = trackGeo(new THREE.BoxGeometry(BUILDING_WIDTH + 0.4, 0.26, BUILDING_DEPTH + 0.5));
  const trimGeo = trackGeo(new THREE.BoxGeometry(BUILDING_WIDTH + 0.52, 0.08, BUILDING_DEPTH + 0.62));
  const backWallGeo = trackGeo(new THREE.BoxGeometry(BUILDING_WIDTH, FLOOR_HEIGHT - 0.26, 0.35));
  const sideWallGeo = trackGeo(new THREE.BoxGeometry(0.32, FLOOR_HEIGHT - 0.26, BUILDING_DEPTH));
  const colGeo = trackGeo(new THREE.BoxGeometry(0.38, FLOOR_HEIGHT - 0.26, 0.42));
  const balconyGlassGeo = trackGeo(new THREE.BoxGeometry(3.65, 0.95, 0.08));
  const roomVolumeGeo = trackGeo(new THREE.BoxGeometry(3.75, FLOOR_HEIGHT - 0.56, BUILDING_DEPTH - 1.1));
  const pinStemGeo = trackGeo(new THREE.CylinderGeometry(0.035, 0.035, 0.65, 8));
  const pinHeadGeo = trackGeo(new THREE.SphereGeometry(0.24, 16, 16));
  const pinHaloGeo = trackGeo(new THREE.RingGeometry(0.3, 0.42, 24));

  // 2. Construct 4 distinct modular floors
  for (let floor = 1; floor <= 4; floor++) {
    const baseY = 0.36 + (floor - 1) * FLOOR_HEIGHT;
    const floorGroup = new THREE.Group();
    floorGroup.position.y = baseY;

    // Floor slab + champagne architectural edge trim
    const slab = new THREE.Mesh(slabGeo, materials.concreteFacade);
    slab.position.set(0, 0.13, 0);
    slab.castShadow = true;
    slab.receiveShadow = true;
    floorGroup.add(slab);
    pinnableMeshes.push(slab);

    const trim = new THREE.Mesh(trimGeo, materials.champagneTrim);
    trim.position.set(0, 0.26, 0);
    floorGroup.add(trim);

    // Back structural facade & side fins
    const backWall = new THREE.Mesh(backWallGeo, materials.concreteFacade);
    backWall.position.set(0, FLOOR_HEIGHT / 2 + 0.13, -BUILDING_DEPTH / 2 + 0.18);
    backWall.castShadow = true;
    backWall.receiveShadow = true;
    floorGroup.add(backWall);
    pinnableMeshes.push(backWall);

    for (const side of [-1, 1]) {
      const sideWall = new THREE.Mesh(sideWallGeo, materials.concreteFacade);
      sideWall.position.set(side * (BUILDING_WIDTH / 2 - 0.16), FLOOR_HEIGHT / 2 + 0.13, 0);
      sideWall.castShadow = true;
      sideWall.receiveShadow = true;
      floorGroup.add(sideWall);
      pinnableMeshes.push(sideWall);
    }

    // 4 vertical facade mullions separating the 3 bays
    const colXs = [-6.35, -2.1, 2.1, 6.35];
    for (const cx of colXs) {
      const col = new THREE.Mesh(colGeo, materials.darkColumn);
      col.position.set(cx, FLOOR_HEIGHT / 2 + 0.13, BUILDING_DEPTH / 2 - 0.25);
      col.castShadow = true;
      floorGroup.add(col);
    }

    // Build room modules on this floor
    const floorRooms = rooms
      .filter((r) => r.floor === floor)
      .sort((a, b) => a.roomNumber.localeCompare(b.roomNumber));

    const bayXs = [-4.2, 0, 4.2];
    floorRooms.forEach((room, idx) => {
      const bx = bayXs[idx % 3];

      // Interactive glowing room interior core
      const coreMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x2a3548,
          emissive: 0x182235,
          emissiveIntensity: 0.4,
          roughness: 0.45,
          metalness: 0.15,
        })
      );
      const coreMesh = new THREE.Mesh(roomVolumeGeo, coreMat);
      coreMesh.position.set(bx, FLOOR_HEIGHT / 2 + 0.14, -0.15);
      coreMesh.userData.roomId = room.id;
      coreMesh.castShadow = true;
      coreMesh.receiveShadow = true;
      floorGroup.add(coreMesh);
      clickableMeshes.push(coreMesh);
      pinnableMeshes.push(coreMesh);

      // Front glass curtain wall + balcony handrail
      const glassPanel = new THREE.Mesh(balconyGlassGeo, materials.balconyGlass);
      glassPanel.position.set(bx, 0.78, BUILDING_DEPTH / 2 + 0.18);
      glassPanel.renderOrder = 2;
      floorGroup.add(glassPanel);

      const rail = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(3.7, 0.05, 0.08)),
        materials.champagneTrim
      );
      rail.position.set(bx, 1.28, BUILDING_DEPTH / 2 + 0.18);
      floorGroup.add(rail);

      // Room 3D Pin Anchor (positioned using room.pin3D relative to floor)
      const pinGroup = new THREE.Group();
      const pinHeadMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x10b981,
          emissive: 0x059669,
          emissiveIntensity: 0.55,
          roughness: 0.25,
          metalness: 0.4,
        })
      );
      const pinStem = new THREE.Mesh(pinStemGeo, materials.champagneTrim);
      pinStem.position.y = 0.32;
      const pinHead = new THREE.Mesh(pinHeadGeo, pinHeadMat);
      pinHead.position.y = 0.72;
      pinHead.userData.roomId = room.id;
      clickableMeshes.push(pinHead);

      const pinHalo = new THREE.Mesh(
        pinHaloGeo,
        trackMat(
          new THREE.MeshBasicMaterial({
            color: 0xd4a853,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.9,
          })
        )
      );
      pinHalo.position.set(0, 0.72, 0.26);
      pinHalo.visible = false;

      pinGroup.add(pinStem, pinHead, pinHalo);
      const localPinY = room.pin3D.position.y - baseY;
      pinGroup.position.set(
        room.pin3D.position.x,
        Math.max(0.3, Math.min(FLOOR_HEIGHT - 0.3, localPinY)),
        room.pin3D.position.z
      );
      floorGroup.add(pinGroup);

      roomHandles.set(room.id, {
        roomId: room.id,
        floor,
        coreMesh,
        coreMaterial: coreMat,
        pinGroup,
        pinHeadMaterial: pinHeadMat,
        pinHalo,
      });
    });

    rootGroup.add(floorGroup);
    floorGroups.push({ floor, baseY, group: floorGroup });
  }

  // 3. Architectural Roof Crown (Pergola + Solar Array + Penthouse Core)
  const roofBaseY = 0.36 + 4 * FLOOR_HEIGHT;
  const roofGroup = new THREE.Group();
  roofGroup.position.y = roofBaseY;

  const roofSlab = new THREE.Mesh(slabGeo, materials.concreteFacade);
  roofSlab.position.set(0, 0.13, 0);
  roofSlab.castShadow = true;
  roofSlab.receiveShadow = true;
  roofGroup.add(roofSlab);

  const roofTrim = new THREE.Mesh(trimGeo, materials.champagneTrim);
  roofTrim.position.set(0, 0.28, 0);
  roofGroup.add(roofTrim);

  // Rooftop mechanical core
  const mechCore = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(3.8, 1.35, 3.1)),
    materials.darkColumn
  );
  mechCore.position.set(-3.4, 0.92, -0.5);
  mechCore.castShadow = true;
  roofGroup.add(mechCore);

  // Rooftop champagne architectural pergola louvers
  const louverGeo = trackGeo(new THREE.BoxGeometry(4.4, 0.08, 0.18));
  for (let i = 0; i < 6; i++) {
    const louver = new THREE.Mesh(louverGeo, materials.champagneTrim);
    louver.position.set(3.2, 1.45, -1.6 + i * 0.64);
    roofGroup.add(louver);
  }
  for (const px of [1.1, 5.3]) {
    for (const pz of [-1.6, 1.6]) {
      const post = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.14, 1.3, 0.14)),
        materials.darkColumn
      );
      post.position.set(px, 0.85, pz);
      roofGroup.add(post);
    }
  }

  // Solar panel array on rooftop center
  const solarGeo = trackGeo(new THREE.BoxGeometry(1.5, 0.06, 2.2));
  for (let s = 0; s < 3; s++) {
    const panel = new THREE.Mesh(solarGeo, materials.roofSolar);
    panel.position.set(-0.2 + s * 1.7 - 1.5, 0.56, 1.35);
    panel.rotation.x = 0.24;
    roofGroup.add(panel);
  }

  rootGroup.add(roofGroup);

  return {
    rootGroup,
    floorGroups,
    roofGroup,
    roofBaseY,
    roomHandles,
    clickableMeshes,
    pinnableMeshes,
    dispose: () => {
      ownedGeometries.forEach((g) => g.dispose());
      ownedMaterials.forEach((m) => m.dispose());
    },
  };
}

export function syncTowerRoomVisuals(
  handles: TowerSceneHandles,
  rooms: Room[],
  devices: Device[],
  maintenance: MaintenanceTicket[],
  selectedRoomId: string | null
) {
  for (const room of rooms) {
    const h = handles.roomHandles.get(room.id);
    if (!h) continue;

    const roomDevices = devices.filter((d) => d.roomId === room.id);
    const hasDeviceError = roomDevices.some((d) => d.status === 'error' || d.status === 'warning');
    const hasActiveLight = roomDevices.some((d) => d.status === 'on');
    const hasUrgentTicket = maintenance.some(
      (t) => t.roomId === room.id && t.status !== 'hoan_thanh' && t.status !== 'dong' && (t.priority === 'khan_cap' || t.priority === 'cao')
    );

    const isSelected = room.id === selectedRoomId;
    h.pinHalo.visible = isSelected;

    // Sync pin coordinates with floor-local offset
    const floorRef = handles.floorGroups.find((f) => f.floor === room.floor);
    if (floorRef) {
      h.pinGroup.position.set(
        room.pin3D.position.x,
        Math.max(0.3, Math.min(2.7, room.pin3D.position.y - floorRef.baseY)),
        room.pin3D.position.z
      );
    }

    // Color-code core emissive & pin head by operational state + smart devices
    if (room.status === 'bao_tri' || hasDeviceError || hasUrgentTicket) {
      h.coreMaterial.color.setHex(0x6b202d);
      h.coreMaterial.emissive.setHex(0xf43f5e);
      h.coreMaterial.emissiveIntensity = isSelected ? 1.35 : 0.92;
      h.pinHeadMaterial.color.setHex(0xfb7185);
      h.pinHeadMaterial.emissive.setHex(0xe11d48);
    } else if (room.status === 'da_thue') {
      h.coreMaterial.color.setHex(hasActiveLight ? 0x6b5a36 : 0x2a3b52);
      h.coreMaterial.emissive.setHex(hasActiveLight ? 0xf0be5c : 0x2a4f7c);
      h.coreMaterial.emissiveIntensity = isSelected ? 1.1 : hasActiveLight ? 0.72 : 0.28;
      h.pinHeadMaterial.color.setHex(0x34d399);
      h.pinHeadMaterial.emissive.setHex(0x059669);
    } else if (room.status === 'dat_coc') {
      h.coreMaterial.color.setHex(0x23456b);
      h.coreMaterial.emissive.setHex(0x38bdf8);
      h.coreMaterial.emissiveIntensity = isSelected ? 1.05 : 0.52;
      h.pinHeadMaterial.color.setHex(0x38bdf8);
      h.pinHeadMaterial.emissive.setHex(0x0284c7);
    } else {
      // Vacant
      h.coreMaterial.color.setHex(0x253247);
      h.coreMaterial.emissive.setHex(isSelected ? 0xd4a853 : 0x162238);
      h.coreMaterial.emissiveIntensity = isSelected ? 0.65 : 0.16;
      h.pinHeadMaterial.color.setHex(0xcbd5e1);
      h.pinHeadMaterial.emissive.setHex(0x64748b);
    }
  }
}
