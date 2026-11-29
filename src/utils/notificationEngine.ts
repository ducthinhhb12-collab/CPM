import type { SmartNotification } from '../types/cpm';

/**
 * Quiet hours span 22:00 to 07:00. Only priority 1 (urgent) notifications pass during quiet hours.
 */
export function isWithinQuietHours(hour24: number): boolean {
  return hour24 >= 22 || hour24 < 7;
}

export function filterVisibleNotifications(
  notifications: SmartNotification[],
  quietHoursEnabled: boolean,
  currentHour24: number
): SmartNotification[] {
  const quiet = quietHoursEnabled && isWithinQuietHours(currentHour24);
  return notifications
    .filter((n) => (!quiet ? true : n.priority === 1))
    .sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
}

export interface GroupedNotifications {
  groupKey: string;
  items: SmartNotification[];
  highestPriority: 1 | 2 | 3;
}

export function groupNotificationsBySourceAndRoom(
  notifications: SmartNotification[]
): GroupedNotifications[] {
  const map = new Map<string, SmartNotification[]>();

  for (const item of notifications) {
    const key = `${item.source}:${item.roomId ?? 'general'}`;
    const existing = map.get(key) ?? [];
    existing.push(item);
    map.set(key, existing);
  }

  return Array.from(map.entries())
    .map(([groupKey, items]) => ({
      groupKey,
      items,
      highestPriority: Math.min(...items.map((i) => i.priority)) as 1 | 2 | 3,
    }))
    .sort((a, b) => a.highestPriority - b.highestPriority);
}
