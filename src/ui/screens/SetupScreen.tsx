import { useEffect, useId, useState } from 'react';
import {
  DEFAULT_SEAT_COUNT,
  DEFAULT_STARTING_LIFE,
  STARTING_LIFE_PRESETS,
  assignColor,
  commandersFromForm,
  defaultColors,
  parseStartingLife,
  type GameSetup,
  type StartingLifeError,
} from '../../core/game/setup';
import {
  MAX_COMMANDER_NAME_LENGTH,
  MAX_NAME_LENGTH,
  MAX_SEATS,
  MIN_SEATS,
  type SeatColorId,
} from '../../core/game/types';
import type { RosterRow } from '../../data/db';
import { useT, type MessageKey } from '../../i18n';
import { useGame } from '../../store/game';
import { useRoster } from '../../store/roster';
import { AppShell } from '../components/AppShell';
import { Icon } from '../components/Icon';
import { SeatShapeIcon } from '../components/SeatShapeIcon';
import { buttonClass, cardClass, inputClass } from '../components/styles';
import { navigate } from '../router';
import { colorLabelKey, seatColor } from '../board/seatText';
import { seatColorVar } from '../theme/seats';
import { ColorPicker } from '../setup/ColorPicker';
import { RosterDialog } from '../setup/RosterDialog';

type SeatDraft = {
  name: string;
  color: SeatColorId;
  rosterId: string | null;
  /** Commander and partner/background names (Scryfall search arrives in P5). */
  commanders: [string, string];
  partner: boolean;
};
type LifeChoice = number | 'custom';

const LIFE_ERRORS: Record<StartingLifeError, MessageKey> = {
  empty: 'setup.lifeError.empty',
  notNumber: 'setup.lifeError.notNumber',
  tooLow: 'setup.lifeError.tooLow',
  tooHigh: 'setup.lifeError.tooHigh',
};

const segment =
  'inline-flex min-h-tap min-w-tap items-center justify-center rounded-xl border-2 border-line bg-raised px-3 font-semibold tabular-nums aria-checked:border-accent aria-checked:bg-accent aria-checked:text-accent-ink';

