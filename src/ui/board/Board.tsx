import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { reviveDraft } from '../../core/game/drafts';
import { TABLE_ACTOR, type SeatId } from '../../core/game/types';
import { pendingSuggestions, type KnockoutSuggestion } from '../../core/rules/knockout';
import {
  angleFromPointer,
  moveSeat,
  placementBox,
  presetLayout,
  resolveLayout,
  rotateSeat,
  type SeatPlacement,
} from '../../core/table/layout';
import { useT } from '../../i18n';
import { canUndo, displayedLife, pendingDelta } from '../../store/game';
import { useBoard } from './gameStore';
import { useSettings } from '../../store/settings';
import { Icon } from '../components/Icon';
import { buttonClass } from '../components/styles';
import { useElementSize } from '../hooks/useElementSize';
import { useWakeLock } from '../platform/useWakeLock';
import { EndGameDialog, GameMenu, GameOverPanel } from './GamePanels';
import { HistoryPanel } from './HistoryPanel';
import { EndGamePrompt, SeatKnockoutPrompt } from './KnockoutPrompt';
import { SeatPanel } from './panel/SeatPanel';
import { SeatEditorControls, type EditorHandlers } from './SeatEditorControls';
import { SeatTile } from './SeatTile';
import { seatName } from './seatText';
import { TablePanel } from './TablePanel';
import { useCommitOnHide } from './useCommitOnHide';

type Panel = 'none' | 'history' | 'menu' | 'end' | 'table' | { seat: SeatId };
type Drag = {
  seat: number;
  kind: 'move' | 'rotate';
  pointerId: number;
  x: number;
  y: number;
  start: SeatPlacement;
  centerX: number;
  centerY: number;
};

const toolButton =
  'inline-flex size-12 items-center justify-center rounded-full border border-line bg-surface text-ink shadow-lg hover:bg-raised disabled:opacity-40';

