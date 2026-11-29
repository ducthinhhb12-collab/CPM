import type { ZaloMethod } from '../types/cpm';

/**
 * Normalize Vietnamese phone numbers (+84, 84, 0084, 0) into 0xxxxxxxxx for zalo.me deep links.
 */
export function normalizeVietnamPhone(rawPhone: string): string {
  const digits = rawPhone.replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (digits.startsWith('0084')) return '0' + digits.slice(4);
  if (digits.startsWith('84') && digits.length >= 10) return '0' + digits.slice(2);
  if (digits.startsWith('0')) return digits;
  return '0' + digits;
}

/**
 * Format phone into E.164 (+84xxxxxxxxx) for ZNS / Zalo OA API calls.
 */
export function toE164VietnamPhone(rawPhone: string): string {
  const local = normalizeVietnamPhone(rawPhone);
  if (!local) return '';
  return '+84' + local.slice(1);
}

/**
 * Render template string replacing {key} variables safely.
 */
export function renderZaloTemplate(
  template: string,
  variables: Record<string, string | number>
): string {
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key) => {
    if (key in variables) {
      return String(variables[key]);
    }
    return match;
  });
}

export function buildZaloDeepLink(phone: string, message: string): string {
  const normalized = normalizeVietnamPhone(phone);
  return `https://zalo.me/${normalized}?text=${encodeURIComponent(message)}`;
}

export interface ZaloRoutingTarget {
  hasInteractedIn7Days?: boolean;
  zaloUserId?: string;
}

/**
 * Two-layer Zalo routing strategy respecting Zalo OA's 7-day interaction rule.
 */
export function selectZaloDispatchMethod(target: ZaloRoutingTarget): ZaloMethod {
  if (target.hasInteractedIn7Days && target.zaloUserId) {
    return 'oa_api';
  }
  if (target.zaloUserId) {
    return 'zns';
  }
  return 'zalo_me';
}
