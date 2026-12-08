import { useState } from 'react';
import type { SeatId } from '../../core/game/types';
import { useT } from '../../i18n';
import { useBoard } from './gameStore';
import { Dialog } from '../components/Dialog';
import { FullscreenToggle } from '../components/FullscreenToggle';
import { Icon } from '../components/Icon';
import { SeatShapeIcon } from '../components/SeatShapeIcon';
import { WakeLockStatus } from '../components/WakeLockStatus';
import { buttonClass } from '../components/styles';
import type { WakeLockState } from '../platform/wakeLock';
import { Link, navigate } from '../router';
import { seatColorVar } from '../theme/seats';
import { nameOf, seatColor, seatName } from './seatText';

const menuItem = `${buttonClass.secondary} w-full justify-start`;

export function GameMenu({
  wakeLock,
  onClose,
  onArrange,
  onEndGame,
}: {
  wakeLock: WakeLockState;
  onClose: () => void;
  onArrange: () => void;
  onEndGame: () => void;
}) {
  const t = useT();
  const playing = useBoard((s) => s.game.phase === 'playing');
  return (
    <Dialog
      title={t('menu.title')}
      onClose={onClose}
      closeLabel={t('menu.close')}
      testId="game-menu-panel"
      closeTestId="menu-close"
    >
      <div className="flex flex-col gap-2">
        <button type="button" className={menuItem} onClick={onArrange} data-testid="menu-arrange">
          <Icon name="move" />
          {t('menu.arrange')}
        </button>
        {playing && (
          <button
            type="button"
            className={menuItem}
            onClick={onEndGame}
            data-testid="menu-end-game"
          >
            <Icon name="close" />
            {t('menu.endGame')}
          </button>
        )}
        <Link to="/settings" className={menuItem} data-testid="nav-settings">
          <Icon name="settings" />
          {t('nav.settings')}
        </Link>
        <Link to="/" className={menuItem} data-testid="nav-home">
          <Icon name="back" />
          {t('nav.home')}
        </Link>
        <div className="mt-2 flex items-center justify-between gap-2">
          <WakeLockStatus state={wakeLock} />
          <FullscreenToggle />
        </div>
      </div>
    </Dialog>
  );
}

export function EndGameDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const seats = useBoard((s) => s.game.seats);
  const endGame = useBoard((s) => s.endGame);
  const [winner, setWinner] = useState<SeatId | null>(null);
  const options: { id: SeatId | null; label: string; testId: string }[] = [
    ...seats.map((s) => ({ id: s.id, label: seatName(s, t), testId: `end-winner-${s.id}` })),
    { id: null, label: t('end.noWinner'), testId: 'end-winner-none' },
  ];
  return (
    <Dialog title={t('end.title')} onClose={onClose} testId="end-dialog" closeTestId="end-close">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-semibold">{t('end.question')}</legend>
        {options.map((o) => {
          const seat = seats.find((s) => s.id === o.id);
          const color = seat ? seatColor(seat.color, seat.id) : null;
          return (
            <label
              key={o.testId}
              className="flex min-h-tap cursor-pointer items-center gap-3 rounded-xl bg-raised px-4 has-[:checked]:outline-2 has-[:checked]:outline-accent"
            >
              <input
                type="radio"
                name="winner"
                className="size-5 accent-[var(--color-accent)]"
                checked={winner === o.id}
                onChange={() => setWinner(o.id)}
                data-testid={o.testId}
              />
              {color && <SeatShapeIcon shape={color.shape} color={seatColorVar(color.index)} />}
              <span>{o.label}</span>
            </label>
          );
        })}
      </fieldset>
      <div className="mt-5 flex justify-end gap-2">
        <button
          type="button"
          className={buttonClass.secondary}
          onClick={onClose}
          data-testid="end-cancel"
        >
          {t('end.cancel')}
        </button>
        <button
          type="button"
          className={buttonClass.primary}
          onClick={() => {
            endGame(winner);
            onClose();
          }}
          data-testid="end-confirm"
        >
          {t('end.confirm')}
        </button>
      </div>
    </Dialog>
  );
}

/** Shown on the board once the game has ended. */
export function GameOverPanel({ onHistory }: { onHistory: () => void }) {
  const t = useT();
  const result = useBoard((s) => s.game.result);
  const seats = useBoard((s) => s.game.seats);
  const undo = useBoard((s) => s.undo);
  const winner = result?.winner ?? null;
  return (
    <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center p-4">
      <section
        role="status"
        className="pointer-events-auto w-full max-w-sm rounded-seat border border-line bg-surface/95 p-5 text-center shadow-2xl"
        data-testid="game-over"
      >
        <h2 className="text-title font-bold">{t('over.title')}</h2>
        <p className="mt-1 text-seat" data-testid="game-over-result">
          {winner === null
            ? t('over.noWinner')
            : t('over.winner', { name: nameOf(seats, winner, t) })}
        </p>
        <div className="mt-4 flex flex-col gap-2">
          <button
            type="button"
            className={buttonClass.primary}
            onClick={() => navigate('/new')}
            data-testid="game-over-new"
          >
            {t('over.newGame')}
          </button>
          <button
            type="button"
            className={buttonClass.secondary}
            onClick={undo}
            data-testid="game-over-reopen"
          >
            {t('over.reopen')}
          </button>
          <button
            type="button"
            className={buttonClass.secondary}
            onClick={onHistory}
            data-testid="game-over-history"
          >
            {t('board.history')}
          </button>
          <Link to="/" className={buttonClass.ghost} data-testid="game-over-home">
            {t('over.home')}
          </Link>
        </div>
      </section>
    </div>
  );
}
