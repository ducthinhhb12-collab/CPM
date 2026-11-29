import type {
  AuthProvider,
  AuthSession,
  ContactLog,
  ContactMethod,
  RegisteredAccount,
  UserRole,
} from '../types/cpm';
import { normalizeVietnamPhone } from './zaloHelpers';
import {
  DEFAULT_DEMO_TENANT_ID,
  SECOND_DEMO_TENANT_ID,
} from './tenantIsolation';

const ACCOUNTS_KEY = 'cpm_registered_accounts_v2';
const LEGACY_ACCOUNTS_KEY = 'cpm_registered_accounts_v1';
const SESSION_KEY = 'cpm_auth_session_v2';

export const DEFAULT_ACCOUNTS: RegisteredAccount[] = [
  {
    id: 'acc-landlord-01',
    email: 'admin@cpm-tower.vn',
    passwordHash: 'cpm2026',
    fullName: 'Ban Quản Lý An Gia — Quận 3',
    role: 'landlord',
    provider: 'email',
    providerId: 'email:admin@cpm-tower.vn',
    landlordTenantId: DEFAULT_DEMO_TENANT_ID,
    cccdVerified: true,
    createdAt: '2026-01-10T08:00:00.000Z',
  },
  {
    id: 'acc-landlord-02',
    email: 'landlord2@angia-home.vn',
    passwordHash: 'angia2026',
    fullName: 'Trần Thị B — An Gia Garden Bình Thạnh',
    role: 'landlord',
    provider: 'email',
    providerId: 'email:landlord2@angia-home.vn',
    landlordTenantId: SECOND_DEMO_TENANT_ID,
    cccdVerified: true,
    createdAt: '2026-02-05T08:00:00.000Z',
  },
  {
    id: 'acc-tenant-google-01',
    email: 'thaovy.tran@gmail.com',
    fullName: 'Trần Thảo Vy',
    role: 'tenant',
    provider: 'google',
    providerId: 'google:thaovy-201',
    tenantId: 'ten-03',
    landlordTenantId: DEFAULT_DEMO_TENANT_ID,
    createdAt: '2026-02-15T09:30:00.000Z',
  },
  {
    id: 'acc-tenant-fb-01',
    email: 'minhquan.nguyen@facebook.com',
    fullName: 'Nguyễn Minh Quân',
    role: 'tenant',
    provider: 'facebook',
    providerId: 'facebook:minhquan-101',
    tenantId: 'ten-01',
    landlordTenantId: DEFAULT_DEMO_TENANT_ID,
    createdAt: '2026-02-20T10:15:00.000Z',
  },
];

export interface AuthValidationResult {
  ok: boolean;
  error?: string;
  conflictCode?: 'OAUTH_EMAIL_EXISTS' | 'ROLE_IMMUTABLE' | 'INVALID_CREDENTIALS';
  account?: RegisteredAccount;
}

/**
 * Enforces immutable role per account, handles OAuth vs Email/Password email conflicts,
 * and binds each landlord to an isolated multi-tenant namespace (`landlordTenantId`).
 */
