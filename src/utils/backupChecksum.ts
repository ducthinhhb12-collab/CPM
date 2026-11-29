import type { CPMWorkspaceData } from '../types/cpm';

/**
 * Deterministic fast FNV-1a 32-bit hex checksum for real-time backup verification.
 */
export function computeWorkspaceChecksum(data: CPMWorkspaceData): string {
  const canonical = JSON.stringify({
    building: data.building.name,
    rooms: data.rooms.map((r) => [r.id, r.status, r.pin3D.position.x, r.pin3D.position.y, r.pin3D.position.z, r.monthlyRent]),
    tenants: data.tenants.map((t) => [t.id, t.roomId, t.status]),
    invoices: data.invoices.map((i) => [i.id, i.totalAmount, i.paidAmount, i.status]),
    maintenance: data.maintenance.map((m) => [m.id, m.status, m.priority]),
    devices: data.devices.map((d) => [d.id, d.status]),
  });

  let hash = 0x811c9dc5;
  for (let i = 0; i < canonical.length; i++) {
    hash ^= canonical.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return 'CPM-' + (hash >>> 0).toString(16).padStart(8, '0').toUpperCase();
}

export function validateBackupPayload(raw: unknown): raw is CPMWorkspaceData {
  if (!raw || typeof raw !== 'object') return false;
  const candidate = raw as Partial<CPMWorkspaceData>;
  return (
    typeof candidate.version === 'number' &&
    Boolean(candidate.building && typeof candidate.building.name === 'string') &&
    Array.isArray(candidate.rooms) &&
    Array.isArray(candidate.tenants) &&
    Array.isArray(candidate.invoices) &&
    Array.isArray(candidate.devices) &&
    Array.isArray(candidate.maintenance)
  );
}
