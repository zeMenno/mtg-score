import { motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { passTurnDraft } from '../../core/game/drafts';
import { getSeat, isAlive, type GameState, type SeatState } from '../../core/game/state';
import { TABLE_ACTOR, type SeatId } from '../../core/game/types';
import { useT } from '../../i18n';
import { displayedLife, openSuggestions, pendingDelta } from '../../store/game';
import { useRoom, useRoomGame } from '../../store/rooms';
import { useSettings } from '../../store/settings';
import { LifeValue, SeatFxBack, SeatFxFront } from '../anim/SeatFx';
import { useDefeating, useShake } from '../anim/hooks';
import { useSeatDanger } from '../anim/useSeatDanger';
import { HistoryPanel } from '../board/HistoryPanel';
import { SeatKnockoutPrompt } from '../board/KnockoutPrompt';
import { SeatChips } from '../board/SeatChips';
import { commanderName, commanderOf } from '../board/commanderText';
import { SeatPanel } from '../board/panel/SeatPanel';
import { formatDelta, nameOf, seatColor, seatName } from '../board/seatText';
import { useLifeGestures } from '../board/useLifeGestures';
import { Icon } from '../components/Icon';
import { buttonClass } from '../components/styles';
import { seatColorVar } from '../theme/seats';
import { EndPrompt } from './EndPrompt';
import { MoreActions } from './MoreActions';
import { OpponentSheet } from './OpponentSheet';
import { RoomMenu } from './RoomMenu';
import { TableGrid } from './TableGrid';
import { TurnStatus } from './TurnStatus';
import { canPassTurn } from './turn';
import { UndoToast, type Toast } from './UndoToast';

type Sheet =
  | { kind: 'actions' }
  | { kind: 'details' }
  | { kind: 'opponent'; seat: SeatId }
  | { kind: 'fix'; seat: SeatId }
  | { kind: 'history' }
  | { kind: 'menu' };

/** How long the Undo toast stays (turn pass, commander damage taken). */
export const UNDO_MS = 5000;

/**
 * The player's own phone: every opponent along the top, own life big in the middle, Next turn
 * and Actions at the bottom (docs/SPEC.md → Player phone view). On a tablet in landscape the
 * whole table shows next to it.
 */
export function PhoneView() {
  const t = useT();
  const game = useRoom((s) => s.game);
  const seat = useRoom((s) => s.seat) as SeatId;
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = (toast: Toast) =>
    setToasts((list) => [...list.filter((x) => x.id !== toast.id), toast]);
  const drop = (id: string) => setToasts((list) => list.filter((x) => x.id !== id));
  useDamageToasts(seat, push);
  const close = () => setSheet(null);
  const me = getSeat(game, seat) as SeatState;

  const passTurn = () => {
    const draft = passTurnDraft(game, TABLE_ACTOR);
    if (draft === null) return;
    const ids = useRoom.getState().submit([draft]);
    const id = ids?.[0];
    if (id === undefined) return;
    push({
      id: `turn-${id}`,
      kind: 'turn',
      eventId: id,
      text: t('phone.turnPassed', { name: nameOf(game.seats, draft.payload.to, t) }),
      until: Date.now() + UNDO_MS,
    });
  };

  return (
    <main
      className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col gap-3 p-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] [@media(min-width:900px)_and_(orientation:landscape)]:grid [@media(min-width:900px)_and_(orientation:landscape)]:grid-cols-[minmax(0,26rem)_1fr]"
      data-testid="phone-view"
      data-seat={seat}
    >
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <PhoneHeader
          onMenu={() => setSheet({ kind: 'menu' })}
          onHistory={() => setSheet({ kind: 'history' })}
        />
        <OpponentStrip
          game={game}
          seat={seat}
          onOpen={(n) => setSheet({ kind: 'opponent', seat: n })}
        />
        <OwnCard game={game} seat={me} onDetails={() => setSheet({ kind: 'details' })} />
        <div className="grid grid-cols-[2fr_1fr] gap-3">
          <NextTurnButton game={game} seat={seat} onPass={passTurn} />
          <button
            type="button"
            className={`${buttonClass.secondary} min-h-16 text-lg`}
            onClick={() => setSheet({ kind: 'actions' })}
            data-testid="actions-open"
          >
            <Icon name="swords" />
            {t('phone.actions')}
          </button>
        </div>
      </div>
      <aside
        className="hidden [@media(min-width:900px)_and_(orientation:landscape)]:block"
        aria-label={t('phone.table')}
        data-testid="phone-table"
      >
        <TableGrid game={game} prefix="phone-table" size="compact" />
      </aside>
      <div className="pointer-events-none fixed inset-x-0 bottom-24 z-30 flex flex-col items-center gap-2 px-3">
        {toasts.map((toast) => (
          <UndoToast key={toast.id} toast={toast} onDone={() => drop(toast.id)} />
        ))}
      </div>
      <EndPrompt />
      {sheet?.kind === 'actions' && (
        <SeatPanel
          seat={seat}
          rotation={0}
          onClose={close}
          title={t('phone.actions')}
          tabs={['attack', 'counters', 'tokens', 'more']}
          more={<MoreActions game={game} seat={seat} onDone={close} />}
        />
      )}
      {sheet?.kind === 'details' && (
        <SeatPanel
          seat={seat}
          rotation={0}
          onClose={close}
          title={t('phone.details')}
          tabs={['damage', 'counters', 'tokens']}
          concede={false}
        />
      )}
      {sheet?.kind === 'fix' && <SeatPanel seat={sheet.seat} rotation={0} onClose={close} />}
      {sheet?.kind === 'opponent' && (
        <OpponentSheet
          game={game}
          seat={sheet.seat}
          onClose={close}
          onFix={() => setSheet({ kind: 'fix', seat: sheet.seat })}
        />
      )}
      {sheet?.kind === 'history' && <HistoryPanel onClose={close} />}
      {sheet?.kind === 'menu' && (
        <RoomMenu onClose={close} onHistory={() => setSheet({ kind: 'history' })} />
      )}
    </main>
  );
}

