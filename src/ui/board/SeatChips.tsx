import { parseCounterKey } from '../../core/game/counters';
import { parseCmdrKey, type GameState, type SeatState } from '../../core/game/state';
import type { CounterKey } from '../../core/game/types';
import { useT } from '../../i18n';
import { Icon } from '../components/Icon';
import { commanderName, commanderOf, counterLabel } from './commanderText';
import { counterTestId } from './seatText';

const chip =
  'inline-flex max-w-[70cqw] items-center gap-[0.25em] overflow-hidden rounded-full bg-black/35 px-[0.5em] py-[0.1em] font-semibold whitespace-nowrap tabular-nums';

/**
 * The small status chips under a seat's life: tokens it holds, commander damage taken per source
 * commander, commander tax and every counter that is not 0.
 */
export function SeatChips({
  seat,
  game,
  danger = [],
}: {
  seat: SeatState;
  game: GameState;
  /** What puts the seat in danger ('poison', commander keys): those chips glow. */
  danger?: readonly string[];
}) {
  const t = useT();
  const n = seat.id;
  const damage = Object.entries(seat.commanderDamage)
    .map(([key, value]) => ({ ...parseCmdrKey(key), value }))
    .sort((a, b) => a.fromSeat - b.fromSeat || a.commanderIdx - b.commanderIdx);
  const counters = Object.entries(seat.counters)
    .map(([key, value]) => ({ key: key as CounterKey, kind: parseCounterKey(key), value }))
    .filter((c) => c.kind?.kind !== 'custom' || seat.customCounters[c.key] !== undefined);

  return (
    <ul
      className="flex max-h-[24cqh] max-w-full flex-wrap items-center justify-center gap-[1cqw] overflow-hidden text-[clamp(0.65rem,min(6.5cqh,4cqw),1.1rem)]"
      data-testid={`seat-${n}-chips`}
    >
      {game.monarch === n && (
        <li className={`${chip} text-warning`} data-testid={`seat-${n}-chip-monarch`}>
          <Icon name="crown" width="1em" height="1em" />
          {t('tokens.monarch')}
        </li>
      )}
      {game.initiative === n && (
        <li className={`${chip} text-accent`} data-testid={`seat-${n}-chip-initiative`}>
          <Icon name="flag" width="1em" height="1em" />
          {t('tokens.initiative')}
        </li>
      )}
      {seat.citysBlessing && (
        <li className={chip} data-testid={`seat-${n}-chip-blessing`}>
          <Icon name="shield" width="1em" height="1em" />
          {t('tokens.blessing')}
        </li>
      )}
      {seat.speed > 0 && (
        <li className={chip} data-testid={`seat-${n}-chip-speed`}>
          <Icon name="bolt" width="1em" height="1em" />
          {t('board.speedChip', { speed: seat.speed })}
        </li>
      )}
      {damage.map((d) => (
        <li
          key={`${d.fromSeat}:${d.commanderIdx}`}
          className={`${chip} text-danger ${danger.includes(`${d.fromSeat}:${d.commanderIdx}`) ? 'fx-chip-danger' : ''}`}
          data-danger={danger.includes(`${d.fromSeat}:${d.commanderIdx}`) || undefined}
          data-testid={`seat-${n}-chip-cmdr-${d.fromSeat}-${d.commanderIdx}`}
          aria-label={t('board.cmdrChip', {
            damage: d.value,
            source: commanderOf(game.seats, d.fromSeat, d.commanderIdx, t),
          })}
        >
          <Icon name="swords" width="1em" height="1em" />
          <span>
            {commanderName(
              game.seats.find((s) => s.id === d.fromSeat) ?? { commanders: [] },
              d.commanderIdx,
              t,
            )}
          </span>
          <span data-testid={`seat-${n}-chip-cmdr-${d.fromSeat}-${d.commanderIdx}-value`}>
            {d.value}
          </span>
        </li>
      ))}
      {counters.map((c) => {
        const label =
          c.kind?.kind === 'tax'
            ? t('board.taxChip', {
                commander: commanderName(seat, c.kind.commanderIdx, t),
                tax: c.value,
              })
            : t('board.counterChip', {
                counter: counterLabel(c.key, seat.customCounters[c.key] ?? null, t),
                value: c.value,
              });
        return (
          <li
            key={c.key}
            className={`${chip} ${c.key === 'poison' ? 'text-success' : ''} ${c.key === 'poison' && danger.includes('poison') ? 'fx-chip-danger' : ''}`}
            data-danger={(c.key === 'poison' && danger.includes('poison')) || undefined}
            data-testid={`seat-${n}-chip-${counterTestId(c.key)}`}
          >
            {c.key === 'poison' && <Icon name="skull" width="1em" height="1em" />}
            {label}
          </li>
        );
      })}
    </ul>
  );
}
