import { useEffect, useId, useRef, useState, type ReactNode, type SyntheticEvent } from 'react';
import { getSeat } from '../../core/game/state';
import { getPlayerName, setPlayerName } from '../../data/device';
import { useT } from '../../i18n';
import { useRoom, useRoomGame } from '../../store/rooms';
import { AnimProvider } from '../anim/AnimProvider';
import { useDefeating } from '../anim/hooks';
import { GameStoreProvider } from '../board/GameStoreProvider';
import { AppShell } from '../components/AppShell';
import { Icon } from '../components/Icon';
import { buttonClass, cardClass, inputClass } from '../components/styles';
import { useWakeLock } from '../platform/useWakeLock';
import { Link, navigate, pathFor } from '../router';
import { DisplayView } from '../room/DisplayView';
import { Lobby } from '../room/Lobby';
import { PhoneView } from '../room/PhoneView';
import { RoomGameOver } from '../room/RoomGameOver';
import { RoomNotices } from '../room/RoomNotices';
import { SpectatorView } from '../room/SpectatorView';

/**
 * A room: `/host` creates one (this device hosts it, then the URL becomes `/r/<number>`),
 * `/r/<number>` joins one, `?display` joins as the read-only TV view.
 */
export function RoomScreen({ room, display }: { room: string | null; display: boolean }) {
  const [name, setName] = useState(getPlayerName);
  const [ready, setReady] = useState(() => display || getPlayerName() !== '');
  const role = display ? 'display' : 'player';
  const target = useRef(room);

  useEffect(() => {
    if (!ready) return;
    useRoom.getState().open(target.current, role, name);
    // Leaving the room screen leaves the room; a new role (display ⇄ player) rejoins.
    return () => useRoom.getState().close();
    // `name` is only read when joining.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, role]);

  if (!ready) {
    return (
      <JoinForm
        room={room}
        name={name}
        onName={setName}
        onJoin={() => {
          setPlayerName(name);
          setReady(true);
        }}
      />
    );
  }
  return (
    <GameStoreProvider store={useRoomGame}>
      <RoomAnimations display={display}>
        <RoomContent room={room} display={display} />
      </RoomAnimations>
    </GameStoreProvider>
  );
}

/** Animations for this device: a phone's own seat gets the big ones, a TV shows the table. */
function RoomAnimations({ display, children }: { display: boolean; children: ReactNode }) {
  const seat = useRoom((s) => s.seat);
  return <AnimProvider ownSeat={display ? null : seat}>{children}</AnimProvider>;
}

function RoomContent({ room, display }: { room: string | null; display: boolean }) {
  const t = useT();
  const state = useRoom();
  const playing = state.meta?.gameId != null && state.game.phase !== 'empty';
  useWakeLock(state.status === 'connected' && playing);

  // A new room: once this device hosts it, continue on its own URL.
  useEffect(() => {
    if (room === null && state.isHost && state.room !== null) {
      navigate(pathFor({ name: 'room', room: state.room, display: false }), { replace: true });
    }
  }, [room, state.isHost, state.room]);

  const seat = state.seat === null ? undefined : getSeat(state.game, state.seat);
  // A knocked-out player sees their defeat play on the phone view, then becomes a spectator.
  const defeating = useDefeating(state.seat ?? 0);
  let content;
  if (state.phase === 'failed') {
    content = <StatusPanel title={t('room.createFailed')} testId="room-create-failed" retry />;
  } else if (
    state.status === 'probing' ||
    state.phase === 'creating' ||
    (room === null && !state.isHost)
  ) {
    content = <StatusPanel title={t('room.creating')} testId="room-creating" busy />;
  } else if (state.status === 'denied') {
    content = (
      <StatusPanel
        title={t(state.deniedReason === 'kicked' ? 'room.kicked' : 'room.locked')}
        testId="room-denied"
        reason={state.deniedReason ?? ''}
      />
    );
  } else if (state.status === 'joining') {
    content = state.joinTimedOut ? (
      <StatusPanel
        title={t('room.joinFailed')}
        hint={t('room.joinFailedHint')}
        testId="room-join-failed"
        retry
      />
    ) : (
      <StatusPanel title={t('room.joining', { room: room ?? '' })} testId="room-joining" busy />
    );
  } else if (!playing) {
    content = <Lobby />;
  } else if (display) {
    content = <DisplayView />;
  } else if (seat?.out === null || (seat !== undefined && defeating)) {
    content = <PhoneView />;
  } else {
    content = <SpectatorView />;
  }

  const shell = state.status !== 'connected' || !playing;
  return (
    <div
      data-testid="room-screen"
      data-role={display ? 'display' : 'player'}
      data-phase={state.phase}
      data-status={state.status}
      data-host={state.isHost}
      data-seat={state.seat ?? ''}
      data-seq={state.events.length}
      data-hash={state.hash}
      data-pending={state.pending.length}
      data-epoch={state.meta?.epoch ?? 0}
      data-host-id={state.meta?.hostId ?? ''}
      data-reconnecting={state.reconnecting}
      data-game={state.game.phase}
    >
      {state.reconnecting && (
        <p
          role="status"
          className="sticky top-0 z-40 flex items-center justify-center gap-2 bg-warning px-3 py-2 font-semibold text-canvas"
          data-testid="room-reconnecting"
        >
          {t('room.reconnecting')}
        </p>
      )}
      {shell ? (
        <AppShell
          title={
            room === null && !state.isHost
              ? t('room.createTitle')
              : t('room.title', { room: state.room ?? room ?? '' })
          }
        >
          {display && (
            <p className="text-center text-seat text-accent" data-testid="room-display-badge">
              {t('room.display')}
            </p>
          )}
          {content}
        </AppShell>
      ) : (
        content
      )}
      <RoomGameOver />
      <RoomNotices />
    </div>
  );
}

function StatusPanel({
  title,
  hint,
  testId,
  busy = false,
  retry = false,
  reason,
}: {
  title: string;
  hint?: string;
  testId: string;
  busy?: boolean;
  retry?: boolean;
  reason?: string;
}) {
  const t = useT();
  const room = useRoom((s) => s.room);
  const role = useRoom((s) => s.role);
  return (
    <section
      className={`${cardClass} flex flex-col items-center gap-3 text-center`}
      role={busy ? 'status' : 'alert'}
      data-testid={testId}
      data-reason={reason}
    >
      {room !== null && (
        <p
          className="text-display font-extrabold tracking-[0.15em] tabular-nums"
          data-testid="room-number"
        >
          {room}
        </p>
      )}
      <p className="text-seat font-semibold">{title}</p>
      {hint !== undefined && <p className="text-ink-muted">{hint}</p>}
      {retry && (
        <button
          type="button"
          className={buttonClass.primary}
          onClick={() => {
            const s = useRoom.getState();
            const joining = s.phase !== 'failed';
            s.close();
            s.open(joining ? room : null, role, getPlayerName());
          }}
          data-testid="room-retry"
        >
          {t('room.retry')}
        </button>
      )}
      <Link to="/" className={buttonClass.ghost} data-testid="room-home">
        {t('over.home')}
      </Link>
    </section>
  );
}

function JoinForm({
  room,
  name,
  onName,
  onJoin,
}: {
  room: string | null;
  name: string;
  onName: (name: string) => void;
  onJoin: () => void;
}) {
  const t = useT();
  const id = useId();
  const valid = name.trim() !== '';
  const submit = (e: SyntheticEvent) => {
    e.preventDefault();
    if (valid) onJoin();
  };
  return (
    <AppShell title={room === null ? t('room.createTitle') : t('room.title', { room })}>
      <div
        data-testid="room-screen"
        data-role="player"
        data-phase="idle"
        className="flex flex-col gap-4"
      >
        {room !== null && (
          <p
            className="text-center text-display font-extrabold tracking-[0.15em] tabular-nums"
            data-testid="room-number"
          >
            {room}
          </p>
        )}
        <form
          className={`${cardClass} flex flex-col gap-3`}
          onSubmit={submit}
          data-testid="room-name-form"
        >
          <label htmlFor={id} className="font-semibold">
            {t('room.yourName')}
          </label>
          <input
            id={id}
            className={inputClass}
            value={name}
            maxLength={24}
            autoComplete="nickname"
            onChange={(e) => onName(e.target.value)}
            data-testid="room-name-input"
          />
          <button
            type="submit"
            className={buttonClass.primary}
            disabled={!valid}
            data-testid="room-join-player"
          >
            <Icon name="phone" />
            {t(room === null ? 'room.create' : 'room.joinAsPlayer')}
          </button>
        </form>
        {room !== null && (
          <Link
            to={pathFor({ name: 'room', room, display: true })}
            replace
            className={buttonClass.secondary}
            data-testid="room-join-display"
          >
            <Icon name="tv" />
            {t('room.joinAsDisplay')}
          </Link>
        )}
      </div>
    </AppShell>
  );
}
