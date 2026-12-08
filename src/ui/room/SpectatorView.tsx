import { useState } from 'react';
import { useT } from '../../i18n';
import { useRoom } from '../../store/rooms';
import { HistoryPanel } from '../board/HistoryPanel';
import { Icon } from '../components/Icon';
import { buttonClass } from '../components/styles';
import { MoreActions } from './MoreActions';
import { RoomMenu } from './RoomMenu';
import { TableGrid } from './TableGrid';
import { Ticker } from './Ticker';
import { TurnStatus } from './TurnStatus';

/**
 * After defeat (or without a seat): a mini display — everyone's life large, whose turn it is, the
 * latest changes and dice — without being able to change the game.
 */
export function SpectatorView() {
  const t = useT();
  const game = useRoom((s) => s.game);
  const events = useRoom((s) => s.events);
  const seat = useRoom((s) => s.seat);
  const out = seat !== null && game.seats.find((s) => s.id === seat)?.out != null;
  const [sheet, setSheet] = useState<'history' | 'menu' | null>(null);
  return (
    <main
      className="mx-auto flex min-h-dvh w-full max-w-4xl flex-col gap-4 p-3"
      data-testid="spectator-view"
      data-out={out}
    >
      <header className="flex items-center gap-2">
        <h1 id="main-heading" tabIndex={-1} className="flex-1 text-title font-bold outline-none">
          {t(out ? 'spectator.out' : 'spectator.title')}
        </h1>
        <button
          type="button"
          className={buttonClass.icon}
          onClick={() => setSheet('history')}
          aria-label={t('board.history')}
          data-testid="spectator-history"
        >
          <Icon name="history" />
        </button>
        <button
          type="button"
          className={buttonClass.icon}
          onClick={() => setSheet('menu')}
          aria-label={t('board.menu')}
          data-testid="spectator-menu"
        >
          <Icon name="menu" />
        </button>
      </header>
      {out && <p className="text-ink-muted">{t('spectator.hint')}</p>}
      <TurnStatus game={game} seat={seat} className="text-xl" />
      <TableGrid game={game} prefix="spectator" size="compact" />
      <section aria-labelledby="spectator-latest" className="flex flex-col gap-2">
        <h2 id="spectator-latest" className="font-semibold">
          {t('spectator.latest')}
        </h2>
        <Ticker events={events} seats={game.seats} testId="spectator-ticker" />
      </section>
      {seat !== null && <MoreActions game={game} seat={seat} onDone={() => undefined} />}
      {sheet === 'history' && <HistoryPanel onClose={() => setSheet(null)} />}
      {sheet === 'menu' && (
        <RoomMenu onClose={() => setSheet(null)} onHistory={() => setSheet('history')} />
      )}
    </main>
  );
}
