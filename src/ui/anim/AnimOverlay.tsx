import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import type { Scheduled } from '../../core/anim/schedule';
import { getSeat, type GameState } from '../../core/game/state';
import type { SeatId } from '../../core/game/types';
import { useT } from '../../i18n';
import { useBoard } from '../board/gameStore';
import { seatColor, seatName } from '../board/seatText';
import { Icon } from '../components/Icon';
import { seatColorVar } from '../theme/seats';
import { useAnimContext, useRunning } from './context';
import { particles } from './particles';
import { isCalmNow } from './useCalm';

/** Every view marks each seat's element with `data-anim-seat="<id>"` for flights between them. */
function seatRect(seat: SeatId | null): DOMRect | null {
  if (seat === null) return null;
  const el = document.querySelector(`[data-anim-seat="${String(seat)}"]`);
  const rect = el?.getBoundingClientRect();
  return rect === undefined || rect.width === 0 ? null : rect;
}

function center(rect: DOMRect): { x: number; y: number } {
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

function colorOf(game: GameState, seat: SeatId | null): string {
  if (seat === null) return 'var(--color-accent)';
  return seatColorVar(seatColor(getSeat(game, seat)?.color ?? null, seat).index);
}

/** True from `start` on (the victory waits for the defeats). */
function useStarted(start: number): boolean {
  const [started, setStarted] = useState(() => Date.now() >= start);
  useEffect(() => {
    if (started) return;
    const timer = setTimeout(() => setStarted(true), Math.max(0, start - Date.now()));
    return () => clearTimeout(timer);
  }, [start, started]);
  return started;
}

/**
 * Something flying from one seat to another (Monarch, Initiative, the turn marker). From nowhere
 * it grows in at the target; to nowhere it fades out where it was.
 */
function Flight({
  from,
  to,
  testId,
  duration,
  children,
  className,
}: {
  from: SeatId | null;
  to: SeatId | null;
  testId: string;
  duration: number;
  children: ReactNode;
  className: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(true);
  useLayoutEffect(() => {
    const el = ref.current;
    const a = seatRect(from);
    const b = seatRect(to);
    if (el === null || (a === null && b === null)) {
      setVisible(false);
      return;
    }
    const start = center((a ?? b) as DOMRect);
    const end = center((b ?? a) as DOMRect);
    const at = (p: { x: number; y: number }, scale: number) =>
      `translate(${String(p.x)}px, ${String(p.y)}px) translate(-50%, -50%) scale(${String(scale)})`;
    el.style.transform = at(end, 1);
    if (typeof el.animate !== 'function') return;
    const calm = isCalmNow();
    const frames: Keyframe[] = calm
      ? [
          { transform: at(end, 1), opacity: 0 },
          { transform: at(end, 1), opacity: 1, offset: 0.3 },
          { transform: at(end, 1), opacity: 0 },
        ]
      : [
          { transform: at(start, a === null ? 0 : 1), opacity: 1 },
          { transform: at(end, b === null ? 0.4 : 1.25), opacity: 1, offset: 0.8 },
          { transform: at(end, 1), opacity: b === null ? 0 : 0.9 },
        ];
    const anim = el.animate(frames, {
      duration,
      easing: 'cubic-bezier(0.3, 0, 0.2, 1)',
      fill: 'forwards',
    });
    return () => anim.cancel();
  }, [from, to, duration]);
  if (!visible) return null;
  return (
    <div
      ref={ref}
      aria-hidden="true"
      className={`pointer-events-none fixed top-0 left-0 z-[56] ${className}`}
      data-testid={testId}
    >
      {children}
    </div>
  );
}

function Victory({ a, game }: { a: Scheduled & { kind: 'victory' }; game: GameState }) {
  const t = useT();
  const { ownSeat } = useAnimContext();
  const started = useStarted(a.start);
  const winner = a.winner === null ? undefined : getSeat(game, a.winner);
  const text =
    winner === undefined
      ? t('fx.noWinner')
      : t('fx.wins', { name: seatName(winner, t), turn: a.turn });
  const color = colorOf(game, a.winner);
  const celebrate = ownSeat === null || ownSeat === a.winner;
  useEffect(() => {
    if (!started || !celebrate || isCalmNow()) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    particles.burst('spark', { x: w / 2, y: h / 2 }, 120, 'white');
    particles.burst('spark', { x: w / 2, y: h / 2 }, 80, color);
  }, [started, celebrate, color]);
  if (!started) return null;
  if (!celebrate)
    return (
      <div className="pointer-events-none fixed inset-x-0 top-0 z-[57] flex justify-center p-3">
        <p
          role="status"
          className="fx-banner-long rounded-2xl border-2 bg-raised px-5 py-3 text-center text-lg font-extrabold shadow-xl"
          style={{ borderColor: color }}
          data-testid="victory-banner"
        >
          {text}
        </p>
      </div>
    );
  return (
    <div
      className="pointer-events-none fixed inset-0 z-[57] flex items-center justify-center overflow-hidden"
      data-testid="victory"
      data-winner={a.winner ?? ''}
      style={{ '--fx-color': color } as CSSProperties}
    >
      <div aria-hidden="true" className="fx-burst" />
      <p
        role="status"
        className="fx-victory-text relative px-6 text-center text-display font-extrabold drop-shadow-[0_0.2rem_0.6rem_black]"
      >
        <Icon name="crown" className="mx-auto mb-2 size-16" style={{ color }} />
        {text}
      </p>
    </div>
  );
}

function TurnFx({ a }: { a: Scheduled & { kind: 'turn' } }) {
  const t = useT();
  const { ownSeat } = useAnimContext();
  const mine = ownSeat !== null && a.to === ownSeat && !a.back;
  return (
    <>
      {a.from !== null && a.from !== a.to && (
        <Flight from={a.from} to={a.to} testId="turn-marker" duration={800} className="size-5">
          <span className="block size-5 rounded-full bg-accent shadow-[0_0_1rem_0.4rem_var(--color-accent)]" />
        </Flight>
      )}
      {mine && (
        <>
          <div aria-hidden="true" className="fx-edge z-[56]" data-testid="turn-glow" />
          <div className="pointer-events-none fixed inset-x-0 top-0 z-[57] flex justify-center p-3">
            <p
              className="fx-banner rounded-2xl bg-accent px-6 py-2 text-xl font-extrabold text-accent-ink shadow-xl"
              data-testid="turn-banner"
            >
              {t('fx.yourTurn')}
            </p>
          </div>
        </>
      )}
    </>
  );
}

/** Table-wide moments: the victory, token flights, the turn passing. */
export function AnimOverlay() {
  const game = useBoard((s) => s.game);
  const running = useRunning(
    (a) => a.kind === 'victory' || a.kind === 'token' || a.kind === 'turn',
  );
  return (
    <>
      {running.map((a) => {
        switch (a.kind) {
          case 'victory':
            return <Victory key={a.id} a={a} game={game} />;
          case 'turn':
            return <TurnFx key={a.id} a={a} />;
          case 'token':
            return (
              <Flight
                key={a.id}
                from={a.from}
                to={a.to}
                testId={`token-fly-${a.token}`}
                duration={800}
                className="inline-flex size-12 items-center justify-center rounded-full bg-raised shadow-xl"
              >
                <Icon
                  name={a.token === 'monarch' ? 'crown' : 'flag'}
                  className={a.token === 'monarch' ? 'text-warning' : 'text-accent'}
                />
              </Flight>
            );
          default:
            return null;
        }
      })}
    </>
  );
}
