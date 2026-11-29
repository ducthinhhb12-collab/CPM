export type EventType =
  | 'WORKSPACE_SYNCED'
  | 'ROOM_UPDATED'
  | 'ROOM_PINNED'
  | 'INVOICE_CREATED'
  | 'INVOICE_PAID'
  | 'DEVICE_TOGGLED'
  | 'ZALO_DISPATCHED'
  | 'CHAT_MESSAGE'
  | 'MAINTENANCE_UPDATED'
  | 'BACKUP_CREATED';

export interface EventBusMessage {
  id: string;
  type: EventType;
  payload: unknown;
  timestamp: number;
  senderTabId: string;
}

type Subscriber = (event: EventBusMessage) => void;

const STORAGE_KEY = 'cpm-event-bus-queue-v1';

class CPMEventBus {
  private channel: BroadcastChannel | null = null;
  private subscribers: Set<Subscriber> = new Set();
  private tabId: string;

  constructor() {
    this.tabId =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `tab-${Date.now()}-${Math.random().toString(16).slice(2)}`;

    if (typeof window !== 'undefined') {
      if ('BroadcastChannel' in window) {
        try {
          this.channel = new BroadcastChannel('cpm-platform-channel');
          this.channel.onmessage = (e: MessageEvent<EventBusMessage>) => {
            if (e.data && e.data.senderTabId !== this.tabId) {
              this.notify(e.data);
            }
          };
        } catch {
          this.channel = null;
        }
      }

      window.addEventListener('storage', (e) => {
        if (e.key === STORAGE_KEY && e.newValue) {
          try {
            const list = JSON.parse(e.newValue) as EventBusMessage[];
            const latest = list[list.length - 1];
            if (latest && latest.senderTabId !== this.tabId) {
              this.notify(latest);
            }
          } catch {
            // ignore malformed storage payloads
          }
        }
      });
    }
  }

  private notify(event: EventBusMessage) {
    this.subscribers.forEach((cb) => {
      try {
        cb(event);
      } catch (err) {
        console.error('EventBus subscriber failed:', err);
      }
    });
  }

  post(type: EventType, payload: unknown): EventBusMessage {
    const event: EventBusMessage = {
      id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      type,
      payload,
      timestamp: Date.now(),
      senderTabId: this.tabId,
    };

    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        const queue: EventBusMessage[] = raw ? JSON.parse(raw) : [];
        queue.push(event);
        if (queue.length > 50) queue.shift();
        localStorage.setItem(STORAGE_KEY, JSON.stringify(queue));
      } catch {
        // localStorage quota fallback
      }

      if (this.channel) {
        try {
          this.channel.postMessage(event);
        } catch {
          // channel closed
        }
      }
    }

    this.notify(event);
    return event;
  }

  subscribe(callback: Subscriber): () => void {
    this.subscribers.add(callback);
    return () => {
      this.subscribers.delete(callback);
    };
  }
}

export const eventBus = new CPMEventBus();
