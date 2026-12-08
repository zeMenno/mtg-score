import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import type { Scheduled } from '../../core/anim/schedule';
import { getSeat, type GameState, type SeatState } from '../../core/game/state';
import type { EliminationCause, SeatId } from '../../core/game/types';
import { useT } from '../../i18n';
import { commanderName } from '../board/commanderText';
import { seatColor } from '../board/seatText';
import { Icon } from '../components/Icon';
import { seatColorVar } from '../theme/seats';
import { concernsSeat, useRunning } from './context';
import { particles, type ParticleKind } from './particles';
import { isCalmNow, useCalm } from './useCalm';
import { useSeatDanger } from './useSeatDanger';

/** Where the seat effects are drawn: a shared-board tile, a phone's own card, a small tile. */
export type FxVariant = 'tile' | 'own' | 'mini';

const EMBER = '#ff8a3d';
const POISON = '#7ee05b';

function colorOf(game: GameState, seat: SeatId | null): string {
  if (seat === null) return 'var(--color-danger)';
  const s = getSeat(game, seat);
  return seatColorVar(seatColor(s?.color ?? null, seat).index);
}

function rectOf(ref: RefObject<HTMLElement | null>): DOMRect | null {
  const rect = ref.current?.getBoundingClientRect();
  return rect === undefined || rect.width === 0 ? null : rect;
}

/** Occasional embers rising from a seat in critical danger. */
function useEmbers(ref: RefObject<HTMLElement | null>, on: boolean): void {
  useEffect(() => {
    if (!on) return;
    const timer = setInterval(() => {
      const r = rectOf(ref);
      if (r === null || document.hidden) return;
      particles.burst(
        'ember',
        { x: r.left, y: r.top + r.height * 0.7, width: r.width, height: r.height * 0.3 },
        2,
        EMBER,
      );
    }, 900);
    return () => clearInterval(timer);
  }, [ref, on]);
}

/**
 * Layers under the seat's content: the art desaturating in critical danger and the red
 * vignette with the heartbeat (CSS, speed from --heartbeat). The parent must be `isolate`.
 */
export function SeatFxBack({
  seat,
  game,
  testId,
}: {
  seat: SeatState;
  game: GameState;
  testId: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const calm = useCalm();
  const { level, heartbeat } = useSeatDanger(seat, game);
  useEmbers(ref, !calm && (level === 'critical' || level === 'lethal'));
  const style = { '--heartbeat': heartbeat === null ? undefined : `${String(heartbeat)}ms` };
  return (
    <>
      <div aria-hidden="true" className="fx-layer fx-art -z-10" data-level={level} />
      <div
        ref={ref}
        aria-hidden="true"
        className="fx-layer fx-vignette -z-10"
        data-level={level}
        data-heartbeat={heartbeat ?? undefined}
        data-testid={`${testId}-danger`}
        style={style as CSSProperties}
      />
    </>
  );
}

const DEFEAT_PARTICLES: Record<EliminationCause, [ParticleKind, number] | null> = {
  life: ['shard', 40],
  commander: ['shard', 30],
  poison: ['mote', 60],
  concede: null,
  other: null,
};

function Crack() {
  return (
    <svg className="fx-crack" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <polyline
        points="52,0 44,30 55,52 43,75 50,100"
        fill="none"
        stroke="white"
        strokeWidth="1.2"
        vectorEffect="non-scaling-stroke"
      />
      <polyline points="55,52 70,45 82,50" fill="none" stroke="white" strokeWidth="0.8" />
      <polyline points="44,30 30,26 22,32" fill="none" stroke="white" strokeWidth="0.8" />
    </svg>
  );
}

/** The defeat for its cause (or, reversed, the revive), over the seat. */
function DefeatFx({
  a,
  cause,
  reverse,
  seatVar,
  killer,
  testId,
}: {
  a: Scheduled;
  cause: EliminationCause;
  reverse: boolean;
  seatVar: string;
  killer: string;
  testId: string;
}) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const spec = DEFEAT_PARTICLES[cause];
    if (reverse || spec === null || isCalmNow()) return;
    const r = rectOf(ref);
    if (r === null) return;
    const [kind, count] = spec;
    const color = cause === 'poison' ? POISON : cause === 'commander' ? killer : seatVar;
    particles.burst(kind, { x: r.left, y: r.top, width: r.width, height: r.height }, count, color);
    // Only when the moment starts.
  }, [a.id, cause, reverse, killer, seatVar]);
  const split = cause === 'life' || cause === 'commander';
  return (
    <div
      ref={ref}
      aria-hidden="true"
      className="fx-layer fx-defeat"
      data-cause={cause}
      data-reverse={reverse}
      data-testid={`${testId}-${reverse ? 'revive-fx' : 'defeat'}`}
      style={
        {
          '--fx-seat': `color-mix(in oklab, ${seatVar} 30%, var(--color-surface))`,
          '--fx-color': killer,
        } as CSSProperties
      }
    >
      {split && <div className="fx-half" data-side="l" />}
      {split && <div className="fx-half" data-side="r" />}
      {cause === 'life' && <Crack />}
      {cause === 'commander' && <div className="fx-slash" />}
      {cause === 'poison' && <div className="fx-wash" />}
      {(cause === 'concede' || cause === 'other') && (
        <div className="fx-grey">
          <span className="rounded-full bg-raised px-3 py-1 text-sm font-semibold">
            {t('fx.leftTable')}
          </span>
        </div>
      )}
    </div>
  );
}