/** New game: player count, starting life, and a name, colour (and friend) per seat. */
export function SetupScreen() {
  const t = useT();
  const customId = useId();
  const errorId = useId();
  const status = useGame((s) => s.status);
  const load = useGame((s) => s.load);
  const inProgress = useGame((s) => s.status === 'ready' && s.game.phase === 'playing');
  const startGame = useGame((s) => s.startGame);
  const friends = useRoster((s) => s.friends);

  const [count, setCount] = useState(DEFAULT_SEAT_COUNT);
  const [lifeChoice, setLifeChoice] = useState<LifeChoice>(DEFAULT_STARTING_LIFE);
  const [customLife, setCustomLife] = useState('');
  const [seats, setSeats] = useState<SeatDraft[]>(() =>
    defaultColors(MAX_SEATS).map((color) => ({
      name: '',
      color,
      rosterId: null,
      commanders: ['', ''],
      partner: false,
    })),
  );
  const [palette, setPalette] = useState<number | null>(null);
  const [roster, setRoster] = useState<{ pickFor: number | null } | null>(null);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    if (status === 'idle') void load();
  }, [status, load]);

  const parsed = lifeChoice === 'custom' ? parseStartingLife(customLife) : null;
  const lifeError = parsed !== null && !parsed.ok ? t(LIFE_ERRORS[parsed.error]) : null;
  const startingLife = lifeChoice === 'custom' ? (parsed?.ok ? parsed.value : null) : lifeChoice;

  const setSeat = (index: number, change: Partial<SeatDraft>) =>
    setSeats((all) => all.map((s, i) => (i === index ? { ...s, ...change } : s)));

  const setColor = (index: number, color: SeatColorId) =>
    setSeats((all) => {
      const colors = assignColor(
        all.map((s) => s.color),
        index,
        color,
      );
      return all.map((s, i) => ({ ...s, color: colors[i] as SeatColorId }));
    });

  const pickFriend = (index: number, friend: RosterRow) => {
    setSeat(index, { name: friend.name, rosterId: friend.id });
    if (friend.color !== null) setColor(index, friend.color);
    setRoster(null);
  };

  const start = async () => {
    if (startingLife === null || starting) return;
    setStarting(true);
    const known = new Set(friends.map((f) => f.id));
    const setup: GameSetup = {
      startingLife,
      seats: seats.slice(0, count).map((s) => ({
        name: s.name,
        color: s.color,
        ...(s.rosterId !== null && known.has(s.rosterId) ? { rosterId: s.rosterId } : {}),
        commanders: commandersFromForm(s.commanders, s.partner),
      })),
    };
    await startGame(setup);
    navigate('/game', { replace: true });
  };

  const seatedIds = (except: number | null) =>
    seats
      .slice(0, count)
      .flatMap((s, i) => (i !== except && s.rosterId !== null ? [s.rosterId] : []));

  return (
    <AppShell title={t('setup.title')}>
      <div className="flex flex-col gap-5 pb-24" data-testid="setup-screen">
        {inProgress && (
          <p
            className="rounded-xl border border-warning/50 bg-warning/10 px-4 py-3 text-sm"
            data-testid="setup-replace-warning"
          >
            {t('setup.replaceWarning')}
          </p>
        )}

        <section className={cardClass} aria-labelledby={`${customId}-players`}>
          <h2 id={`${customId}-players`} className="mb-3 text-seat font-semibold">
            {t('setup.players')}
          </h2>
          <div
            role="radiogroup"
            aria-labelledby={`${customId}-players`}
            className="grid grid-cols-4 gap-2 sm:grid-cols-8"
          >
            {Array.from({ length: MAX_SEATS - MIN_SEATS + 1 }, (_, i) => i + MIN_SEATS).map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={count === n}
                aria-label={t('setup.playerCount', { count: n })}
                className={segment}
                onClick={() => setCount(n)}
                data-testid={`setup-count-${n}`}
              >
                {n}
              </button>
            ))}
          </div>
        </section>

        <section className={cardClass} aria-labelledby={`${customId}-life`}>
          <h2 id={`${customId}-life`} className="mb-3 text-seat font-semibold">
            {t('setup.startingLife')}
          </h2>
          <div
            role="radiogroup"
            aria-labelledby={`${customId}-life`}
            className="grid grid-cols-4 gap-2"
          >
            {STARTING_LIFE_PRESETS.map((life) => (
              <button
                key={life}
                type="button"
                role="radio"
                aria-checked={lifeChoice === life}
                className={segment}
                onClick={() => setLifeChoice(life)}
                data-testid={`setup-life-${life}`}
              >
                {life}
              </button>
            ))}
            <button
              type="button"
              role="radio"
              aria-checked={lifeChoice === 'custom'}
              className={segment}
              onClick={() => setLifeChoice('custom')}
              data-testid="setup-life-custom"
            >
              {t('setup.lifeCustom')}
            </button>
          </div>
          {lifeChoice === 'custom' && (
            <div className="mt-3 flex flex-col gap-1">
              <label htmlFor={customId} className="text-sm text-ink-muted">
                {t('setup.lifeCustomLabel')}
              </label>
              <input
                id={customId}
                className={`${inputClass} text-xl tabular-nums`}
                inputMode="numeric"
                autoComplete="off"
                enterKeyHint="done"
                autoFocus
                value={customLife}
                onChange={(e) => setCustomLife(e.target.value)}
                aria-invalid={lifeError !== null}
                aria-describedby={lifeError === null ? undefined : errorId}
                data-testid="setup-life-custom-input"
              />
              {lifeError !== null && (
                <p id={errorId} className="text-sm text-danger" data-testid="setup-life-error">
                  {lifeError}
                </p>
              )}
            </div>
          )}
        </section>

        <section className={cardClass} aria-labelledby={`${customId}-seats`}>
          <div className="mb-3 flex items-center gap-2">
            <h2 id={`${customId}-seats`} className="flex-1 text-seat font-semibold">
              {t('setup.seats')}
            </h2>
            <button
              type="button"
              className={buttonClass.secondary}
              onClick={() => setRoster({ pickFor: null })}
              data-testid="setup-friends"
            >
              <Icon name="users" />
              {t('setup.manageFriends')}
            </button>
          </div>
          <ol className="flex flex-col gap-3">
            {seats.slice(0, count).map((seat, i) => {
              const n = i + 1;
              const color = seatColor(seat.color);
              const colorName = t(colorLabelKey(seat.color));
              return (
                <li key={n} className="flex flex-col gap-2" data-testid={`setup-seat-${n}`}>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      className="inline-flex size-11 shrink-0 items-center justify-center rounded-full border-2 bg-raised"
                      style={{ borderColor: seatColorVar(color.index) }}
                      aria-label={t('setup.seatColor', { n, color: colorName })}
                      aria-expanded={palette === n}
                      onClick={() => setPalette(palette === n ? null : n)}
                      data-testid={`setup-seat-${n}-color`}
                      data-color={seat.color}
                    >
                      <SeatShapeIcon
                        shape={color.shape}
                        color={seatColorVar(color.index)}
                        size={24}
                      />
                    </button>
                    <input
                      className={inputClass}
                      value={seat.name}
                      maxLength={MAX_NAME_LENGTH}
                      placeholder={t('seat.defaultName', { n })}
                      aria-label={t('setup.seatName', { n })}
                      autoComplete="off"
                      onChange={(e) => setSeat(i, { name: e.target.value, rosterId: null })}
                      data-testid={`setup-seat-${n}-name`}
                    />
                    {seat.rosterId !== null && (
                      <span
                        className="rounded-full bg-raised px-2 py-1 text-xs text-ink-muted"
                        data-testid={`setup-seat-${n}-friend`}
                      >
                        {t('setup.friendLinked')}
                      </span>
                    )}
                    <button
                      type="button"
                      className={buttonClass.icon}
                      aria-label={t('setup.pickFriend', { n })}
                      onClick={() => setRoster({ pickFor: n })}
                      data-testid={`setup-seat-${n}-pick`}
                    >
                      <Icon name="users" />
                    </button>
                  </div>
                  <div className="flex items-center gap-2 pl-[3.25rem]">
                    <input
                      className={inputClass}
                      value={seat.commanders[0]}
                      maxLength={MAX_COMMANDER_NAME_LENGTH}
                      placeholder={t('setup.commanderPlaceholder')}
                      aria-label={t('setup.commander', { n })}
                      autoComplete="off"
                      onChange={(e) =>
                        setSeat(i, { commanders: [e.target.value, seat.commanders[1]] })
                      }
                      data-testid={`setup-seat-${n}-commander`}
                    />
                    {!seat.partner && (
                      <button
                        type="button"
                        className={`${buttonClass.ghost} shrink-0 px-3 text-sm`}
                        aria-label={`${t('setup.partnerAdd')} · ${t('setup.partnerAddLabel', { n })}`}
                        onClick={() => setSeat(i, { partner: true })}
                        data-testid={`setup-seat-${n}-partner-add`}
                      >
                        <Icon name="plus" />
                        <span className="hidden sm:inline">{t('setup.partnerAdd')}</span>
                      </button>
                    )}
                  </div>
                  {seat.partner && (
                    <div className="flex items-center gap-2 pl-[3.25rem]">
                      <input
                        className={inputClass}
                        value={seat.commanders[1]}
                        maxLength={MAX_COMMANDER_NAME_LENGTH}
                        placeholder={t('setup.partnerPlaceholder')}
                        aria-label={t('setup.partner', { n })}
                        autoComplete="off"
                        onChange={(e) =>
                          setSeat(i, { commanders: [seat.commanders[0], e.target.value] })
                        }
                        data-testid={`setup-seat-${n}-partner`}
                      />
                      <button
                        type="button"
                        className={buttonClass.icon}
                        aria-label={t('setup.partnerRemove', { n })}
                        onClick={() =>
                          setSeat(i, { partner: false, commanders: [seat.commanders[0], ''] })
                        }
                        data-testid={`setup-seat-${n}-partner-remove`}
                      >
                        <Icon name="close" />
                      </button>
                    </div>
                  )}
                  {palette === n && (
                    <ColorPicker
                      value={seat.color}
                      onChange={(c) => {
                        if (c !== null) setColor(i, c);
                        setPalette(null);
                      }}
                      label={t('setup.seatColor', { n, color: colorName })}
                      testIdPrefix={`setup-seat-${n}-`}
                    />
                  )}
                </li>
              );
            })}
          </ol>
        </section>

        <button
          type="button"
          className={buttonClass.primary}
          disabled={startingLife === null || starting}
          onClick={() => void start()}
          data-testid="setup-start"
        >
          {t('setup.start')}
        </button>
      </div>

      {roster !== null && (
        <RosterDialog
          pickFor={roster.pickFor}
          seatedIds={seatedIds(roster.pickFor === null ? null : roster.pickFor - 1)}
          onPick={(friend) => {
            if (roster.pickFor !== null) pickFriend(roster.pickFor - 1, friend);
          }}
          onChanged={(friend) =>
            setSeats((all) =>
              all.map((s) => (s.rosterId === friend.id ? { ...s, name: friend.name } : s)),
            )
          }
          onRemoved={(id) =>
            setSeats((all) => all.map((s) => (s.rosterId === id ? { ...s, rosterId: null } : s)))
          }
          onClose={() => setRoster(null)}
        />
      )}
    </AppShell>
  );
}
