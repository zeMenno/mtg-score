import { useRef, useState, type PointerEvent } from 'react';
import { MAX_SEATS, MIN_SEATS } from '../../core/game/types';
import { STARTING_LIFE_PRESETS } from '../../core/game/setup';
import type { LobbySeat, RoomDevice, RoomMeta } from '../../core/room/types';
import { setPlayerName } from '../../data/device';
import { useT } from '../../i18n';
import { useRoom } from '../../store/rooms';
import { Icon } from '../components/Icon';
import { SeatShapeIcon } from '../components/SeatShapeIcon';
import { buttonClass, cardClass, inputClass } from '../components/styles';
import { seatColor } from '../board/seatText';
import { Link, pathFor } from '../router';
import { RoomShare } from './RoomShare';

const smallButton =
  'inline-flex min-h-tap min-w-tap items-center justify-center rounded-xl bg-raised px-3 text-sm font-semibold hover:bg-line disabled:opacity-40';
const choice =
  'inline-flex min-h-tap flex-1 items-center justify-center rounded-xl border-2 border-line bg-raised px-3 font-semibold aria-checked:border-accent aria-checked:bg-accent aria-checked:text-accent-ink';

/** The lobby: share the room, take a seat, and (host) arrange seats and start the game. */
export function Lobby() {
  const t = useT();
  const meta = useRoom((s) => s.meta) as RoomMeta;
  const isHost = useRoom((s) => s.isHost);
  const deviceId = useRoom((s) => s.deviceId);
  const me = meta.devices.find((d) => d.id === deviceId);
  const role = me?.role ?? 'player';

  return (
    <div className="flex flex-col gap-5" data-testid="lobby">
      <RoomShare />
      {role === 'player' && me !== undefined && <Profile me={me} meta={meta} />}
      <Seats meta={meta} />
      {isHost && <HostSettings meta={meta} />}
      <Devices meta={meta} />
      {isHost ? (
        <button
          type="button"
          className={buttonClass.primary}
          onClick={() => useRoom.getState().startGame()}
          data-testid="lobby-start"
        >
          {t('lobby.start')}
        </button>
      ) : (
        <p className="text-center text-ink-muted" role="status" data-testid="lobby-waiting">
          {t('lobby.waiting')}
        </p>
      )}
      {!isHost && <RoleSwitch role={role} room={useRoom.getState().room ?? ''} />}
    </div>
  );
}

function Profile({ me, meta }: { me: RoomDevice; meta: RoomMeta }) {
  const t = useT();
  const seat = meta.seats.find((s) => s.key === me.seat);
  const [name, setName] = useState(me.name);
  const [commander, setCommander] = useState(seat?.commander ?? '');
  const save = () => {
    setPlayerName(name);
    useRoom.getState().request({ op: 'profile', name, commander });
  };
  return (
    <section className={`${cardClass} flex flex-col gap-3`} aria-labelledby="lobby-profile">
      <h2 id="lobby-profile" className="text-seat font-semibold">
        {t('lobby.profile')}
      </h2>
      <label className="flex flex-col gap-1 text-sm text-ink-muted">
        {t('lobby.yourName')}
        <input
          className={inputClass}
          value={name}
          maxLength={24}
          onChange={(e) => setName(e.target.value)}
          data-testid="lobby-profile-name"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm text-ink-muted">
        {t('lobby.yourCommander')}
        <input
          className={inputClass}
          value={commander}
          maxLength={80}
          placeholder={t('setup.commanderPlaceholder')}
          onChange={(e) => setCommander(e.target.value)}
          data-testid="lobby-profile-commander"
        />
      </label>
      <button
        type="button"
        className={buttonClass.secondary}
        onClick={save}
        data-testid="lobby-profile-save"
      >
        {t('lobby.saveProfile')}
      </button>
    </section>
  );
}

