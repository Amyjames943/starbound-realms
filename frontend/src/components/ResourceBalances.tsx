import { useEffect, useRef, useState } from 'react';
import { ResourceType } from '@starbound-realms/sdk';
import { ResourceBalances as Balances } from '../hooks/useResourceBalances';

const RESOURCES: { type: ResourceType; code: string }[] = [
  { type: 'Iron', code: 'IRON' },
  { type: 'Energy', code: 'NRGY' },
  { type: 'Plasma', code: 'PLSM' },
];

/** Visually hidden but still read by screen readers. */
const visuallyHidden: React.CSSProperties = {
  position: 'absolute',
  width: '1px',
  height: '1px',
  padding: 0,
  margin: '-1px',
  overflow: 'hidden',
  clip: 'rect(0, 0, 0, 0)',
  whiteSpace: 'nowrap',
  border: 0,
};

const styles: Record<string, React.CSSProperties> = {
  panel: {
    background: 'var(--bg-card)',
    border: '1px solid var(--border)',
    borderRadius: '12px',
    padding: '1.5rem',
    marginTop: '1rem',
  },
  title: {
    fontSize: '1rem',
    fontWeight: 700,
    color: 'var(--text)',
    marginBottom: '1rem',
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(3, 1fr)',
    gap: '0.75rem',
  },
  cell: {
    textAlign: 'center',
    fontSize: '0.8rem',
    color: 'var(--text-muted)',
  },
  amount: {
    fontSize: '1.3rem',
    fontWeight: 700,
    color: 'var(--text)',
    display: 'block',
  },
};

export interface ResourceBalancesProps {
  balances: Balances | null;
}

/** Summarises how each balance moved between two snapshots, e.g. "+50 Iron, -6 Plasma". */
function describeBalanceChanges(previous: Balances | null, next: Balances | null): string {
  if (!previous || !next) {
    return '';
  }
  return RESOURCES.flatMap(({ type }) => {
    const delta = next[type] - previous[type];
    return delta === 0n ? [] : [`${delta > 0n ? '+' : ''}${delta.toString()} ${type}`];
  }).join(', ');
}

/** Shows the connected player's resource balances, next to where resources get spent. */
export function ResourceBalances({ balances }: ResourceBalancesProps) {
  const previousBalances = useRef<Balances | null>(null);
  const [announcement, setAnnouncement] = useState('');

  useEffect(() => {
    setAnnouncement(describeBalanceChanges(previousBalances.current, balances));
    previousBalances.current = balances;
  }, [balances]);

  if (!balances) {
    return null;
  }

  return (
    <div style={styles.panel}>
      <div style={styles.title}>Your Resources</div>
      <div style={styles.grid}>
        {RESOURCES.map(({ type, code }) => (
          <div key={type} style={styles.cell}>
            <span style={styles.amount}>{balances[type].toString()}</span>
            {code}
          </div>
        ))}
      </div>
      <div role="status" aria-live="polite" aria-atomic="true" style={visuallyHidden}>
        {announcement}
      </div>
    </div>
  );
}
