import { useState } from 'react';
import { passTurnDraft } from '../../core/game/drafts';
import type { GameState } from '../../core/game/state';
import { TABLE_ACTOR, type SeatId } from '../../core/game/types';
import { useT } from '../../i18n';
import { useRoom } from '../../store/rooms';
import { cryptoRandom } from '../../store/ids';
import { Icon } from '../components/Icon';
import { buttonClass } from '../components/styles';

/** The rest of the Actions sheet: extra turn and a quick d20 (full dice tools come in P5). */
export function MoreActions({
  game,
  seat,
  onDone,
}: {
  game: GameState;
  seat: SeatId;
  onDone: () => void;
}) {
  const t = useT();
  const [roll, setRoll] = useState<number | null>(null);
  const myTurn = game.activeSeat === seat && game.phase === 'playing';
  return (
    <div className="flex flex-col gap-4" data-testid="more-actions">
      <section className="flex flex-col gap-2">
        <p className="text-sm text-ink-muted">{t('phone.extraTurnHint')}</p>
        <button
          type="button"
          className={buttonClass.secondary}
          disabled={!myTurn}
          onClick={() => {
            const draft = passTurnDraft(game, TABLE_ACTOR, true);
            if (draft !== null && useRoom.getState().submit([draft]) !== null) onDone();
          }}
          data-testid="action-extra-turn"
        >
          {t('phone.extraTurn')}
        </button>
      </section>
      <section className="flex items-center gap-3">
        <button
          type="button"
          className={buttonClass.secondary}
          onClick={() => setRoll(Math.floor(cryptoRandom() * 20) + 1)}
          data-testid="action-roll"
        >
          <Icon name="dice" />
          {t('phone.rollDie')}
        </button>
        <output
          className="text-3xl font-extrabold tabular-nums"
          data-testid="action-roll-result"
          aria-live="polite"
        >
          {roll ?? ''}
        </output>
      </section>
    </div>
  );
}