function Seats({ meta }: { meta: RoomMeta }) {
  const t = useT();
  const isHost = useRoom((s) => s.isHost);
  const deviceId = useRoom((s) => s.deviceId);
  const rows = useRef<(HTMLLIElement | null)[]>([]);
  const drag = useRef<{ key: string; pointer: number } | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const me = meta.devices.find((d) => d.id === deviceId);

  const onPointerDown = (key: string) => (e: PointerEvent<HTMLElement>) => {
    drag.current = { key, pointer: e.pointerId };
    setDragging(key);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic pointers can't be captured.
    }
  };
  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (d?.pointer !== e.pointerId) return;
    const from = meta.seats.findIndex((s) => s.key === d.key);
    let to = 0;
    rows.current.slice(0, meta.seats.length).forEach((row, i) => {
      if (row === null) return;
      const box = row.getBoundingClientRect();
      if (e.clientY > box.top + box.height / 2) to = i + (i >= from ? 0 : 1);
    });
    to = Math.max(0, Math.min(meta.seats.length - 1, to));
    if (to !== from) useRoom.getState().moveSeat(d.key, to);
  };
  const onPointerUp = () => {
    drag.current = null;
    setDragging(null);
  };

  return (
    <section className={`${cardClass} flex flex-col gap-3`} aria-labelledby="lobby-seats">
      <h2 id="lobby-seats" className="text-seat font-semibold">
        {t('lobby.seats')}
      </h2>
      {isHost && <p className="text-sm text-ink-muted">{t('lobby.orderHint')}</p>}
      <ol className="flex flex-col gap-2" data-testid="lobby-seats">
        {meta.seats.map((seat, i) => {
          const n = i + 1;
          const holder = meta.devices.find((d) => d.seat === seat.key);
          return (
            <SeatRow
              key={seat.key}
              ref={(el) => {
                rows.current[i] = el;
              }}
              seat={seat}
              n={n}
              count={meta.seats.length}
              holder={holder}
              mine={holder?.id === deviceId}
              canClaim={holder === undefined && me?.role === 'player'}
              first={meta.first === n}
              isHost={isHost}
              dragging={dragging === seat.key}
              onHandleDown={onPointerDown(seat.key)}
              onHandleMove={onPointerMove}
              onHandleUp={onPointerUp}
            />
          );
        })}
      </ol>
    </section>
  );
}

type SeatRowProps = {
  ref: (el: HTMLLIElement | null) => void;
  seat: LobbySeat;
  n: number;
  count: number;
  holder: RoomDevice | undefined;
  mine: boolean;
  canClaim: boolean;
  first: boolean;
  isHost: boolean;
  dragging: boolean;
  onHandleDown: (e: PointerEvent<HTMLElement>) => void;
  onHandleMove: (e: PointerEvent<HTMLElement>) => void;
  onHandleUp: () => void;
};

function SeatRow({
  ref,
  seat,
  n,
  count,
  holder,
  mine,
  canClaim,
  first,
  isHost,
  dragging,
  onHandleDown,
  onHandleMove,
  onHandleUp,
}: SeatRowProps) {
  const t = useT();
  const color = seatColor(seat.color, n);
  const name = seat.name === '' ? t('seat.defaultName', { n }) : seat.name;
  const room = useRoom.getState;
  const id = `lobby-seat-${n}`;
  return (
    <li
      ref={ref}
      className={`flex flex-wrap items-center gap-2 rounded-xl border-2 bg-raised p-2 ${dragging ? 'border-accent' : 'border-transparent'} ${mine ? 'ring-2 ring-accent/60' : ''}`}
      data-testid={id}
      data-key={seat.key}
      data-claimed={holder !== undefined}
      data-device={holder?.id ?? ''}
      data-first={first}
    >
      {isHost && (
        <span
          role="button"
          tabIndex={-1}
          aria-hidden="true"
          className="inline-flex min-h-tap min-w-tap cursor-grab touch-none items-center justify-center rounded-lg text-ink-muted active:cursor-grabbing"
          onPointerDown={onHandleDown}
          onPointerMove={onHandleMove}
          onPointerUp={onHandleUp}
          onPointerCancel={onHandleUp}
          data-testid={`${id}-handle`}
        >
          <Icon name="grip" />
        </span>
      )}
      <SeatShapeIcon shape={color.shape} color={color.hex} size={24} />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="text-xs text-ink-muted">{t('lobby.seatN', { n })}</span>
        <span className="truncate font-semibold" data-testid={`${id}-name`}>
          {holder === undefined && seat.name === '' ? t('lobby.free') : name}
          {mine && <span className="ml-2 text-sm text-accent">{t('lobby.you')}</span>}
        </span>
        {seat.commander !== '' && (
          <span className="truncate text-sm text-ink-muted" data-testid={`${id}-commander`}>
            {seat.commander}
          </span>
        )}
      </div>
      {first && (
        <span
          className="rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-accent-ink"
          data-testid={`${id}-first-badge`}
        >
          {t('lobby.goesFirst')}
        </span>
      )}
      {canClaim && (
        <button
          type="button"
          className={smallButton}
          onClick={() => room().request({ op: 'claim', seat: seat.key })}
          data-testid={`${id}-claim`}
        >
          {t('lobby.sitHere')}
        </button>
      )}
      {mine && (
        <button
          type="button"
          className={smallButton}
          onClick={() => room().request({ op: 'claim', seat: null })}
          data-testid={`${id}-leave`}
        >
          {t('lobby.leaveSeat')}
        </button>
      )}
      {isHost && (
        <div className="flex gap-1">
          <button
            type="button"
            className={smallButton}
            disabled={first}
            onClick={() => room().setFirst(n)}
            aria-label={t('lobby.makeFirst', { name })}
            data-testid={`${id}-first`}
          >
            <Icon name="flag" />
          </button>
          <button
            type="button"
            className={smallButton}
            disabled={n === 1}
            onClick={() => room().moveSeat(seat.key, n - 2)}
            aria-label={t('lobby.moveUp', { name })}
            data-testid={`${id}-up`}
          >
            <Icon name="up" />
          </button>
          <button
            type="button"
            className={smallButton}
            disabled={n === count}
            onClick={() => room().moveSeat(seat.key, n)}
            aria-label={t('lobby.moveDown', { name })}
            data-testid={`${id}-down`}
          >
            <Icon name="down" />
          </button>
        </div>
      )}
    </li>
  );
}