export function resolveAccountAuthentication(params: {
  accounts: RegisteredAccount[];
  email: string;
  password?: string;
  fullName?: string;
  role: UserRole;
  provider: AuthProvider;
  providerId?: string;
  tenantId?: string;
  landlordTenantId?: string;
  mode: 'login' | 'register';
}): AuthValidationResult {
  const normalizedEmail = params.email.trim().toLowerCase();
  if (!normalizedEmail || !normalizedEmail.includes('@')) {
    return { ok: false, error: 'Vui lòng nhập địa chỉ email hợp lệ.' };
  }

  const existing = params.accounts.find(
    (a) => a.email.toLowerCase() === normalizedEmail
  );

  // Conflict check: Role is fixed after registration
  if (existing && existing.role !== params.role) {
    const existingRoleLabel = existing.role === 'landlord' ? 'Chủ nhà' : 'Khách thuê';
    return {
      ok: false,
      conflictCode: 'ROLE_IMMUTABLE',
      error: `Email ${normalizedEmail} đã đăng ký cố định với vai trò ${existingRoleLabel}. Vui lòng dùng email khác nếu muốn tạo tài khoản vai trò khác.`,
    };
  }

  // OAuth flow (Google / Facebook) — strictly for Tenant role
  if (params.provider === 'google' || params.provider === 'facebook') {
    if (params.role !== 'tenant') {
      return {
        ok: false,
        conflictCode: 'ROLE_IMMUTABLE',
        error: 'Đăng nhập Google/Facebook chỉ áp dụng cho Khách thuê. Chủ nhà vui lòng đăng nhập bằng Email & Mật khẩu.',
      };
    }
    if (existing) {
      return {
        ok: true,
        account: {
          ...existing,
          landlordTenantId: existing.landlordTenantId ?? DEFAULT_DEMO_TENANT_ID,
        },
      };
    }
    const created: RegisteredAccount = {
      id: `acc-${Date.now().toString(36)}`,
      email: normalizedEmail,
      fullName: params.fullName?.trim() || normalizedEmail.split('@')[0],
      role: 'tenant',
      provider: params.provider,
      providerId: params.providerId || `${params.provider}:${normalizedEmail}`,
      tenantId: params.tenantId ?? 'ten-03',
      landlordTenantId: params.landlordTenantId ?? DEFAULT_DEMO_TENANT_ID,
      createdAt: new Date().toISOString(),
    };
    return { ok: true, account: created };
  }

  // Email/Password registration — block conflict if email already linked with OAuth
  if (params.mode === 'register') {
    if (existing) {
      if (existing.provider !== 'email') {
        const providerName = existing.provider === 'google' ? 'Google' : 'Facebook';
        return {
          ok: false,
          conflictCode: 'OAUTH_EMAIL_EXISTS',
          error: `Email ${normalizedEmail} đã tồn tại qua ${providerName} OAuth. Vui lòng đăng nhập bằng ${providerName} để liên kết tài khoản thay vì đăng ký trùng.`,
        };
      }
      return {
        ok: false,
        conflictCode: 'INVALID_CREDENTIALS',
        error: `Email ${normalizedEmail} đã được đăng ký. Vui lòng chuyển sang Đăng nhập.`,
      };
    }

    if (!params.password || params.password.length < 6) {
      return { ok: false, error: 'Mật khẩu tối thiểu 6 ký tự.' };
    }

    const newId = `acc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const created: RegisteredAccount = {
      id: newId,
      email: normalizedEmail,
      passwordHash: params.password,
      fullName:
        params.fullName?.trim() ||
        (params.role === 'landlord' ? 'Chủ nhà An Gia' : 'Khách thuê mới'),
      role: params.role,
      provider: 'email',
      providerId: `email:${normalizedEmail}`,
      tenantId: params.role === 'tenant' ? params.tenantId ?? 'ten-03' : undefined,
      landlordTenantId:
        params.role === 'landlord'
          ? `tenant-${newId}`
          : params.landlordTenantId ?? DEFAULT_DEMO_TENANT_ID,
      cccdVerified: params.role === 'landlord' ? false : undefined,
      createdAt: new Date().toISOString(),
    };
    return { ok: true, account: created };
  }

  // Email/Password login
  if (!existing) {
    return {
      ok: false,
      conflictCode: 'INVALID_CREDENTIALS',
      error: 'Không tìm thấy tài khoản với email này. Hãy kiểm tra lại hoặc chuyển sang Đăng ký.',
    };
  }

  if (existing.provider !== 'email') {
    const providerName = existing.provider === 'google' ? 'Google' : 'Facebook';
    return {
      ok: false,
      conflictCode: 'OAUTH_EMAIL_EXISTS',
      error: `Tài khoản ${normalizedEmail} được tạo bằng ${providerName}. Vui lòng dùng nút Đăng nhập với ${providerName}.`,
    };
  }

  if (!params.password || existing.passwordHash !== params.password) {
    return {
      ok: false,
      conflictCode: 'INVALID_CREDENTIALS',
      error: 'Mật khẩu không chính xác.',
    };
  }

  return {
    ok: true,
    account: {
      ...existing,
      landlordTenantId:
        existing.landlordTenantId ??
        (existing.role === 'landlord' ? `tenant-${existing.id}` : DEFAULT_DEMO_TENANT_ID),
    },
  };
}

export function accountToSession(account: RegisteredAccount, avatarUrl?: string): AuthSession {
  return {
    userId: account.id,
    email: account.email,
    fullName: account.fullName,
    role: account.role,
    provider: account.provider,
    providerId: account.providerId,
    avatarUrl,
    tenantId: account.tenantId,
    landlordTenantId:
      account.landlordTenantId ??
      (account.role === 'landlord' ? `tenant-${account.id}` : DEFAULT_DEMO_TENANT_ID),
    isLandlordVerified: account.cccdVerified,
    lastLoginAt: new Date().toISOString(),
  };
}

export function loadRegisteredAccounts(): RegisteredAccount[] {
  try {
    const raw = localStorage.getItem(ACCOUNTS_KEY) ?? localStorage.getItem(LEGACY_ACCOUNTS_KEY);
    if (!raw) return DEFAULT_ACCOUNTS;
    const parsed = JSON.parse(raw) as RegisteredAccount[];
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_ACCOUNTS;
    // Ensure default demo accounts exist alongside user-registered accounts
    const byEmail = new Map(parsed.map((a) => [a.email.toLowerCase(), a]));
    for (const def of DEFAULT_ACCOUNTS) {
      if (!byEmail.has(def.email.toLowerCase())) {
        byEmail.set(def.email.toLowerCase(), def);
      }
    }
    return Array.from(byEmail.values());
  } catch {
    return DEFAULT_ACCOUNTS;
  }
}

export function saveRegisteredAccounts(accounts: RegisteredAccount[]): void {
  try {
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSavedAuthSession(): AuthSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSession;
    if (!parsed?.userId || (parsed.role !== 'landlord' && parsed.role !== 'tenant')) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveAuthSession(session: AuthSession | null): void {
  try {
    if (!session) {
      localStorage.removeItem(SESSION_KEY);
    } else {
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function buildExternalContactUrl(params: {
  method: ContactMethod;
  landlordPhone: string;
  facebookPage?: string;
}): string {
  const digits = normalizeVietnamPhone(params.landlordPhone).replace(/\D/g, '');
  const localPhone = digits.startsWith('84') ? `0${digits.slice(2)}` : digits;

  if (params.method === 'zalo') {
    return `https://zalo.me/${localPhone}`;
  }
  if (params.method === 'facebook_messenger') {
    const handle = (params.facebookPage || 'cpm.residence.hcm').replace(/^@/, '');
    return `https://m.me/${handle}`;
  }
  return `tel:${localPhone}`;
}

export function createContactLogEntry(params: {
  tenantId: string;
  tenantName: string;
  roomId: string;
  roomNumber: string;
  listingTitle: string;
  landlordId?: string;
  landlordName: string;
  method: ContactMethod;
  now?: Date;
}): ContactLog {
  const ts = (params.now ?? new Date()).toISOString();
  return {
    id: `clog-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    tenantId: params.tenantId,
    tenantName: params.tenantName,
    roomId: params.roomId,
    roomNumber: params.roomNumber,
    listingTitle: params.listingTitle,
    landlordId: params.landlordId ?? 'landlord-cpm',
    landlordName: params.landlordName,
    method: params.method,
    timestamp: ts,
  };
}
