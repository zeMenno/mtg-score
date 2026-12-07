import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { WakeLockState } from '../platform/wakeLock';
import { WakeLockStatus } from './WakeLockStatus';

describe('WakeLockStatus', () => {
  it.each<[WakeLockState, string]>([
    ['active', 'Screen stays on'],
    ['inactive', 'Screen may turn off'],
    ['unsupported', "This browser can't keep the screen on"],
    ['error', "Couldn't keep the screen on (battery saver?)"],
  ])('%s', (state, text) => {
    render(<WakeLockStatus state={state} />);
    const status = screen.getByTestId('wakelock-status');
    expect(status).toHaveTextContent(text);
    expect(status).toHaveAttribute('data-state', state);
  });
});
