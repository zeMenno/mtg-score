import { useT, type MessageKey } from '../../i18n';
import type { WakeLockState } from '../platform/wakeLock';

const LABELS: Record<WakeLockState, MessageKey> = {
  active: 'wakeLock.active',
  inactive: 'wakeLock.inactive',
  unsupported: 'wakeLock.unsupported',
  error: 'wakeLock.error',
};

/** Small text badge telling whether the screen is being kept on. */
export function WakeLockStatus({ state }: { state: WakeLockState }) {
  const t = useT();
  return (
    <p
      className={`text-sm ${state === 'active' ? 'text-success' : 'text-ink-muted'}`}
      data-testid="wakelock-status"
      data-state={state}
    >
      {t(LABELS[state])}
    </p>
  );
}
