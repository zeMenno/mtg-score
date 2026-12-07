import { useEffect, useRef, useState } from 'react';
import type { Suggestion } from '../../core/rules/knockout';

/** How long a suggestion asks loudly (and, with auto-confirm, until it confirms itself). */
export const CONFIRM_SECONDS = 3;

export type Phase = 'asking' | 'waiting';

/**
 * The 3-second confirm: counts down from 3. When it runs out, auto-confirm confirms; otherwise the
 * prompt calms down to a compact bar that still waits for ✓ or "Not yet". Restarts whenever the
 * suggestion's condition changes.
 */
export function useConfirmCountdown(
  suggestion: Suggestion,
  autoConfirm: boolean,
  onConfirm: () => void,
): { phase: Phase; seconds: number } {
  const id = `${suggestion.key}#${suggestion.signature}`;
  const [state, setState] = useState({ id, phase: 'asking' as Phase, seconds: CONFIRM_SECONDS });
  const confirm = useRef(onConfirm);
  useEffect(() => {
    confirm.current = onConfirm;
  });

  // A new condition asks again from the start.
  if (state.id !== id) setState({ id, phase: 'asking', seconds: CONFIRM_SECONDS });

  useEffect(() => {
    let left = CONFIRM_SECONDS;
    const tick = setInterval(() => {
      left -= 1;
      if (left > 0) {
        setState((s) => ({ ...s, seconds: left }));
        return;
      }
      clearInterval(tick);
      if (autoConfirm) confirm.current();
      else setState((s) => ({ ...s, phase: 'waiting', seconds: 0 }));
    }, 1000);
    return () => clearInterval(tick);
  }, [id, autoConfirm]);

  return { phase: state.id === id ? state.phase : 'asking', seconds: state.seconds };
}
