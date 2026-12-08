import { useEffect } from 'react';
import { useT } from '../../i18n';
import { useGame } from '../../store/game';
import { AnimProvider } from '../anim/AnimProvider';
import { Board } from '../board/Board';
import { navigate } from '../router';

/**
 * The current game on one shared screen. Without a game (fresh device, or it was deleted) it
 * sends you to the new-game setup.
 */
export function GameScreen() {
  const t = useT();
  const status = useGame((s) => s.status);
  const load = useGame((s) => s.load);

  useEffect(() => {
    if (status === 'idle') void load();
    if (status === 'none') navigate('/new', { replace: true });
  }, [status, load]);

  if (status !== 'ready') {
    return (
      <div
        className="flex min-h-dvh items-center justify-center text-ink-muted"
        data-testid="game-loading"
        role="status"
      >
        <h1 id="main-heading" tabIndex={-1} className="sr-only">
          {t('game.title')}
        </h1>
        {t('board.loading')}
      </div>
    );
  }
  return (
    <AnimProvider>
      <Board />
    </AnimProvider>
  );
}
