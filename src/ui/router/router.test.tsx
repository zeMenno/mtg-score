import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BASE_URL, Link, navigate, useRoute } from './index';

function CurrentRoute() {
  const route = useRoute();
  return <p data-testid="route">{JSON.stringify(route)}</p>;
}

const routeText = () => screen.getByTestId('route').textContent;

function stubScroll() {
  return vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
}

describe('navigate + useRoute', () => {
  let scrollTo: ReturnType<typeof stubScroll>;
  beforeEach(() => {
    scrollTo = stubScroll();
  });

  it('uses the Vite base (root in unit tests)', () => {
    expect(BASE_URL).toBe('/');
  });

  it('pushes history entries and re-renders', () => {
    render(<CurrentRoute />);
    expect(routeText()).toBe('{"name":"home"}');
    const length = window.history.length;
    act(() => {
      navigate('/settings');
    });
    expect(window.location.pathname).toBe('/settings');
    expect(routeText()).toBe('{"name":"settings"}');
    expect(window.history.length).toBe(length + 1);
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
  });

  it('replaces the entry when asked', () => {
    render(<CurrentRoute />);
    const length = window.history.length;
    act(() => {
      navigate('/r/123456?display', { replace: true });
    });
    expect(window.history.length).toBe(length);
    expect(routeText()).toBe('{"name":"room","room":"123456","display":true}');
  });

  it('ignores navigation to the current location', () => {
    window.history.replaceState(null, '', '/game');
    render(<CurrentRoute />);
    const length = window.history.length;
    act(() => {
      navigate('/game');
    });
    expect(window.history.length).toBe(length);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('follows back/forward (popstate)', () => {
    render(<CurrentRoute />);
    act(() => {
      window.history.pushState(null, '', '/game');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(routeText()).toBe('{"name":"game"}');
  });

  it('stops listening after unmount', () => {
    const remove = vi.spyOn(window, 'removeEventListener');
    const { unmount } = render(<CurrentRoute />);
    unmount();
    expect(remove).toHaveBeenCalledWith('popstate', expect.any(Function));
    expect(remove).toHaveBeenCalledWith('mtgscore:navigate', expect.any(Function));
  });
});

describe('Link', () => {
  beforeEach(() => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  });

  it('renders a real href under the base and navigates client-side', async () => {
    render(
      <>
        <Link to="/settings">Go</Link>
        <CurrentRoute />
      </>,
    );
    const link = screen.getByRole('link', { name: 'Go' });
    expect(link).toHaveAttribute('href', '/settings');
    await userEvent.click(link);
    expect(routeText()).toBe('{"name":"settings"}');
  });

  it('supports replace navigation', async () => {
    render(
      <Link to="/game" replace>
        Game
      </Link>,
    );
    const replace = vi.spyOn(window.history, 'replaceState');
    await userEvent.click(screen.getByRole('link', { name: 'Game' }));
    expect(replace).toHaveBeenCalledWith(null, '', '/game');
  });

  it('lets modified clicks and other targets through to the browser', () => {
    const onClick = vi.fn();
    render(
      <>
        <Link to="/game" onClick={onClick}>
          Game
        </Link>
        <Link to="/game" target="_blank">
          New tab
        </Link>
      </>,
    );
    const push = vi.spyOn(window.history, 'pushState');
    // Stop jsdom from attempting a real navigation once our handler has let the event through.
    const blockNavigation = (e: Event) => {
      e.preventDefault();
    };
    document.addEventListener('click', blockNavigation);
    const ctrlClick = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
    screen.getByRole('link', { name: 'Game' }).dispatchEvent(ctrlClick);
    const middle = new MouseEvent('click', { bubbles: true, cancelable: true, button: 1 });
    screen.getByRole('link', { name: 'Game' }).dispatchEvent(middle);
    const tab = new MouseEvent('click', { bubbles: true, cancelable: true });
    screen.getByRole('link', { name: 'New tab' }).dispatchEvent(tab);
    document.removeEventListener('click', blockNavigation);
    expect(push).not.toHaveBeenCalled();
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it('respects onClick calling preventDefault', async () => {
    render(
      <Link to="/game" onClick={(e) => e.preventDefault()}>
        Game
      </Link>,
    );
    const push = vi.spyOn(window.history, 'pushState');
    await userEvent.click(screen.getByRole('link', { name: 'Game' }));
    expect(push).not.toHaveBeenCalled();
  });

  it('navigates for an explicit _self target', async () => {
    render(
      <>
        <Link to="/game" target="_self">
          Self
        </Link>
        <CurrentRoute />
      </>,
    );
    await userEvent.click(screen.getByRole('link', { name: 'Self' }));
    expect(routeText()).toBe('{"name":"game"}');
  });
});
