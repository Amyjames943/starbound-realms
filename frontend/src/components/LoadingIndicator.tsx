import { useEffect, useRef, useState } from 'react';

export interface LoadingIndicatorProps {
  label?: string;
  /**
   * Whether the section is still loading. When it turns false the indicator
   * stays up until it has been visible for `minDisplayMs`. Defaults to true.
   */
  active?: boolean;
  /**
   * Minimum time (ms) the indicator stays visible once shown, so a fast
   * response does not flash a spinner for a few milliseconds. Defaults to 0
   * (hide as soon as `active` is false).
   */
  minDisplayMs?: number;
}

/**
 * Keeps `active` true for at least `minMs` after it first became true.
 * Returns whether the indicator should currently be shown.
 */
export function useMinimumDisplay(active: boolean, minMs: number): boolean {
  const [visible, setVisible] = useState(active);
  const shownAt = useRef<number | null>(active ? Date.now() : null);

  useEffect(() => {
    if (active) {
      if (shownAt.current === null) shownAt.current = Date.now();
      setVisible(true);
      return;
    }
    if (shownAt.current === null) {
      setVisible(false);
      return;
    }
    const remaining = Math.max(0, minMs - (Date.now() - shownAt.current));
    if (remaining === 0) {
      shownAt.current = null;
      setVisible(false);
      return;
    }
    const timer = setTimeout(() => {
      shownAt.current = null;
      setVisible(false);
    }, remaining);
    return () => clearTimeout(timer);
  }, [active, minMs]);

  return active || visible;
}

/** Shared visual and assistive loading status for asynchronous sections. */
export function LoadingIndicator({
  label = 'Loading…',
  active = true,
  minDisplayMs = 0,
}: LoadingIndicatorProps) {
  const shown = useMinimumDisplay(active, minDisplayMs);
  if (!shown) return null;

  return (
    <div className="loading-indicator" role="status" aria-live="polite" aria-label={label}>
      <span className="loading-indicator__spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}
