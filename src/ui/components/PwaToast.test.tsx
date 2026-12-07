import { act, render, screen } from '@testing-library/react';
import { fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stubNavigator } from '../../../test/helpers/navigator';
import { updateSW } from '../../../test/mocks/pwa-register';
import { resetPwaForTests, startPwa, usePwaStore } from '../platform/pwa';
import { OFFLINE_READY_MS, PwaToast } from './PwaToast';

describe('PwaToast', () => {
  beforeEach(() => {
    resetPwaForTests();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('quiet (on the board) hides the offline note but not the update prompt', () => {
    render(<PwaToast quiet />);
    act(() => {
      usePwaStore.setState({ offlineReady: true });
    });
    expect(screen.queryByTestId('pwa-offline-ready-toast')).not.toBeInTheDocument();
    act(() => {
      usePwaStore.setState({ needRefresh: true });
    });
    expect(screen.getByTestId('pwa-update-toast')).toBeInTheDocument();
  });

  it('renders nothing normally', () => {
    const { container } = render(<PwaToast />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows "ready to work offline" and hides it after a few seconds', () => {
    vi.useFakeTimers();
    render(<PwaToast />);
    act(() => {
      usePwaStore.setState({ offlineReady: true });
    });
    expect(screen.getByTestId('pwa-offline-ready-toast')).toHaveTextContent(
      'Ready to work offline.',
    );
    act(() => {
      vi.advanceTimersByTime(OFFLINE_READY_MS);
    });
    expect(screen.queryByTestId('pwa-offline-ready-toast')).not.toBeInTheDocument();
  });

  it('can be closed by hand', () => {
    render(<PwaToast />);
    act(() => {
      usePwaStore.setState({ offlineReady: true });
    });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('offers an update that stays until acted on', () => {
    vi.useFakeTimers();
    stubNavigator('serviceWorker', {});
    startPwa();
    render(<PwaToast />);
    act(() => {
      usePwaStore.setState({ needRefresh: true, offlineReady: true });
    });
    act(() => {
      vi.advanceTimersByTime(OFFLINE_READY_MS * 2);
    });
    expect(screen.getByTestId('pwa-update-toast')).toHaveTextContent('A new version is available.');
    fireEvent.click(screen.getByTestId('pwa-update-reload'));
    expect(updateSW).toHaveBeenCalledWith(true);
  });
});
