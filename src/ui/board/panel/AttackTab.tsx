import { useState } from 'react';
import type { EventDraftOf } from '../../../core/game/log';
import {
  commanderCount,
  commanderDamageFrom,
  isAlive,
  type GameState,
  type SeatState,
} from '../../../core/game/state';
import { useT } from '../../../i18n';
import { commanderName } from '../commanderText';
import { seatName } from '../seatText';
import { Stepper } from '../Stepper';
import { damageKey, pendingDamageTo, type PanelPending } from './pending';
import { TableActionForm } from './TableActionForm';

type Props = {
  game: GameState;
  seat: SeatState;
  pending: PanelPending;
  onChange: (key: string, delta: number) => void;
  onAction: (draft: EventDraftOf<'table/action'>) => void;
};

const choice =
  'inline-flex min-h-tap items-center justify-center rounded-xl border-2 border-line bg-raised px-3 font-semibold aria-checked:border-accent aria-checked:bg-accent aria-checked:text-accent-ink';

/**
 * Attacker side: deal commander damage with one of this seat's commanders to several opponents
 * at once (one event per target), plus the table actions.
 */
export function AttackTab({ game, seat, pending, onChange, onAction }: Props) {
  const t = useT();
  const [idx, setIdx] = useState(0);
  const count = commanderCount(seat);
  const opponents = game.seats.filter((s) => s.id !== seat.id && isAlive(s));
  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-col gap-2">
        <p className="text-sm text-ink-muted">{t('panel.attackHelp')}</p>
        {count > 1 && (
          <div role="radiogroup" aria-label={t('panel.attackWith')} className="flex gap-2">
            {Array.from({ length: count }, (_, i) => (
              <button
                key={i}
                type="button"
                role="radio"
                aria-checked={idx === i}
                className={choice}
                onClick={() => setIdx(i)}
                data-testid={`panel-attack-with-${i}`}
              >
                {commanderName(seat, i, t)}
              </button>
            ))}
          </div>
        )}
        {opponents.length === 0 && <p className="text-ink-muted">{t('panel.noOpponents')}</p>}
        {opponents.map((target: SeatState) => {
          const key = damageKey(target.id, seat.id, idx);
          return (
            <Stepper
              key={target.id}
              label={seatName(target, t)}
              labelText={seatName(target, t)}
              value={commanderDamageFrom(target, seat.id, idx)}
              pending={pending[key] ?? 0}
              hint={t('board.seat', {
                name: seatName(target, t),
                life: target.life - pendingDamageTo(pending, target.id),
              })}
              onChange={(delta) => onChange(key, delta)}
              testId={`panel-attack-${target.id}`}
            />
          );
        })}
      </section>
      <TableActionForm game={game} seat={seat} onApply={onAction} />
    </div>
  );
}
