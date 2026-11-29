import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  BackupSnapshot,
  ChatMessage,
  CPMWorkspaceData,
  RentalListing,
  ZaloDispatchLog,
} from '../types/cpm';
import {
  DEFAULT_DEMO_TENANT_ID,
  getTenantDbKey,
  getTenantStorageKey,
  sanitizeTenantId,
  stampWorkspaceTenant,
} from '../utils/tenantIsolation';

interface CPMDBSchema extends DBSchema {
  glb_models: {
    key: string;
    value: {
      key: string;
      ownerTenantId: string;
      fileName: string;
      blob: Blob;
      savedAt: string;
    };
  };
  chat_messages: {
    key: string;
    value: ChatMessage & { ownerTenantId?: string };
    indexes: { 'by-room': string; 'by-timestamp': string };
  };
  zalo_logs: {
    key: string;
    value: ZaloDispatchLog;
    indexes: { 'by-sentAt': string };
  };
  backup_snapshots: {
    key: string;
    value: BackupSnapshot & { data: CPMWorkspaceData };
    indexes: { 'by-createdAt': string };
  };
}

const DB_NAME = 'cpm-smarthome-db';
const DB_VERSION = 1;
const LEGACY_WORKSPACE_KEY = 'cpm-workspace-state-v1';
const PUBLIC_LISTINGS_KEY = 'angia-public-listings-directory-v1';

let dbPromise: Promise<IDBPDatabase<CPMDBSchema>> | null = null;

function getDB() {
  if (!dbPromise) {
    dbPromise = openDB<CPMDBSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('glb_models')) {
          db.createObjectStore('glb_models', { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains('chat_messages')) {
          const store = db.createObjectStore('chat_messages', { keyPath: 'id' });
          store.createIndex('by-room', 'roomId');
          store.createIndex('by-timestamp', 'timestamp');
        }
        if (!db.objectStoreNames.contains('zalo_logs')) {
          const store = db.createObjectStore('zalo_logs', { keyPath: 'id' });
          store.createIndex('by-sentAt', 'sentAt');
        }
        if (!db.objectStoreNames.contains('backup_snapshots')) {
          const store = db.createObjectStore('backup_snapshots', { keyPath: 'id' });
          store.createIndex('by-createdAt', 'createdAt');
        }
      },
    });
  }
  return dbPromise;
}

