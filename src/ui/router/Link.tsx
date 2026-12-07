import type { AnchorHTMLAttributes, MouseEvent } from 'react';
import { BASE_URL, navigate } from './history';
import { toHref } from './routes';

export type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & {
  /** In-app path without the base, e.g. "/settings". */
  to: string;
  replace?: boolean;
};

function isPlainLeftClick(event: MouseEvent<HTMLAnchorElement>): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

/** An anchor that navigates client-side (and still works as a normal link when opened in a new tab). */
export function Link({ to, replace = false, onClick, target, ...rest }: LinkProps) {
  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (event.defaultPrevented || !isPlainLeftClick(event) || (target && target !== '_self')) {
      return;
    }
    event.preventDefault();
    navigate(to, { replace });
  };
  return <a href={toHref(to, BASE_URL)} target={target} onClick={handleClick} {...rest} />;
}
