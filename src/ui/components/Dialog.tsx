import { useEffect, useId, useRef, type ReactNode } from 'react';
import { useT } from '../../i18n';
import { Icon } from './Icon';
import { quarterTurn, turnedLayerStyle } from './turn';
import { buttonClass } from './styles';

type DialogProps = {
  title: string;
  onClose: () => void;
  /** Accessible name of the close button. */
  closeLabel?: string;
  testId?: string;
  closeTestId?: string;
  children: ReactNode;
  /** Fixed area under the scrolling content (actions that must stay in view). */
  footer?: ReactNode;
  /** Wider panel (history, roster). */
  wide?: boolean;
  /**
   * Turn the dialog to face a player around the table (degrees clockwise, snapped to the nearest
   * quarter turn): a seat's panel opens the right way up for that seat.
   */
  rotation?: number;
};

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * A modal dialog: backdrop, Escape and the close button dismiss it; focus moves in on open, is
 * kept inside with Tab and returns to the opener on close.
 */

export function Dialog({
  title,
  onClose,
  closeLabel,
  testId,
  closeTestId,
  children,
  footer,
  wide = false,
  rotation = 0,
}: DialogProps) {
  const t = useT();
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);

  useEffect(() => {
    close.current = onClose;
  });

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const first = panel.current?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? panel.current)?.focus();
    return () => opener?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close.current();
        return;
      }
      if (e.key !== 'Tab' || panel.current === null) return;
      const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const firstItem = items[0];
      const lastItem = items.at(-1);
      if (firstItem === undefined || lastItem === undefined) return;
      if (e.shiftKey && document.activeElement === firstItem) {
        e.preventDefault();
        lastItem.focus();
      } else if (!e.shiftKey && document.activeElement === lastItem) {
        e.preventDefault();
        firstItem.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div
      className="fixed z-50 flex items-end justify-center bg-black/70 p-3 sm:items-center"
      style={turnedLayerStyle(rotation)}
      data-rotation={quarterTurn(rotation)}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`flex max-h-[min(90%,90dvh)] w-full ${wide ? 'max-w-xl' : 'max-w-md'} flex-col rounded-seat border border-line bg-surface shadow-2xl outline-none`}
        data-testid={testId}
      >
        <div className="flex items-center gap-2 border-b border-line py-1 pr-1 pl-5">
          <h2 id={titleId} className="flex-1 text-seat font-semibold">
            {title}
          </h2>
          <button
            type="button"
            className={buttonClass.icon}
            onClick={onClose}
            aria-label={closeLabel ?? t('pwa.close')}
            data-testid={closeTestId}
          >
            <Icon name="close" />
          </button>
        </div>
        <div className="overflow-y-auto p-5">{children}</div>
        {footer !== undefined && <div className="border-t border-line px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}