function DangerLabel({ seat, game, testId }: { seat: SeatState; game: GameState; testId: string }) {
  const t = useT();
  const { level } = useSeatDanger(seat, game);
  if (level === 'normal') return null;
  return (
    <span
      className={`pointer-events-none absolute top-1 left-1 z-[16] inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.7rem] font-bold ${level === 'warning' ? 'bg-warning text-canvas' : 'bg-danger text-canvas'}`}
      data-testid={`${testId}-danger-label`}
      data-level={level}
    >
      <Icon name={level === 'warning' ? 'bolt' : 'skull'} className="size-3.5" />
      {t(`fx.level.${level}`)}
    </span>
  );
}

/** Layers over the seat's content: hits, slashes, defeat/revive, the killer's flash. */
export function SeatFxFront({
  seat,
  game,
  testId,
  variant = 'tile',
}: {
  seat: SeatState;
  game: GameState;
  testId: string;
  variant?: FxVariant;
}) {
  const t = useT();
  const calm = useCalm();
  const id = seat.id;
  const running = useRunning((a) => concernsSeat(a, id));
  const seatVar = colorOf(game, id);
  return (
    <>
      {running.map((a) => {
        switch (a.kind) {
          case 'life':
            return (
              <div
                key={a.id}
                aria-hidden="true"
                className="fx-layer fx-hit z-[15]"
                data-kind={a.delta < 0 ? 'damage' : 'heal'}
                data-testid={`${testId}-hit`}
              />
            );
          case 'commander': {
            const from = getSeat(game, a.from);
            return (
              <div
                key={a.id}
                aria-hidden="true"
                className="fx-layer z-[15] overflow-hidden"
                data-testid={`${testId}-slash`}
                data-from={a.from}
                style={{ '--fx-color': colorOf(game, a.from) } as CSSProperties}
              >
                <div className="fx-slash" />
                {variant === 'own' && from !== undefined && (
                  <div className="fx-slash-text">
                    {t('fx.hitBy', { commander: commanderName(from, a.commanderIdx, t) })}
                  </div>
                )}
              </div>
            );
          }
          case 'defeat':
            if (a.seat !== id)
              return (
                <div
                  key={a.id}
                  aria-hidden="true"
                  className="fx-layer fx-killer z-[15]"
                  data-testid={`${testId}-killer`}
                  style={{ '--fx-color': seatVar } as CSSProperties}
                />
              );
            return (
              <DefeatFx
                key={a.id}
                a={a}
                cause={a.cause}
                reverse={false}
                seatVar={seatVar}
                killer={colorOf(game, a.by)}
                testId={testId}
              />
            );
          case 'revive':
            return (
              <DefeatFx
                key={a.id}
                a={a}
                cause={a.cause}
                reverse
                seatVar={seatVar}
                killer={colorOf(game, null)}
                testId={testId}
              />
            );
          default:
            return null;
        }
      })}
      {calm && <DangerLabel seat={seat} game={game} testId={testId} />}
    </>
  );
}

/** A life total that flips when it changes (down for damage, up for healing). */
export function LifeValue({ value }: { value: number }) {
  const [shown, setShown] = useState({ value, flips: 0, dir: 'down' as 'down' | 'up' });
  if (shown.value !== value)
    setShown({ value, flips: shown.flips + 1, dir: value < shown.value ? 'down' : 'up' });
  return (
    <span
      key={shown.flips}
      className={shown.flips === 0 ? undefined : 'fx-flip'}
      data-dir={shown.dir}
    >
      {value}
    </span>
  );
}