function PhoneHeader({ onMenu, onHistory }: { onMenu: () => void; onHistory: () => void }) {
  const t = useT();
  const room = useRoom((s) => s.room);
  return (
    <header className="flex items-center gap-2">
      <h1
        id="main-heading"
        tabIndex={-1}
        className="flex-1 truncate text-sm text-ink-muted outline-none"
      >
        {t('room.title', { room: room ?? '' })}
      </h1>
      <button
        type="button"
        className={buttonClass.icon}
        onClick={onHistory}
        aria-label={t('board.history')}
        data-testid="phone-history"
      >
        <Icon name="history" />
      </button>
      <button
        type="button"
        className={buttonClass.icon}
        onClick={onMenu}
        aria-label={t('board.menu')}
        data-testid="phone-menu"
      >
        <Icon name="menu" />
      </button>
    </header>
  );
}

const DANGER_TILE = {
  normal: 'border-line',
  warning: 'border-warning',
  critical: 'border-danger',
  lethal: 'border-danger',
} as const;

/** Every opponent in seating order (after this player), always in view. */
function OpponentStrip({
  game,
  seat,
  onOpen,
}: {
  game: GameState;
  seat: SeatId;
  onOpen: (seat: SeatId) => void;
}) {
  const t = useT();
  const ordered = useMemo(() => {
    const others = game.seats.filter((s) => s.id !== seat);
    return [...others.filter((s) => s.id > seat), ...others.filter((s) => s.id < seat)];
  }, [game.seats, seat]);
  return (
    <ol
      className="flex items-start gap-2"
      aria-label={t('phone.opponents')}
      data-testid="opponent-strip"
    >
      {ordered.map((s) => (
        <OpponentTile key={s.id} seat={s} game={game} onOpen={onOpen} />
      ))}
    </ol>
  );
}