function HostSettings({ meta }: { meta: RoomMeta }) {
  const t = useT();
  const room = useRoom.getState;
  const count = meta.seats.length;
  const first = meta.first;
  const firstSeatName = first === null ? '' : (meta.seats[first - 1]?.name ?? '');
  const firstName =
    first === null
      ? null
      : firstSeatName === ''
        ? t('seat.defaultName', { n: first })
        : firstSeatName;
  return (
    <section className={`${cardClass} flex flex-col gap-4`} aria-labelledby="lobby-settings">
      <h2 id="lobby-settings" className="text-seat font-semibold">
        {t('lobby.settings')}
      </h2>
      <div className="flex items-center gap-3">
        <span className="flex-1">{t('lobby.players')}</span>
        <button
          type="button"
          className={smallButton}
          disabled={count <= MIN_SEATS}
          onClick={() => room().setSeatCount(count - 1)}
          aria-label={t('lobby.fewerSeats')}
          data-testid="lobby-seat-count-minus"
        >
          <Icon name="minus" />
        </button>
        <output
          className="w-8 text-center text-xl font-bold tabular-nums"
          data-testid="lobby-seat-count"
        >
          {count}
        </output>
        <button
          type="button"
          className={smallButton}
          disabled={count >= MAX_SEATS}
          onClick={() => room().setSeatCount(count + 1)}
          aria-label={t('lobby.moreSeats')}
          data-testid="lobby-seat-count-plus"
        >
          <Icon name="plus" />
        </button>
      </div>
      <div role="radiogroup" aria-label={t('setup.startingLife')} className="flex gap-2">
        {STARTING_LIFE_PRESETS.map((life) => (
          <button
            key={life}
            type="button"
            role="radio"
            aria-checked={meta.startingLife === life}
            className={choice}
            onClick={() => room().setStartingLife(life)}
            data-testid={`lobby-life-${life}`}
          >
            {life}
          </button>
        ))}
      </div>
      <div role="radiogroup" aria-label={t('lobby.permissions')} className="flex flex-col gap-2">
        <span className="text-sm text-ink-muted">{t('lobby.permissions')}</span>
        <div className="flex gap-2">
          {(['ownSeat', 'trusted'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={meta.mode === mode}
              className={choice}
              onClick={() => room().setMode(mode)}
              data-testid={`lobby-mode-${mode}`}
            >
              {t(mode === 'ownSeat' ? 'lobby.modeOwnSeat' : 'lobby.modeTrusted')}
            </button>
          ))}
        </div>
        <p className="text-sm text-ink-muted">
          {t(meta.mode === 'ownSeat' ? 'lobby.modeOwnSeatHint' : 'lobby.modeTrustedHint')}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={buttonClass.secondary}
          onClick={() => room().pickFirst()}
          data-testid="lobby-pick-first"
        >
          <Icon name="dice" />
          {t('lobby.pickFirst')}
        </button>
        <span className="flex-1" role="status" data-testid="lobby-first">
          {firstName === null ? t('lobby.firstNone') : t('lobby.firstIs', { name: firstName })}
        </span>
      </div>
      <LockToggle locked={meta.locked} />
    </section>
  );
}

