import { passTurnDraft } from '../../core/game/drafts';
import { TABLE_ACTOR } from '../../core/game/types';
import type { RoomMeta } from '../../core/room/types';
import { useT } from '../../i18n';
import { useRoom } from '../../store/rooms';
import { nameOf } from '../board/seatText';
import { Dialog } from '../components/Dialog';
import { Icon } from '../components/Icon';
import { buttonClass } from '../components/styles';
import { Link } from '../router';
import { Devices, LockToggle } from './Lobby';
import { RoomShare } from './RoomShare';

/**
 * The room menu during a game: the room number and QR (so others can join), history, and for the
 * host: lock, pass the turn for anyone, remove a device, end the game.
 */
export function RoomMenu({ onClose, onHistory }: { onClose: () => void; onHistory: () => void }) {
  const t = useT();
  const isHost = useRoom((s) => s.isHost);
  const meta = useRoom((s) => s.meta) as RoomMeta;
  const game = useRoom((s) => s.game);
  const seat = useRoom((s) => s.seat);
  const playing = game.phase === 'playing';
  const active = game.activeSeat;
  return (
    <Dialog
      title={t('room.menu')}
      onClose={onClose}
      closeLabel={t('panel.close')}
      testId="room-menu"
      wide
    >
      <div className="flex flex-col gap-4">
        <RoomShare />
        <button
          type="button"
          className={buttonClass.secondary}
          onClick={onHistory}
          data-testid="room-menu-history"
        >
          <Icon name="history" />
          {t('board.history')}
        </button>
        {isHost && (
          <>
            <LockToggle locked={meta.locked} />
            <div role="radiogroup" aria-label={t('lobby.permissions')} className="flex gap-2">
              {(['ownSeat', 'trusted'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={meta.mode === mode}
                  className="inline-flex min-h-tap flex-1 items-center justify-center rounded-xl border-2 border-line bg-raised px-3 font-semibold aria-checked:border-accent aria-checked:bg-accent aria-checked:text-accent-ink"
                  onClick={() => useRoom.getState().setMode(mode)}
                  data-testid={`room-mode-${mode}`}
                >
                  {t(mode === 'ownSeat' ? 'lobby.modeOwnSeat' : 'lobby.modeTrusted')}
                </button>
              ))}
            </div>
            {playing && active !== null && active !== seat && (
              <button
                type="button"
                className={buttonClass.secondary}
                onClick={() => {
                  const draft = passTurnDraft(game, TABLE_ACTOR);
                  if (draft !== null) useRoom.getState().submit([draft]);
                  onClose();
                }}
                data-testid="host-pass-turn"
              >
                <Icon name="next" />
                {t('room.passFor', { name: nameOf(game.seats, active, t) })}
              </button>
            )}
            <Devices meta={meta} />
            {playing && (
              <button
                type="button"
                className={buttonClass.ghost}
                onClick={() => {
                  useRoom
                    .getState()
                    .submit([
                      { type: 'game/ended', actor: TABLE_ACTOR, payload: { reason: 'manual' } },
                    ]);
                  onClose();
                }}
                data-testid="host-end-game"
              >
                {t('menu.endGame')}
              </button>
            )}
          </>
        )}
        <Link to="/" className={buttonClass.ghost} data-testid="room-leave">
          <Icon name="back" />
          {t('room.leave')}
        </Link>
      </div>
    </Dialog>
  );
}