/** One opponent: life, danger glow, hits; once out (after the defeat played) it shrinks. */
function OpponentTile({
  seat: s,
  game,
  onOpen,
}: {
  seat: SeatState;
  game: GameState;
  onOpen: (seat: SeatId) => void;
}) {
  const t = useT();
  const ref = useRef<HTMLButtonElement>(null);
  useShake(ref, s.id);
  const { level } = useSeatDanger(s, game);
  const defeating = useDefeating(s.id);
  const collapsed = s.out !== null && !defeating;
  const color = seatColor(s.color, s.id);
  const active = game.activeSeat === s.id && game.phase === 'playing';
  return (
    <motion.li
      layout
      transition={{ duration: 0.4 }}
      className="min-w-0"
      style={{ flex: collapsed ? '0.55 1 0' : '1 1 0' }}
    >
      <button
        ref={ref}
        type="button"
        className={`relative isolate flex aspect-square w-full min-w-0 flex-col items-center justify-center overflow-hidden rounded-2xl border-2 bg-surface p-1 ${DANGER_TILE[level]} ${active ? 'shadow-[0_0_0_3px_var(--color-accent)]' : ''} ${collapsed ? 'opacity-50 grayscale' : ''}`}
        style={{ borderTopColor: seatColorVar(color.index), borderTopWidth: 6 }}
        onClick={() => onOpen(s.id)}
        data-testid={`opponent-${s.id}`}
        data-anim-seat={s.id}
        data-active={active}
        data-out={s.out !== null}
        data-danger={level}
      >
        <SeatFxBack seat={s} game={game} testId={`opponent-${s.id}`} />
        <span className="max-w-full truncate text-xs">{seatName(s, t)}</span>
        <span className="sr-only">: </span>
        <span
          className="text-2xl font-extrabold tabular-nums"
          data-testid={`opponent-${s.id}-life`}
        >
          <LifeValue value={s.life} />
        </span>
        <span className="sr-only">{t('phone.opponentMore')}</span>
        <SeatFxFront seat={s} game={game} testId={`opponent-${s.id}`} variant="mini" />
      </button>
    </motion.li>
  );
}

/** This player's own life: big, with − / + (tap, hold, swipe) and commander damage chips. */
function OwnCard({
  game,
  seat,
  onDetails,
}: {
  game: GameState;
  seat: SeatState;
  onDetails: () => void;
}) {
  const t = useT();
  const id = seat.id;
  const life = useRoomGame((s) => displayedLife(s, id));
  const pending = useRoomGame((s) => pendingDelta(s, id));
  const adjust = useRoomGame((s) => s.adjustLife);
  const live = game.phase === 'playing' && isAlive(seat);
  const gestures = useLifeGestures({ rotation: 0, enabled: live, onDelta: (d) => adjust(id, d) });
  const color = seatColor(seat.color, id);
  const name = seatName(seat, t);
  const commander = seat.commanders.length === 0 ? '' : commanderName(seat, 0, t);
  const ref = useRef<HTMLElement>(null);
  useShake(ref, id);
  const { level, sources } = useSeatDanger(seat, game);
  return (
    <section
      ref={ref}
      className="@container relative isolate flex min-h-72 flex-1 touch-none flex-col overflow-hidden rounded-[2rem] border-4 bg-surface select-none [-webkit-touch-callout:none]"
      style={{ borderColor: seatColorVar(color.index) }}
      aria-label={t('board.seat', { name, life })}
      data-testid="own-card"
      data-anim-seat={id}
      data-danger={level}
      onPointerDown={gestures.onPointerDown}
      onPointerMove={gestures.onPointerMove}
      onPointerUp={gestures.onPointerUp}
      onPointerCancel={gestures.onPointerCancel}
      onWheel={gestures.onWheel}
      onContextMenu={gestures.onContextMenu}
    >
      <SeatFxBack seat={seat} game={game} testId="own" />
      <div className="flex items-start gap-2 px-5 pt-4">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm text-ink-muted" data-testid="own-name">
            {commander === '' ? name : `${name} · ${commander}`}
          </p>
          <TurnStatus game={game} seat={id} className="text-lg" />
        </div>
        <button
          type="button"
          className={buttonClass.icon}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={onDetails}
          aria-label={t('phone.details')}
          data-testid="own-details"
        >
          <Icon name="sliders" />
        </button>
      </div>
      <div className="relative flex flex-1 items-center justify-center">
        <span
          className={`text-[clamp(5rem,38cqw,12rem)] leading-none font-extrabold tabular-nums ${sources.includes('life') ? 'text-danger' : ''}`}
          data-testid="own-life"
        >
          <LifeValue value={life} />
        </span>
        {pending !== null && (
          <span
            className="absolute top-2 right-6 rounded-full bg-raised px-3 py-1 text-2xl font-bold tabular-nums"
            aria-label={t('board.pending', { delta: formatDelta(pending) })}
            data-testid="own-pending"
          >
            {formatDelta(pending)}
          </span>
        )}
      </div>
      <div className="flex justify-center px-4 pb-2" data-testid="own-chips">
        <SeatChips seat={seat} game={game} danger={sources} />
      </div>
      <div className="grid grid-cols-2 gap-3 p-3">
        <button
          type="button"
          data-zone="minus"
          className="min-h-20 rounded-2xl bg-raised text-5xl font-bold disabled:opacity-40"
          disabled={!live}
          onClick={gestures.onButtonClick('minus')}
          onKeyDown={gestures.onButtonKeyDown}
          aria-label={t('board.lose', { name })}
          data-testid="own-minus"
        >
          −
        </button>
        <button
          type="button"
          data-zone="plus"
          className="min-h-20 rounded-2xl bg-raised text-5xl font-bold disabled:opacity-40"
          disabled={!live}
          onClick={gestures.onButtonClick('plus')}
          onKeyDown={gestures.onButtonKeyDown}
          aria-label={t('board.gain', { name })}
          data-testid="own-plus"
        >
          +
        </button>
      </div>
      <SeatFxFront seat={seat} game={game} testId="own" variant="own" />
      <OwnKnockoutPrompt game={game} seat={id} />
    </section>
  );
}

