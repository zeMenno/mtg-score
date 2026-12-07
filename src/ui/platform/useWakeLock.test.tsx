import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { stubNavigator } from '../../../test/helpers/navigator';
import { useWakeLock } from './useWakeLock';

function Probe({ enabled }: { enabled: boolean }) {
  const state = useWakeLock(enabled);
  return <p data-testid="state">{state}</p>;
}

function stubWakeLock() {
  const release = vi.fn(() => Promise.resolve());
  const sentinel = Object.assign(new EventTarget(), { released: false, release });
  const request = vi.fn(() => Promise.resolve(sentinel));
  stubNavigator('wakeLock', { request });
  return { request, release };
}

describe('useWakeLock', () => {
  it('is unsupported when the API is missing', () => {
    render(<Probe enabled />);
    expect(screen.getByTestId('state')).toHaveTextContent('unsupported');
  });

  it('acquires while mounted and enabled, releases on unmount', async () => {
    const { request, release } = stubWakeLock();
    const { unmount } = render(<Probe enabled />);
    expect(await screen.findByText('active')).toBeInTheDocument();
    expect(request).toHaveBeenCalledWith('screen');
    unmount();
    await act(async () => {
      await Promise.resolve();
    });
    expect(release).toHaveBeenCalled();
  });

  it('does nothing while disabled and acquires once enabled', async () => {
    const { request } = stubWakeLock();
    const { rerender } = render(<Probe enabled={false} />);
    expect(screen.getByTestId('state')).toHaveTextContent('inactive');
    expect(request).not.toHaveBeenCalled();
    rerender(<Probe enabled />);
    expect(await screen.findByText('active')).toBeInTheDocument();
    rerender(<Probe enabled={false} />);
    expect(await screen.findByText('inactive')).toBeInTheDocument();
  });
});
