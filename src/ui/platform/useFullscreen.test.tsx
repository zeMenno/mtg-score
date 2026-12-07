import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FullscreenToggle } from '../components/FullscreenToggle';

/** jsdom has no Fullscreen API: install a working fake on document. */
function installFullscreen() {
  let element: Element | null = null;
  const request = vi.fn(() => {
    element = document.documentElement;
    document.dispatchEvent(new Event('fullscreenchange'));
    return Promise.resolve();
  });
  const exit = vi.fn(() => {
    element = null;
    document.dispatchEvent(new Event('fullscreenchange'));
    return Promise.resolve();
  });
  Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: true });
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => element });
  Object.defineProperty(document, 'exitFullscreen', { configurable: true, value: exit });
  Object.defineProperty(document.documentElement, 'requestFullscreen', {
    configurable: true,
    value: request,
  });
  return { request, exit };
}

afterEach(() => {
  for (const key of ['fullscreenEnabled', 'fullscreenElement', 'exitFullscreen']) {
    Reflect.deleteProperty(document, key);
  }
  Reflect.deleteProperty(document.documentElement, 'requestFullscreen');
});

describe('FullscreenToggle / useFullscreen', () => {
  it('is hidden when the Fullscreen API is missing', () => {
    render(<FullscreenToggle />);
    expect(screen.queryByTestId('fullscreen-toggle')).not.toBeInTheDocument();
  });

  it('enters and leaves fullscreen and updates its label', async () => {
    const { request, exit } = installFullscreen();
    render(<FullscreenToggle />);
    const button = screen.getByTestId('fullscreen-toggle');
    expect(button).toHaveAccessibleName('Enter fullscreen');
    expect(button).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(button);
    expect(request).toHaveBeenCalledTimes(1);
    expect(button).toHaveAccessibleName('Exit fullscreen');
    expect(button).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(button);
    expect(exit).toHaveBeenCalledTimes(1);
    expect(button).toHaveAccessibleName('Enter fullscreen');
  });

  it('follows fullscreen changes made outside the app (Esc key)', () => {
    installFullscreen();
    render(<FullscreenToggle />);
    act(() => {
      void document.documentElement.requestFullscreen();
    });
    expect(screen.getByTestId('fullscreen-toggle')).toHaveAttribute('aria-pressed', 'true');
  });
});
