import { parseCmdrKey, getSeat, type GameState, type SeatState } from '../../core/game/state';
import type { SeatId } from '../../core/game/types';
import { useT } from '../../i18n';
import { displayedLife, pendingDelta } from '../../store/game';
import { useRoom, useRoomGame } from '../../store/rooms';
import { formatDelta } from '../board/seatText';
import { SeatChips } from '../board/SeatChips';
import { commanderOf } from '../board/commanderText';
import { seatName } from '../board/seatText';
import { Dialog } from '../components/Dialog';
import { buttonClass } from '../components/styles';

/**
 * An opponent's details: life, commander damage taken from each commander, poison, counters, tax
 * and tokens. The host (or anyone at a trusted table) can fix their numbers from here.
 */
export function OpponentSheet({
  game,
  seat: id,
  onClose,
  onFix,
}: {
  game: GameState;
  seat: SeatId;
  onClose: () => void;
  onFix: () => void;
}) {
  const t = useT();
  const isHost = useRoom((s) => s.isHost);
  const trusted = useRoom((s) => s.meta?.mode === 'trusted');
  const seat = getSeat(game, id) as SeatState;
  const life = useRoomGame((s) => displayedLife(s, id));
  const pending = useRoomGame((s) => pendingDelta(s, id));
  const adjust = useRoomGame((s) => s.adjustLife);
  const canFix = (isHost || trusted) && seat.out === null && game.phase === 'playing';
  const name = seatName(seat, t);
  const damage = Object.entries(seat.commanderDamage)
    .map(([key, value]) => ({ ...parseCmdrKey(key), value }))
    .sort((a, b) => a.fromSeat - b.fromSeat || a.commanderIdx - b.commanderIdx);
  return (
    <Dialog
      title={seatName(seat, t)}
      onClose={onClose}
      closeLabel={t('panel.close')}
      testId="opponent-sheet"
    >
      <div className="flex flex-col gap-4" data-seat={id}>
        <div className="flex items-center justify-center gap-4">
          {canFix && (
            <button
              type="button"
              className="min-h-tap min-w-16 rounded-2xl bg-raised text-3xl font-bold"
              onClick={() => adjust(id, -1)}
              aria-label={t('board.lose', { name })}
              data-testid="opponent-sheet-minus"
            >
              −
            </button>
          )}
          <p
            className="text-center text-6xl font-extrabold tabular-nums"
            data-testid="opponent-sheet-life"
          >
            {life}
          </p>
          {canFix && (
            <button
              type="button"
              className="min-h-tap min-w-16 rounded-2xl bg-raised text-3xl font-bold"
              onClick={() => adjust(id, 1)}
              aria-label={t('board.gain', { name })}
              data-testid="opponent-sheet-plus"
            >
              +
            </button>
          )}
        </div>
        {pending !== null && (
          <p className="text-center text-ink-muted" data-testid="opponent-sheet-pending">
            {formatDelta(pending)}
          </p>
        )}
        <section aria-labelledby="opponent-damage" className="flex flex-col gap-1">
          <h3 id="opponent-damage" className="font-semibold">
            {t('phone.damageTaken')}
          </h3>
          {damage.length === 0 && <p className="text-ink-muted">{t('phone.noDamage')}</p>}
          <ul className="flex flex-col gap-1">
            {damage.map((d) => (
              <li
                key={`${d.fromSeat}:${d.commanderIdx}`}
                className="flex justify-between rounded-lg bg-raised px-3 py-1"
                data-testid={`opponent-sheet-dmg-${d.fromSeat}-${d.commanderIdx}`}
              >
                <span>{commanderOf(game.seats, d.fromSeat, d.commanderIdx, t)}</span>
                <span className="font-bold tabular-nums">{d.value}</span>
              </li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="opponent-counters" className="flex flex-col gap-1">
          <h3 id="opponent-counters" className="font-semibold">
            {t('phone.countersAndTokens')}
          </h3>
          <SeatChips seat={seat} game={game} />
        </section>
        {(isHost || trusted) && (
          <button
            type="button"
            className={buttonClass.secondary}
            onClick={onFix}
            data-testid="opponent-sheet-fix"
          >
            {t(isHost && !trusted ? 'phone.fixAsHost' : 'phone.fix')}
          </button>
        )}
      </div>
    </Dialog>
  );
}
