import * as THREE from 'three';

export interface ProceduralMaterialSet {
  concreteFacade: THREE.MeshStandardMaterial;
  darkColumn: THREE.MeshStandardMaterial;
  champagneTrim: THREE.MeshStandardMaterial;
  balconyGlass: THREE.MeshPhysicalMaterial;
  groundPlinth: THREE.MeshStandardMaterial;
  roofSolar: THREE.MeshStandardMaterial;
  foliage: THREE.MeshStandardMaterial;
  trunk: THREE.MeshStandardMaterial;
  contactShadowTexture: THREE.CanvasTexture;
  dispose: () => void;
}

function createArchitecturalPlasterTexture(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 256;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  ctx.fillStyle = '#44536E';
  ctx.fillRect(0, 0, size, size);

  // Subtle architectural stone panel joints + micro grain
  for (let i = 0; i < 2400; i++) {
    const x = (i * 73) % size;
    const y = (i * 137) % size;
    const v = 54 + ((i * 29) % 22);
    ctx.fillStyle = `rgba(${v + 24}, ${v + 34}, ${v + 52}, 0.28)`;
    ctx.fillRect(x, y, 2, 2);
  }

  ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
  ctx.lineWidth = 1.5;
  for (let y = 0; y < size; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }
  for (let x = 0; x < size; x += 128) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, size);
    ctx.stroke();
  }

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d')!;
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 2000; i++) {
    const x = (i * 67) % size;
    const y = (i * 113) % size;
    const shade = 110 + ((i * 17) % 36);
    bctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    bctx.fillRect(x, y, 2, 2);
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(3, 2);
  map.anisotropy = maxAnisotropy;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(3, 2);
  bumpMap.anisotropy = maxAnisotropy;

  return { map, bumpMap };
}

function createPlinthGridTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#141D2E';
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.lineWidth = 1;
  const step = 32;
  for (let i = 0; i <= size; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }

  // Subtle gold architectural axis lines
  ctx.strokeStyle = 'rgba(212, 168, 83, 0.36)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(size / 2, 0);
  ctx.lineTo(size / 2, size);
  ctx.moveTo(0, size / 2);
  ctx.lineTo(size, size / 2);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 16, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(3, 6, 12, 0.72)');
  grad.addColorStop(0.55, 'rgba(3, 6, 12, 0.35)');
  grad.addColorStop(1, 'rgba(3, 6, 12, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  return tex;
}

export function createBuildingMaterials(
  maxAnisotropy: number,
  isSoftwareGl: boolean
): ProceduralMaterialSet {
  const plaster = createArchitecturalPlasterTexture(maxAnisotropy);
  const plinthMap = createPlinthGridTexture(maxAnisotropy);
  const contactShadowTexture = createContactShadowTexture();

  const concreteFacade = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: plaster.map,
    bumpMap: plaster.bumpMap,
    bumpScale: 0.03,
    roughness: 0.72,
    metalness: 0.08,
  });

  const darkColumn = new THREE.MeshStandardMaterial({
    color: 0x24324a,
    roughness: 0.45,
    metalness: 0.35,
  });

  const champagneTrim = new THREE.MeshStandardMaterial({
    color: 0xe6bc68,
    emissive: 0x3f2d0d,
    emissiveIntensity: 0.28,
    roughness: 0.24,
    metalness: 0.84,
  });

  const balconyGlass = new THREE.MeshPhysicalMaterial({
    color: 0x8bb8ea,
    roughness: 0.12,
    metalness: 0.08,
    transmission: isSoftwareGl ? 0 : 0.72,
    transparent: true,
    opacity: isSoftwareGl ? 0.4 : 0.92,
    ior: 1.5,
    thickness: 0.3,
    depthWrite: false,
  });

  const groundPlinth = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: plinthMap,
    roughness: 0.85,
    metalness: 0.06,
  });

  const roofSolar = new THREE.MeshStandardMaterial({
    color: 0x254d7d,
    roughness: 0.2,
    metalness: 0.65,
  });

  const foliage = new THREE.MeshStandardMaterial({
    color: 0x2f6d52,
    roughness: 0.8,
    metalness: 0.04,
  });

  const trunk = new THREE.MeshStandardMaterial({
    color: 0x5f4634,
    roughness: 0.88,
    metalness: 0.02,
  });

  return {
    concreteFacade,
    darkColumn,
    champagneTrim,
    balconyGlass,
    groundPlinth,
    roofSolar,
    foliage,
    trunk,
    contactShadowTexture,
    dispose: () => {
      plaster.map.dispose();
      plaster.bumpMap.dispose();
      plinthMap.dispose();
      contactShadowTexture.dispose();
      concreteFacade.dispose();
      darkColumn.dispose();
      champagneTrim.dispose();
      balconyGlass.dispose();
      groundPlinth.dispose();
      roofSolar.dispose();
      foliage.dispose();
      trunk.dispose();
    },
  };
}
