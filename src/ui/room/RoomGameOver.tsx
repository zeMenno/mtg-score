import { useState } from 'react';
import { useT } from '../../i18n';
import { useRoom, useRoomGame } from '../../store/rooms';
import { HistoryPanel } from '../board/HistoryPanel';
import { nameOf } from '../board/seatText';
import { buttonClass } from '../components/styles';

/** After the game: "Anna wins on turn 9" on every device; the host can start another game. */
export function RoomGameOver() {
  const t = useT();
  const game = useRoom((s) => s.game);
  const isHost = useRoom((s) => s.isHost);
  const undo = useRoomGame((s) => s.undo);
  const [history, setHistory] = useState(false);
  const result = game.result;
  if (game.phase !== 'ended' || result === null) return null;
  const text =
    result.winner === null
      ? t('room.gameOver')
      : t('room.wins', { name: nameOf(game.seats, result.winner, t), turn: game.turn });
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="room-game-over-text"
        className="flex w-full max-w-sm flex-col items-center gap-3 rounded-seat border-2 border-accent bg-surface p-6 text-center"
        data-testid="room-game-over"
      >
        <p
          id="room-game-over-text"
          className="text-title font-bold"
          data-testid="room-game-over-text"
        >
          {text}
        </p>
        <button
          type="button"
          className={buttonClass.secondary}
          onClick={() => setHistory(true)}
          data-testid="room-game-over-history"
        >
          {t('board.history')}
        </button>
        {isHost && (
          <>
            <button
              type="button"
              className={buttonClass.secondary}
              onClick={undo}
              data-testid="room-game-over-reopen"
            >
              {t('over.reopen')}
            </button>
            <button
              type="button"
              className={buttonClass.primary}
              onClick={() => useRoom.getState().backToLobby()}
              data-testid="room-back-to-lobby"
            >
              {t('room.newGame')}
            </button>
          </>
        )}
      </section>
      {history && <HistoryPanel onClose={() => setHistory(false)} />}
    </div>
  );
}