export function LockToggle({ locked }: { locked: boolean }) {
  const t = useT();
  return (
    <button
      type="button"
      aria-pressed={locked}
      className={`${buttonClass.secondary} justify-start`}
      onClick={() => useRoom.getState().setLocked(!locked)}
      data-testid="room-lock"
      data-locked={locked}
    >
      <Icon name={locked ? 'lock' : 'unlock'} />
      {t(locked ? 'lobby.locked' : 'lobby.unlocked')}
    </button>
  );
}

/** Every device in the room, with a connected dot; the host can remove devices. */
export function Devices({ meta }: { meta: RoomMeta }) {
  const t = useT();
  const isHost = useRoom((s) => s.isHost);
  const connected = useRoom((s) => s.connected);
  const deviceId = useRoom((s) => s.deviceId);
  const [asking, setAsking] = useState<string | null>(null);
  return (
    <section className={`${cardClass} flex flex-col gap-2`} aria-labelledby="lobby-devices">
      <h2 id="lobby-devices" className="text-seat font-semibold">
        {t('lobby.devices')}
      </h2>
      <ul className="flex flex-col gap-1" data-testid="lobby-devices">
        {meta.devices.map((d) => {
          const seatIndex = meta.seats.findIndex((s) => s.key === d.seat);
          const online = connected.has(d.id);
          return (
            <li
              key={d.id}
              className="flex flex-wrap items-center gap-2 rounded-xl px-2 py-1"
              data-testid="lobby-device"
              data-id={d.id}
              data-role={d.role}
              data-connected={online}
            >
              <span
                className={`inline-block size-3 rounded-full ${online ? 'bg-success' : 'bg-line'}`}
                role="img"
                aria-label={t(online ? 'lobby.online' : 'lobby.offline')}
              />
              <Icon name={d.role === 'display' ? 'tv' : 'phone'} width="1.2em" height="1.2em" />
              <span className="flex-1 truncate" data-testid="lobby-device-name">
                {d.name === '' ? t('lobby.unnamed') : d.name}
                {d.id === meta.hostId && (
                  <span className="ml-2 text-xs text-accent">{t('lobby.host')}</span>
                )}
                {d.id === deviceId && (
                  <span className="ml-2 text-xs text-ink-muted">{t('lobby.you')}</span>
                )}
                {seatIndex !== -1 && (
                  <span className="ml-2 text-xs text-ink-muted">
                    {t('lobby.seatN', { n: seatIndex + 1 })}
                  </span>
                )}
              </span>
              {isHost && d.id !== meta.hostId && asking !== d.id && (
                <button
                  type="button"
                  className={smallButton}
                  onClick={() => setAsking(d.id)}
                  data-testid="lobby-device-kick"
                >
                  {t('lobby.kick')}
                </button>
              )}
              {asking === d.id && (
                <span className="flex gap-1">
                  <button
                    type="button"
                    className={smallButton}
                    onClick={() => setAsking(null)}
                    data-testid="lobby-device-kick-cancel"
                  >
                    {t('lobby.kickCancel')}
                  </button>
                  <button
                    type="button"
                    className={`${smallButton} bg-danger text-canvas`}
                    onClick={() => {
                      useRoom.getState().kick(d.id);
                      setAsking(null);
                    }}
                    data-testid="lobby-device-kick-confirm"
                  >
                    {t('lobby.kickConfirm', { name: d.name === '' ? t('lobby.unnamed') : d.name })}
                  </button>
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Rejoins the room in the other role (a phone becomes a display, or back). */
function RoleSwitch({ role, room }: { role: 'player' | 'display'; room: string }) {
  const t = useT();
  const next = role === 'player' ? 'display' : 'player';
  return (
    <Link
      to={pathFor({ name: 'room', room, display: next === 'display' })}
      replace
      className={buttonClass.ghost}
      data-testid={`lobby-role-${next}`}
    >
      <Icon name={next === 'display' ? 'tv' : 'phone'} />
      {t(next === 'display' ? 'lobby.useAsDisplay' : 'lobby.useAsPlayer')}
    </Link>
  );
}