/** "You're out? ✓ / Not yet" for this player's own seat. */
function OwnKnockoutPrompt({ game, seat }: { game: GameState; seat: SeatId }) {
  const autoConfirm = useSettings((s) => s.autoConfirm);
  const dismissed = useRoomGame((s) => s.dismissed);
  const confirm = useRoomGame((s) => s.confirm);
  const dismiss = useRoomGame((s) => s.dismiss);
  const suggestion = useMemo(
    () =>
      openSuggestions({ game, dismissed }).find((s) => s.kind === 'eliminate' && s.seat === seat),
    [game, dismissed, seat],
  );
  if (suggestion?.kind !== 'eliminate') return null;
  return (
    <SeatKnockoutPrompt
      key={suggestion.key + suggestion.signature}
      suggestion={suggestion}
      seats={game.seats}
      autoConfirm={autoConfirm}
      onConfirm={() => confirm(suggestion)}
      onDismiss={() => dismiss(suggestion)}
    />
  );
}

function NextTurnButton({
  game,
  seat,
  onPass,
}: {
  game: GameState;
  seat: SeatId;
  onPass: () => void;
}) {
  const t = useT();
  const enabled = canPassTurn(game, seat);
  const takeOver = enabled && game.activeSeat !== seat;
  return (
    <button
      type="button"
      className={`${buttonClass.primary} min-h-16 text-xl`}
      disabled={!enabled}
      onClick={onPass}
      data-testid="next-turn"
      data-enabled={enabled}
    >
      <Icon name="next" />
      {t(takeOver ? 'phone.takeTurn' : 'phone.nextTurn')}
    </button>
  );
}

/** Shows Undo for 5 s when this player takes commander damage (as it arrives, not on catch-up). */
function useDamageToasts(seat: SeatId, push: (toast: Toast) => void) {
  const t = useT();
  const events = useRoom((s) => s.events);
  const seats = useRoom((s) => s.game.seats);
  const offset = useRoom((s) => s.clockOffset);
  const seen = useRef<number | null>(null);
  const latest = useRef({ push, seats, offset, t });
  useEffect(() => {
    latest.current = { push, seats, offset, t };
  });
  useEffect(() => {
    const before = seen.current;
    seen.current = events.length;
    if (before === null || events.length <= before) return;
    const { push: add, seats: all, offset: skew, t: tr } = latest.current;
    const hostNow = Date.now() + skew;
    for (const e of events.slice(before)) {
      if (e.type !== 'cmdr/damage' || e.payload.target !== seat || e.payload.amount <= 0) continue;
      if (e.actor === seat || hostNow - e.at > UNDO_MS) continue;
      add({
        id: `dmg-${e.id}`,
        kind: 'damage',
        eventId: e.id,
        text: tr('phone.tookDamage', {
          count: e.payload.amount,
          source: commanderOf(all, e.payload.fromSeat, e.payload.commanderIdx, tr),
        }),
        until: e.at - skew + UNDO_MS,
      });
    }
  }, [events, seat]);
}
