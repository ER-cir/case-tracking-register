import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api, buildApiUrl } from '../api/client';
import type { NotificationItem } from '../types';
import { playNotificationChime } from '../utils/sound';
import { useAuth } from './AuthContext';

export interface ToastItem {
  id: string;
  title: string;
  message: string;
  caseId?: number | null;
  type?: string;
}

export type ConnectionMode = 'sse' | 'polling' | 'connecting';

type CaseUpdateListener = (payload: Record<string, unknown>) => void;

interface NotificationContextValue {
  notifications: NotificationItem[];
  unreadCount: number;
  connected: boolean;
  connectionMode: ConnectionMode;
  toasts: ToastItem[];
  refreshNotifications: () => Promise<void>;
  markRead: (id: number) => Promise<void>;
  markAllRead: () => Promise<void>;
  dismissToast: (id: string) => void;
  pushLocalToast: (title: string, message: string, caseId?: number | null, type?: string) => void;
  subscribeCaseUpdates: (listener: CaseUpdateListener) => () => void;
}

const POLL_INTERVAL_MS = 15_000;
const SSE_INITIAL_RETRY_MS = 5_000;
const SSE_MAX_RETRY_MS = 60_000;

const NotificationContext = createContext<NotificationContextValue | undefined>(undefined);

export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const { token, user } = useAuth();
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [connectionMode, setConnectionMode] = useState<ConnectionMode>('connecting');
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const listenersRef = useRef<Set<CaseUpdateListener>>(new Set());
  const seenIdsRef = useRef<Set<number>>(new Set());
  const initializedRef = useRef<boolean>(false);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushLocalToast = useCallback(
    (title: string, message: string, caseId?: number | null, type?: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [{ id, title, message, caseId, type }, ...prev].slice(0, 4));
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, type === 'EXPEDITE' ? 9500 : 6500);
    },
    []
  );

  const fetchNotifications = useCallback(
    async (notifyNew: boolean) => {
      if (!token) return;
      try {
        const res = await api.getNotifications();
        const list = res.notifications || [];
        const newUnread: NotificationItem[] = [];

        if (!initializedRef.current) {
          list.forEach((item) => {
            if (typeof item.id === 'number') {
              seenIdsRef.current.add(item.id);
            }
          });
          initializedRef.current = true;
        } else {
          for (const item of list) {
            if (typeof item.id === 'number' && !seenIdsRef.current.has(item.id)) {
              seenIdsRef.current.add(item.id);
              if (notifyNew && !item.is_read) {
                newUnread.push(item);
              }
            }
          }
        }

        setNotifications(list);
        setUnreadCount(res.unread_count ?? 0);

        if (newUnread.length > 0) {
          // Display newest toast on top (iterate oldest -> newest)
          [...newUnread]
            .reverse()
            .slice(-3)
            .forEach((item) => {
              pushLocalToast(
                item.title || 'แจ้งเตือนใบคดี',
                item.message || '',
                item.case_id,
                item.type
              );
            });
          playNotificationChime();
          newUnread.forEach((item) => {
            listenersRef.current.forEach((fn) => fn({ case_id: item.case_id ?? undefined }));
          });
        }
      } catch {
        // ignore transient error
      }
    },
    [token, pushLocalToast]
  );

  const refreshNotifications = useCallback(async () => {
    await fetchNotifications(false);
  }, [fetchNotifications]);

  const markRead = useCallback(
    async (id: number) => {
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, is_read: 1 } : n))
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
      try {
        await api.markNotificationRead(id);
      } catch {
        refreshNotifications();
      }
    },
    [refreshNotifications]
  );

  const markAllRead = useCallback(async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
    setUnreadCount(0);
    try {
      await api.markAllNotificationsRead();
    } catch {
      refreshNotifications();
    }
  }, [refreshNotifications]);

  const subscribeCaseUpdates = useCallback((listener: CaseUpdateListener) => {
    listenersRef.current.add(listener);
    return () => {
      listenersRef.current.delete(listener);
    };
  }, []);

  useEffect(() => {
    if (!token || !user) {
      setNotifications([]);
      setUnreadCount(0);
      setConnectionMode('connecting');
      seenIdsRef.current = new Set();
      initializedRef.current = false;
      return;
    }

    let cancelled = false;
    let es: EventSource | null = null;
    let retryTimer: number | null = null;
    let retryDelayMs = SSE_INITIAL_RETRY_MS;

    seenIdsRef.current = new Set();
    initializedRef.current = false;
    setConnectionMode('connecting');

    // Initial load (populates seenIdsRef without firing toasts)
    fetchNotifications(false);

    const handleNotification = (ev: MessageEvent) => {
      try {
        const data = JSON.parse(ev.data) as NotificationItem & { body?: string };
        const item: NotificationItem = {
          id: data.id ?? Date.now(),
          case_id: data.case_id ?? null,
          tracking_code: data.tracking_code ?? null,
          title: data.title || 'แจ้งเตือนใบคดี',
          message: data.message || data.body || '',
          type: data.type,
          is_read: 0,
          created_at: data.created_at || new Date().toISOString(),
        };

        if (seenIdsRef.current.has(item.id)) {
          return;
        }
        seenIdsRef.current.add(item.id);
        initializedRef.current = true;

        setNotifications((prev) => {
          const exists = prev.some((n) => n.id === item.id);
          return exists ? prev : [item, ...prev].slice(0, 50);
        });
        setUnreadCount((prev) => prev + 1);
        pushLocalToast(item.title, item.message, item.case_id, item.type);
        playNotificationChime();
      } catch {
        fetchNotifications(true);
      }
    };

    const handleCaseUpdate = (ev: MessageEvent) => {
      try {
        const data = JSON.parse(ev.data) as Record<string, unknown>;
        listenersRef.current.forEach((fn) => fn(data));
      } catch {
        listenersRef.current.forEach((fn) => fn({}));
      }
    };

    const closeEventSource = () => {
      if (es) {
        es.removeEventListener('notification', handleNotification);
        es.removeEventListener('case_update', handleCaseUpdate);
        es.close();
        es = null;
      }
    };

    const scheduleSseReconnect = () => {
      if (cancelled || retryTimer !== null) return;
      const delay = retryDelayMs;
      retryDelayMs = Math.min(retryDelayMs * 2, SSE_MAX_RETRY_MS);
      retryTimer = window.setTimeout(() => {
        retryTimer = null;
        if (cancelled) return;
        if (document.visibilityState === 'visible') {
          connectSse();
        }
      }, delay);
    };

    const connectSse = () => {
      if (cancelled) return;
      if (typeof EventSource === 'undefined') {
        setConnectionMode('polling');
        return;
      }

      closeEventSource();
      const streamUrl = buildApiUrl(`/api/notifications/stream?token=${encodeURIComponent(token)}`);
      const source = new EventSource(streamUrl);
      es = source;

      source.onopen = () => {
        if (cancelled) return;
        retryDelayMs = SSE_INITIAL_RETRY_MS;
        setConnectionMode('sse');
      };

      source.onerror = () => {
        if (cancelled) return;
        // Close immediately to avoid native 3s retry loop on serverless timeouts
        closeEventSource();
        setConnectionMode('polling');
        scheduleSseReconnect();
      };

      source.addEventListener('notification', handleNotification);
      source.addEventListener('case_update', handleCaseUpdate);
    };

    connectSse();

    // Smart polling every 15s while tab is visible
    const pollTimer = window.setInterval(() => {
      if (!cancelled && document.visibilityState === 'visible') {
        fetchNotifications(true);
      }
    }, POLL_INTERVAL_MS);

    // Immediate poll when returning to the tab (+ silent SSE retry if disconnected)
    const handleVisibilityChange = () => {
      if (cancelled || document.visibilityState !== 'visible') return;
      fetchNotifications(true);
      if (!es && retryTimer === null) {
        connectSse();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      cancelled = true;
      window.clearInterval(pollTimer);
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
        retryTimer = null;
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      closeEventSource();
      setConnectionMode('connecting');
    };
  }, [token, user, fetchNotifications, pushLocalToast]);

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        unreadCount,
        connected: connectionMode === 'sse',
        connectionMode,
        toasts,
        refreshNotifications,
        markRead,
        markAllRead,
        dismissToast,
        pushLocalToast,
        subscribeCaseUpdates,
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotifications(): NotificationContextValue {
  const ctx = useContext(NotificationContext);
  if (!ctx) throw new Error('useNotifications must be used inside NotificationProvider');
  return ctx;
}
