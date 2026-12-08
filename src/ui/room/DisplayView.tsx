import { useT } from '../../i18n';
import { useRoom } from '../../store/rooms';
import { nameOf } from '../board/seatText';
import { Icon } from '../components/Icon';
import { TableGrid } from './TableGrid';
import { Ticker } from './Ticker';
import { TurnStatus } from './TurnStatus';

/**
 * The TV / laptop view (`/r/<number>?display`): landscape, read-only — every life total large,
 * turn number and timer, the table's tokens and a ticker of the last changes.
 */
export function DisplayView() {
  const t = useT();
  const game = useRoom((s) => s.game);
  const events = useRoom((s) => s.events);
  const room = useRoom((s) => s.room) ?? '';
  return (
    <main className="flex min-h-dvh flex-col gap-4 p-4 lg:p-8" data-testid="display-view">
      <header className="flex flex-wrap items-center gap-4">
        <h1 id="main-heading" tabIndex={-1} className="text-title font-bold outline-none">
          {t('room.title', { room })}
        </h1>
        <TurnStatus game={game} seat={null} className="flex-1 text-2xl" />
        <ul
          className="flex flex-wrap gap-3 text-lg"
          data-testid="display-tokens"
          aria-label={t('display.tokens')}
        >
          {game.monarch !== null && (
            <li className="flex items-center gap-1 text-warning" data-testid="display-monarch">
              <Icon name="crown" />
              {t('display.monarch', { name: nameOf(game.seats, game.monarch, t) })}
            </li>
          )}
          {game.initiative !== null && (
            <li className="flex items-center gap-1 text-accent" data-testid="display-initiative">
              <Icon name="flag" />
              {t('display.initiative', { name: nameOf(game.seats, game.initiative, t) })}
            </li>
          )}
          {game.dayNight !== null && (
            <li
              className="flex items-center gap-1"
              data-testid="display-daynight"
              data-state={game.dayNight}
            >
              <Icon name={game.dayNight === 'day' ? 'sun' : 'moon'} />
              {t(game.dayNight === 'day' ? 'board.day' : 'board.night')}
            </li>
          )}
        </ul>
      </header>
      <TableGrid game={game} prefix="display" className="flex-1" />
      <section aria-labelledby="display-latest" className="flex flex-col gap-2">
        <h2 id="display-latest" className="sr-only">
          {t('spectator.latest')}
        </h2>
        <Ticker events={events} seats={game.seats} testId="display-ticker" />
      </section>
    </main>
  );
}
