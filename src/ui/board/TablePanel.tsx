import { dayNightDraft, seatTokenDraft } from '../../core/game/drafts';
import { isAlive } from '../../core/game/state';
import { TABLE_ACTOR, type SeatId, type SeatToken } from '../../core/game/types';
import { useT } from '../../i18n';
import { useGame } from '../../store/game';
import { useSettings } from '../../store/settings';
import { Dialog } from '../components/Dialog';
import { Icon } from '../components/Icon';
import { buttonClass } from '../components/styles';
import { seatName } from './seatText';

const option =
  'flex min-h-tap cursor-pointer items-center gap-3 rounded-xl bg-raised px-3 has-[:checked]:outline-2 has-[:checked]:outline-accent';

/** Table-wide things: day/night, who holds the Monarch and the Initiative, auto-confirm. */
export function TablePanel({ onClose }: { onClose: () => void }) {
  const t = useT();
  const game = useGame((s) => s.game);
  const apply = useGame((s) => s.apply);
  const autoConfirm = useSettings((s) => s.autoConfirm);
  const setAutoConfirm = useSettings((s) => s.setAutoConfirm);

  const holder = (token: SeatToken) => {
    const choices: { id: SeatId | null; label: string }[] = [
      ...game.seats.filter(isAlive).map((s) => ({ id: s.id, label: seatName(s, t) })),
      { id: null, label: t('tokens.nobody') },
    ];
    return (
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 font-semibold">
          {t('table.holder', { token: t(`tokens.${token}`) })}
        </legend>
        {choices.map((c) => (
          <label key={c.id ?? 'none'} className={option}>
            <input
              type="radio"
              name={token}
              className="size-5 accent-[var(--color-accent)]"
              checked={game[token] === c.id}
              onChange={() => apply([seatTokenDraft(game, token, c.id, TABLE_ACTOR)])}
              data-testid={`table-${token}-${c.id ?? 'none'}`}
            />
            {c.label}
          </label>
        ))}
      </fieldset>
    );
  };

  return (
    <Dialog
      title={t('table.title')}
      onClose={onClose}
      closeLabel={t('panel.close')}
      testId="table-panel"
      closeTestId="table-close"
    >
      <div className="flex flex-col gap-5">
        <section className="flex flex-col gap-2">
          <h3 className="font-semibold">{t('table.dayNight')}</h3>
          <p
            className="flex items-center gap-2"
            data-testid="table-daynight-status"
            data-state={game.dayNight ?? 'none'}
          >
            {game.dayNight !== null && <Icon name={game.dayNight === 'day' ? 'sun' : 'moon'} />}
            {game.dayNight === null
              ? t('table.neither')
              : t(game.dayNight === 'day' ? 'board.day' : 'board.night')}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              className={buttonClass.secondary}
              disabled={game.dayNight === 'day'}
              onClick={() => apply([dayNightDraft(game, 'day', TABLE_ACTOR)])}
              data-testid="table-day"
            >
              <Icon name="sun" />
              {t('table.makeDay')}
            </button>
            <button
              type="button"
              className={buttonClass.secondary}
              disabled={game.dayNight === 'night'}
              onClick={() => apply([dayNightDraft(game, 'night', TABLE_ACTOR)])}
              data-testid="table-night"
            >
              <Icon name="moon" />
              {t('table.makeNight')}
            </button>
          </div>
        </section>
        {holder('monarch')}
        {holder('initiative')}
        <AutoConfirmToggle
          checked={autoConfirm}
          onChange={setAutoConfirm}
          testId="table-autoconfirm"
        />
      </div>
    </Dialog>
  );
}

export function AutoConfirmToggle({
  checked,
  onChange,
  testId,
}: {
  checked: boolean;
  onChange: (on: boolean) => void;
  testId: string;
}) {
  const t = useT();
  return (
    <label className="flex min-h-tap cursor-pointer items-start gap-3 rounded-xl bg-raised px-3 py-2">
      <input
        type="checkbox"
        className="mt-1 size-5 accent-[var(--color-accent)]"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        data-testid={testId}
      />
      <span>
        <span className="block font-semibold">{t('table.autoConfirm')}</span>
        <span className="block text-sm text-ink-muted">{t('table.autoConfirmHelp')}</span>
      </span>
    </label>
  );
}
