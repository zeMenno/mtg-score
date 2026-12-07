import {
  commanderCount,
  commanderDamageFrom,
  type GameState,
  type SeatState,
} from '../../../core/game/state';
import { LETHAL_COMMANDER_DAMAGE } from '../../../core/rules/knockout';
import { useT } from '../../../i18n';
import { commanderName } from '../commanderText';
import { seatName } from '../seatText';
import { Stepper } from '../Stepper';
import { damageKey, pendingDamageTo, type PanelPending } from './pending';

type Props = {
  game: GameState;
  seat: SeatState;
  pending: PanelPending;
  onChange: (key: string, delta: number) => void;
};

/**
 * Defender side: the commander damage this seat took from every commander at the table, one row
 * per commander (partners are separate rows), with the life it leads to.
 */
export function DamageTab({ game, seat, pending, onChange }: Props) {
  const t = useT();
  const others = game.seats.filter((s) => s.id !== seat.id);
  const lifeAfter = seat.life - pendingDamageTo(pending, seat.id);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-ink-muted">{t('panel.damageHelp', { name: seatName(seat, t) })}</p>
      <p className="font-semibold" data-testid="panel-life-preview">
        {t('board.seat', { name: seatName(seat, t), life: lifeAfter })}
      </p>
      {others.length === 0 && <p className="text-ink-muted">{t('panel.noOpponents')}</p>}
      {others.map((source) => (
        <section key={source.id} className="flex flex-col gap-1">
          <h3 className="text-sm font-semibold text-ink-muted">{seatName(source, t)}</h3>
          {Array.from({ length: commanderCount(source) }, (_, idx) => {
            const key = damageKey(seat.id, source.id, idx);
            const value = commanderDamageFrom(seat, source.id, idx);
            const label = commanderName(source, idx, t);
            const lethal = value + (pending[key] ?? 0) >= LETHAL_COMMANDER_DAMAGE;
            return (
              <Stepper
                key={idx}
                label={<span className={lethal ? 'text-danger' : ''}>{label}</span>}
                labelText={`${seatName(source, t)} ${label}`}
                value={value}
                pending={pending[key] ?? 0}
                onChange={(delta) => onChange(key, delta)}
                testId={`panel-dmg-${source.id}-${idx}`}
              />
            );
          })}
        </section>
      ))}
    </div>
  );
}
