import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeInstallEvent } from '../../../test/helpers/install';
import { useInstallStore } from '../platform/install';
import { InstallPrompt } from './InstallPrompt';

const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

function mockMatchMedia(matches: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches }) as MediaQueryList),
  );
}

describe('InstallPrompt', () => {
  beforeEach(() => {
    useInstallStore.setState({ deferred: null, installed: false });
    mockMatchMedia(false);
  });

  it('renders nothing by default (desktop, no install offer)', () => {
    const { container } = render(<InstallPrompt />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the install button once the browser offers installation, and prompts on click', async () => {
    render(<InstallPrompt />);
    const { event, prompt } = fakeInstallEvent('accepted');
    act(() => {
      useInstallStore.setState({ deferred: event });
    });
    const button = screen.getByTestId('install-button');
    expect(button).toHaveTextContent('Install app');
    await userEvent.click(button);
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('install-button')).not.toBeInTheDocument();
  });

  it('hides the install button once installed', () => {
    useInstallStore.setState({ deferred: fakeInstallEvent().event, installed: true });
    render(<InstallPrompt />);
    expect(screen.queryByTestId('install-button')).not.toBeInTheDocument();
  });

  describe('on iOS', () => {
    beforeEach(() => {
      vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(IPHONE_UA);
    });

    it('shows the Add to Home Screen hint, dismissible for good', async () => {
      const { unmount } = render(<InstallPrompt />);
      expect(screen.getByTestId('ios-install-hint')).toHaveTextContent('Add to Home Screen');
      await userEvent.click(screen.getByRole('button', { name: 'Dismiss install hint' }));
      expect(screen.queryByTestId('ios-install-hint')).not.toBeInTheDocument();
      expect(localStorage.getItem('mtgscore.iosHintDismissed')).toBe('1');
      unmount();
      render(<InstallPrompt />);
      expect(screen.queryByTestId('ios-install-hint')).not.toBeInTheDocument();
    });

    it('does not show the hint inside the installed app', () => {
      mockMatchMedia(true);
      render(<InstallPrompt />);
      expect(screen.queryByTestId('ios-install-hint')).not.toBeInTheDocument();
    });
  });
});