export const storageService = {
  /**
   * Loads the workspace strictly isolated to `tenantId`.
   * Landlord A and Landlord B never share a storage slot.
   */
  loadWorkspace(tenantId: string = DEFAULT_DEMO_TENANT_ID): CPMWorkspaceData | null {
    const safeTenant = sanitizeTenantId(tenantId);
    try {
      const scopedRaw = localStorage.getItem(getTenantStorageKey(safeTenant));
      if (scopedRaw) {
        const parsed = JSON.parse(scopedRaw) as CPMWorkspaceData;
        return stampWorkspaceTenant(parsed, safeTenant);
      }
      // One-time legacy migration ONLY for the default demo landlord account
      if (safeTenant === DEFAULT_DEMO_TENANT_ID) {
        const legacyRaw = localStorage.getItem(LEGACY_WORKSPACE_KEY);
        if (legacyRaw) {
          const parsed = stampWorkspaceTenant(
            JSON.parse(legacyRaw) as CPMWorkspaceData,
            safeTenant
          );
          localStorage.setItem(getTenantStorageKey(safeTenant), JSON.stringify(parsed));
          return parsed;
        }
      }
      return null;
    } catch {
      return null;
    }
  },

  saveWorkspace(data: CPMWorkspaceData, tenantId?: string): void {
    const safeTenant = sanitizeTenantId(tenantId ?? data.ownerTenantId ?? DEFAULT_DEMO_TENANT_ID);
    const stamped = stampWorkspaceTenant(data, safeTenant);
    try {
      localStorage.setItem(getTenantStorageKey(safeTenant), JSON.stringify(stamped));
    } catch (err) {
      console.error('Failed to persist tenant workspace to localStorage:', err);
    }
  },

  /**
   * Public directory of published vacant rooms across landlords.
   * Only published vacant room cards are stored here — never private tenants/invoices.
   */
  loadPublicListingsDirectory(): RentalListing[] {
    try {
      const raw = localStorage.getItem(PUBLIC_LISTINGS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as Record<string, RentalListing[]>;
      if (!parsed || typeof parsed !== 'object') return [];
      return Object.values(parsed).flat();
    } catch {
      return [];
    }
  },

  syncPublicListingsForTenant(tenantId: string, listings: RentalListing[]): void {
    const safeTenant = sanitizeTenantId(tenantId);
    try {
      const raw = localStorage.getItem(PUBLIC_LISTINGS_KEY);
      const directory: Record<string, RentalListing[]> = raw ? JSON.parse(raw) : {};
      directory[safeTenant] = listings;
      localStorage.setItem(PUBLIC_LISTINGS_KEY, JSON.stringify(directory));
    } catch {
      // Ignore quota errors
    }
  },

  async saveGLB(
    fileName: string,
    blob: Blob,
    tenantId: string = DEFAULT_DEMO_TENANT_ID
  ): Promise<void> {
    const safeTenant = sanitizeTenantId(tenantId);
    const db = await getDB();
    await db.put('glb_models', {
      key: getTenantDbKey(safeTenant, 'active-building-model'),
      ownerTenantId: safeTenant,
      fileName,
      blob,
      savedAt: new Date().toISOString(),
    });
  },

  async loadGLB(
    tenantId: string = DEFAULT_DEMO_TENANT_ID
  ): Promise<{ fileName: string; blob: Blob; savedAt: string } | null> {
    const safeTenant = sanitizeTenantId(tenantId);
    try {
      const db = await getDB();
      const record =
        (await db.get('glb_models', getTenantDbKey(safeTenant, 'active-building-model'))) ??
        (safeTenant === DEFAULT_DEMO_TENANT_ID
          ? await db.get('glb_models', 'active-building-model')
          : undefined);
      return record
        ? { fileName: record.fileName, blob: record.blob, savedAt: record.savedAt }
        : null;
    } catch {
      return null;
    }
  },

  async clearGLB(tenantId: string = DEFAULT_DEMO_TENANT_ID): Promise<void> {
    const safeTenant = sanitizeTenantId(tenantId);
    const db = await getDB();
    await db.delete('glb_models', getTenantDbKey(safeTenant, 'active-building-model'));
  },

  async getAllChatMessages(tenantId: string = DEFAULT_DEMO_TENANT_ID): Promise<ChatMessage[]> {
    const safeTenant = sanitizeTenantId(tenantId);
    try {
      const db = await getDB();
      const items = await db.getAllFromIndex('chat_messages', 'by-timestamp');
      return items.filter(
        (m) => (m.ownerTenantId ?? DEFAULT_DEMO_TENANT_ID) === safeTenant
      );
    } catch {
      return [];
    }
  },

  async saveChatMessage(
    msg: ChatMessage,
    tenantId: string = DEFAULT_DEMO_TENANT_ID
  ): Promise<void> {
    const safeTenant = sanitizeTenantId(tenantId);
    const db = await getDB();
    await db.put('chat_messages', { ...msg, ownerTenantId: safeTenant });
  },

  async getAllZaloLogs(tenantId: string = DEFAULT_DEMO_TENANT_ID): Promise<ZaloDispatchLog[]> {
    const safeTenant = sanitizeTenantId(tenantId);
    try {
      const db = await getDB();
      const items = await db.getAllFromIndex('zalo_logs', 'by-sentAt');
      return items
        .filter((log) => (log.ownerTenantId ?? DEFAULT_DEMO_TENANT_ID) === safeTenant)
        .reverse();
    } catch {
      return [];
    }
  },

  async saveZaloLog(
    log: ZaloDispatchLog,
    tenantId: string = DEFAULT_DEMO_TENANT_ID
  ): Promise<void> {
    const safeTenant = sanitizeTenantId(tenantId);
    const db = await getDB();
    await db.put('zalo_logs', { ...log, ownerTenantId: safeTenant });
  },

  async saveLocalBackupSnapshot(
    snapshot: BackupSnapshot,
    data: CPMWorkspaceData,
    tenantId?: string
  ): Promise<void> {
    const safeTenant = sanitizeTenantId(
      tenantId ?? snapshot.ownerTenantId ?? data.ownerTenantId ?? DEFAULT_DEMO_TENANT_ID
    );
    const db = await getDB();
    await db.put('backup_snapshots', {
      ...snapshot,
      ownerTenantId: safeTenant,
      data: stampWorkspaceTenant(data, safeTenant),
    });
    // Keep latest 30 snapshots per tenant in IndexedDB
    const all = (await db.getAllFromIndex('backup_snapshots', 'by-createdAt')).filter(
      (s) => (s.ownerTenantId ?? DEFAULT_DEMO_TENANT_ID) === safeTenant
    );
    if (all.length > 30) {
      const toRemove = all.slice(0, all.length - 30);
      const tx = db.transaction('backup_snapshots', 'readwrite');
      for (const old of toRemove) {
        await tx.store.delete(old.id);
      }
      await tx.done;
    }
  },

  async listLocalBackups(
    tenantId: string = DEFAULT_DEMO_TENANT_ID
  ): Promise<Array<BackupSnapshot & { data: CPMWorkspaceData }>> {
    const safeTenant = sanitizeTenantId(tenantId);
    try {
      const db = await getDB();
      const all = await db.getAllFromIndex('backup_snapshots', 'by-createdAt');
      return all
        .filter((s) => (s.ownerTenantId ?? DEFAULT_DEMO_TENANT_ID) === safeTenant)
        .reverse();
    } catch {
      return [];
    }
  },
};
