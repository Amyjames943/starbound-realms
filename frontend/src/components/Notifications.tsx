import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNotificationsData } from '../hooks/useNotifications';

// ── Styles ────────────────────────────────────────────────────────────────────

const styles: Record<string, React.CSSProperties> = {
  stack: {
    position: 'fixed',
    bottom: '1.5rem',
    right: '1.5rem',
    zIndex: 100,
    display: 'flex',
    flexDirection: 'column',
    gap: '0.75rem',
    maxWidth: 'min(380px, calc(100vw - 3rem))',
  },

  toast: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '0.75rem',
    background: 'var(--bg-card)',
    border: '1px solid rgba(252, 129, 129, 0.4)',
    borderLeft: '4px solid var(--red)',
    borderRadius: '8px',
    padding: '0.75rem 1rem',
    boxShadow: '0 8px 24px rgba(0, 0, 0, 0.4)',
    color: 'var(--red)',
    fontSize: '0.85rem',
    lineHeight: 1.5,
  },

  message: {
    flex: 1,
    margin: 0,
    wordBreak: 'break-word',
  },

  dismiss: {
    background: 'transparent',
    border: 'none',
    color: 'var(--text-muted)',
    cursor: 'pointer',
    fontSize: '1rem',
    lineHeight: 1,
    padding: 0,
    fontFamily: 'inherit',
  },
};

// ── Context ───────────────────────────────────────────────────────────────────

export interface Notification {
  id: number;
  message: string;
}

/** How long a toast stays on screen before it dismisses itself. */
export const DEFAULT_AUTO_DISMISS_MS = 8000;

/** Maximum number of toasts shown at once; extra notifications wait in the queue. */
export const DEFAULT_MAX_VISIBLE_TOASTS = 3;

interface NotificationContextValue {
  notify: (message: string) => number;
  dismiss: (id: number) => void;
}

const NotificationContext = createContext<NotificationContextValue | null>(null);

/**
 * Holds the queue of active notifications and renders them in a single,
 * fixed-position toast stack so every error surfaces in the same place.
 */
export function NotificationProvider({
  children,
  maxVisible = DEFAULT_MAX_VISIBLE_TOASTS,
  autoDismissMs = DEFAULT_AUTO_DISMISS_MS,
}: {
  children: React.ReactNode;
  /** Cap on simultaneously visible toasts. Oldest queued notifications show first. */
  maxVisible?: number;
  /** Time a visible toast stays before dismissing itself. Use 0 to keep toasts until dismissed. */
  autoDismissMs?: number;
}) {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const nextId = useRef(0);

  const notify = useCallback((message: string) => {
    const id = nextId.current++;
    setNotifications((current) => [...current, { id, message }]);
    return id;
  }, []);

  const dismiss = useCallback((id: number) => {
    setNotifications((current) => current.filter((n) => n.id !== id));
  }, []);

  const value = useMemo(() => ({ notify, dismiss }), [notify, dismiss]);

  // Only the oldest `maxVisible` notifications are rendered; the rest stay
  // queued and appear as visible toasts are dismissed.
  const visible = notifications.slice(0, Math.max(0, maxVisible));

  return (
    <NotificationContext.Provider value={value}>
      {children}
      <div style={styles.stack} aria-live="assertive">
        {visible.map((n) => (
          <Toast key={n.id} notification={n} onDismiss={dismiss} autoDismissMs={autoDismissMs} />
        ))}
      </div>
    </NotificationContext.Provider>
  );
}

/**
 * One visible toast. Its timer starts when it is first rendered, so a queued
 * notification does not run down while it is still waiting for a free slot.
 */
function Toast({
  notification,
  onDismiss,
  autoDismissMs,
}: {
  notification: Notification;
  onDismiss: (id: number) => void;
  autoDismissMs: number;
}) {
  const { id, message } = notification;

  useEffect(() => {
    if (autoDismissMs <= 0) return;
    const timer = setTimeout(() => onDismiss(id), autoDismissMs);
    return () => clearTimeout(timer);
  }, [id, onDismiss, autoDismissMs]);

  return (
    <div style={styles.toast} role="alert">
      <p style={styles.message}>{message}</p>
      <button
        type="button"
        style={styles.dismiss}
        onClick={() => onDismiss(id)}
        aria-label="Dismiss notification"
      >
        ×
      </button>
    </div>
  );
}

// ── Hooks ─────────────────────────────────────────────────────────────────────

/** Imperative access to the notification queue. */
export function useNotifications(): NotificationContextValue {
  const ctx = useContext(NotificationContext);
  if (!ctx) {
    throw new Error('useNotifications must be used within a NotificationProvider');
  }
  return ctx;
}

/**
 * Shows `message` as a notification for as long as it is non-empty, and
 * removes it when the message is cleared, changes, or the caller unmounts.
 * The player can also dismiss it early.
 */
export function useNotification(message: string | null | undefined): void {
  const { notify, dismiss } = useNotifications();

  useEffect(() => {
    if (!message) {
      return;
    }
    const id = notify(message);
    return () => dismiss(id);
  }, [message, notify, dismiss]);
}

// ── Backend bridge (#218) ─────────────────────────────────────────────────────

/**
 * Polls the backend for real per-player notifications and surfaces any new
 * unread ones as toasts via the `NotificationProvider` context.
 *
 * Mount this once inside `NotificationProvider` when a wallet is connected.
 * It tracks which notification ids have already been shown so re-polls don't
 * re-display the same message.
 */
export function BackendNotificationsBridge({
  backendUrl,
  address,
}: {
  backendUrl: string;
  address: string | null;
}) {
  const { notify } = useNotifications();
  const { notifications } = useNotificationsData(backendUrl, address);
  const shownIds = useRef<Set<number>>(new Set());

  useEffect(() => {
    for (const n of notifications) {
      if (!n.read && !shownIds.current.has(n.id)) {
        shownIds.current.add(n.id);
        notify(n.message);
      }
    }
  }, [notifications, notify]);

  return null;
}