/** The shared-tablet board: every seat, the toolbar, and the panels opened from it. */
export function Board() {
  const t = useT();
  const game = useBoard((s) => s.game);
  const pending = useBoard((s) => s.pending);
  const arrangement = useBoard((s) => s.arrangement);
  const seq = useBoard((s) => s.game.seq);
  const savedSeq = useBoard((s) => s.savedSeq);
  const saveError = useBoard((s) => s.saveError);
  const writing = useBoard((s) => s.writing);
  const recovered = useBoard((s) => s.recovered);
  const undoable = useBoard(canUndo);
  const adjustLife = useBoard((s) => s.adjustLife);
  const undo = useBoard((s) => s.undo);
  const flush = useBoard((s) => s.flush);
  const setArrangement = useBoard((s) => s.setArrangement);
  const dismissed = useBoard((s) => s.dismissed);
  const apply = useBoard((s) => s.apply);
  const confirm = useBoard((s) => s.confirm);
  const dismiss = useBoard((s) => s.dismiss);
  const autoConfirm = useSettings((s) => s.autoConfirm);

  const playing = game.phase === 'playing';
  const ended = game.phase === 'ended';
  const wakeLock = useWakeLock(playing);
  const commitAll = useCallback(() => flush(), [flush]);
  useCommitOnHide(commitAll);

  const boardRef = useRef<HTMLDivElement>(null);
  const { width, height } = useElementSize(boardRef);
  const [panel, setPanel] = useState<Panel>('none');
  const [draft, setDraft] = useState<SeatPlacement[] | null>(null);
  const [draftIsPreset, setDraftIsPreset] = useState(false);
  const drag = useRef<Drag | null>(null);
  const editing = draft !== null;

  const asking = useMemo(
    () => (playing && !editing ? pendingSuggestions(game, dismissed) : []),
    [game, dismissed, playing, editing],
  );
  const endPrompt = asking.find((s) => s.kind === 'end');
  // A seat's panel only shows while that seat is in a running game.
  const openSeat =
    typeof panel === 'object' &&
    playing &&
    game.seats.find((s) => s.id === panel.seat)?.out === null
      ? panel.seat
      : null;

  const seatIds = game.seats.map((s) => s.id);
  const layout = resolveLayout(seatIds, draft ?? arrangement, width, height);

  const startEditing = () => {
    flush();
    setPanel('none');
    setDraft(layout.seats.map((p) => ({ ...p })));
    setDraftIsPreset(arrangement === null);
  };
  const finishEditing = (save: boolean) => {
    if (save && draft !== null) setArrangement(draftIsPreset ? null : draft);
    setDraft(null);
  };
  const updateDraft = (seat: number, change: (p: SeatPlacement) => SeatPlacement) => {
    setDraft((current) => current?.map((p) => (p.seat === seat ? change(p) : p)) ?? null);
    setDraftIsPreset(false);
  };

  const editorHandlers = (placement: SeatPlacement, kind: Drag['kind']): EditorHandlers => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      e.stopPropagation();
      if (drag.current !== null || boardRef.current === null) return;
      const rect = boardRef.current.getBoundingClientRect();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Not capturable (synthetic pointer): moves still arrive while over the handle.
      }
      drag.current = {
        seat: placement.seat,
        kind,
        pointerId: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        start: placement,
        centerX: rect.left + placement.cx * width,
        centerY: rect.top + placement.cy * height,
      };
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const d = drag.current;
      if (d?.pointerId !== e.pointerId) return;
      updateDraft(d.seat, () =>
        d.kind === 'move'
          ? moveSeat(d.start, e.clientX - d.x, e.clientY - d.y, width, height)
          : rotateSeat(d.start, angleFromPointer(e.clientX - d.centerX, e.clientY - d.centerY)),
      );
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      if (drag.current?.pointerId === e.pointerId) drag.current = null;
    },
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      const step = e.shiftKey ? 5 : 1;
      const keys: Record<string, [number, number]> = {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
      };
      const dir = keys[e.key];
      if (dir === undefined) return;
      e.preventDefault();
      if (kind === 'move') {
        const [dx, dy] = dir;
        updateDraft(placement.seat, (p) =>
          moveSeat(p, (dx * step * width) / 100, (dy * step * height) / 100, width, height),
        );
      } else {
        // 5° per press, 15° with Shift.
        const turn = (dir[0] + dir[1]) * (e.shiftKey ? 15 : 5);
        updateDraft(placement.seat, (p) => rotateSeat(p, p.rotation + turn));
      }
    },
  });

  const toolbarStyle = {
    left: layout.toolbar.cx * width,
    top: layout.toolbar.cy * height,
  };

  return (
    <main
      className="fixed inset-0 overflow-hidden bg-canvas pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]"
      data-testid="game-screen"
      data-phase={game.phase}
      data-seq={seq}
      data-saved-seq={savedSeq}
      data-writing={writing}
      data-editing={editing}
    >
      <h1 id="main-heading" tabIndex={-1} className="sr-only" data-testid="screen-title">
        {t('game.title')}
      </h1>
      <div ref={boardRef} className="relative h-full w-full" data-testid="board">
        {editing && (
          <div
            aria-hidden="true"
            data-testid="table-shape"
            className="absolute inset-[18%] rounded-[3rem] border-4 border-dashed border-line bg-raised/60"
          />
        )}
        {game.seats.map((seat) => {
          // resolveLayout always places every seat.
          const placement = layout.seats.find((p) => p.seat === seat.id);
          if (placement === undefined) return null;
          const box = placementBox(placement, width, height);
          const ko = asking.find(
            (s): s is KnockoutSuggestion => s.kind === 'eliminate' && s.seat === seat.id,
          );
          const controls = playing && !editing;
          return (
            <SeatTile
              key={seat.id}
              seat={seat}
              rotation={placement.rotation}
              box={box}
              life={displayedLife({ game, pending }, seat.id)}
              pending={pendingDelta({ pending }, seat.id)}
              interactive={controls}
              onDelta={(delta) => adjustLife(seat.id, delta)}
              game={game}
              {...(controls
                ? {
                    onOpen: () => {
                      flush();
                      setPanel({ seat: seat.id });
                    },
                    onRevive: () => apply([reviveDraft(seat.id, TABLE_ACTOR)]),
                  }
                : {})}
              prompt={
                ko === undefined ? undefined : (
                  <SeatKnockoutPrompt
                    suggestion={ko}
                    seats={game.seats}
                    autoConfirm={autoConfirm}
                    onConfirm={() => {
                      if (confirm(ko) && openSeat === ko.seat) setPanel('none');
                    }}
                    onDismiss={() => dismiss(ko)}
                  />
                )
              }
            >
              {editing && (
                <SeatEditorControls
                  seat={seat.id}
                  name={seatName(seat, t)}
                  rotation={placement.rotation}
                  move={editorHandlers(placement, 'move')}
                  rotate={editorHandlers(placement, 'rotate')}
                />
              )}
            </SeatTile>
          );
        })}

        {!editing && !ended && (
          <div
            className={`absolute z-30 flex -translate-x-1/2 -translate-y-1/2 gap-2 ${layout.toolbar.vertical ? 'flex-col' : 'flex-row'}`}
            style={toolbarStyle}
            data-testid="game-toolbar"
          >
            <button
              type="button"
              className={toolButton}
              onClick={undo}
              disabled={!undoable}
              aria-label={t('board.undo')}
              title={t('board.undo')}
              data-testid="game-undo"
            >
              <Icon name="undo" />
            </button>
            <button
              type="button"
              className={toolButton}
              onClick={() => {
                flush();
                setPanel('history');
              }}
              aria-label={t('board.history')}
              title={t('board.history')}
              data-testid="game-history"
            >
              <Icon name="history" />
            </button>
            <button
              type="button"
              className={toolButton}
              onClick={() => {
                flush();
                setPanel('table');
              }}
              aria-label={t('board.table')}
              title={t('board.table')}
              data-testid="game-table"
            >
              <Icon name="table" />
            </button>
            {game.dayNight !== null && (
              <span
                className={`${toolButton} border-accent`}
                role="img"
                aria-label={t(game.dayNight === 'day' ? 'board.day' : 'board.night')}
                title={t(game.dayNight === 'day' ? 'board.day' : 'board.night')}
                data-testid="board-daynight"
                data-state={game.dayNight}
              >
                <Icon name={game.dayNight === 'day' ? 'sun' : 'moon'} />
              </span>
            )}
            <button
              type="button"
              className={toolButton}
              onClick={() => setPanel('menu')}
              aria-label={t('board.menu')}
              title={t('board.menu')}
              data-testid="game-menu"
            >
              <Icon name="menu" />
            </button>
          </div>
        )}

        {editing && (
          <div
            className="absolute top-1/2 left-1/2 z-30 flex w-[min(92%,26rem)] -translate-x-1/2 -translate-y-1/2 flex-col gap-3 rounded-seat border border-line bg-surface/95 p-4 shadow-2xl"
            data-testid="table-editor"
          >
            <p className="text-sm text-ink-muted">{t('editor.help')}</p>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                className={buttonClass.ghost}
                onClick={() => {
                  setDraft(presetLayout(game.seats.length, width, height).seats);
                  setDraftIsPreset(true);
                }}
                data-testid="table-editor-reset"
              >
                {t('editor.reset')}
              </button>
              <button
                type="button"
                className={buttonClass.secondary}
                onClick={() => finishEditing(false)}
                data-testid="table-editor-cancel"
              >
                {t('editor.cancel')}
              </button>
              <button
                type="button"
                className={`${buttonClass.primary} text-base`}
                onClick={() => finishEditing(true)}
                data-testid="table-editor-done"
              >
                {t('editor.done')}
              </button>
            </div>
          </div>
        )}
      </div>

      {(saveError || recovered) && (
        <p
          role="alert"
          className="fixed bottom-2 left-1/2 z-40 w-[min(92%,30rem)] -translate-x-1/2 rounded-xl bg-danger px-4 py-2 text-sm text-canvas"
          data-testid={saveError ? 'game-save-error' : 'game-recovered'}
        >
          {t(saveError ? 'board.saveError' : 'board.recovered')}
        </p>
      )}

      {ended && !editing && panel === 'none' && (
        <GameOverPanel onHistory={() => setPanel('history')} />
      )}
      {panel === 'history' && <HistoryPanel onClose={() => setPanel('none')} />}
      {panel === 'menu' && (
        <GameMenu
          wakeLock={wakeLock}
          onClose={() => setPanel('none')}
          onArrange={startEditing}
          onEndGame={() => setPanel('end')}
        />
      )}
      {panel === 'end' && <EndGameDialog onClose={() => setPanel('none')} />}
      {panel === 'table' && <TablePanel onClose={() => setPanel('none')} />}
      {openSeat !== null && (
        <SeatPanel
          key={openSeat}
          seat={openSeat}
          rotation={layout.seats.find((p) => p.seat === openSeat)?.rotation ?? 0}
          onClose={() => setPanel('none')}
        />
      )}
      {endPrompt?.kind === 'end' && panel === 'none' && (
        <EndGamePrompt
          suggestion={endPrompt}
          seats={game.seats}
          autoConfirm={autoConfirm}
          onConfirm={() => confirm(endPrompt)}
          onDismiss={() => dismiss(endPrompt)}
        />
      )}
    </main>
  );
}
