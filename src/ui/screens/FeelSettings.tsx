import type { Threshold } from '../../core/rules/danger';
import { LETHAL_COMMANDER_DAMAGE, LETHAL_POISON } from '../../core/rules/knockout';
import { useT } from '../../i18n';
import { useSettings } from '../../store/settings';
import { useReducedMotion } from '../anim/useCalm';
import { Stepper } from '../board/Stepper';
import { buttonClass, cardClass } from '../components/styles';

function Toggle({
  label,
  help,
  checked,
  onChange,
  testId,
}: {
  label: string;
  help: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  testId: string;
}) {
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
        <span className="block font-semibold">{label}</span>
        <span className="block text-sm text-ink-muted">{help}</span>
      </span>
    </label>
  );
}

type Level = 'warning' | 'critical';

/** Life share in percent, rounded to one decimal (12.5 %). */
const pct = (share: number) => Math.round(share * 1000) / 10;

function DangerSettings() {
  const t = useT();
  const danger = useSettings((s) => s.danger);
  const setDanger = useSettings((s) => s.setDanger);
  const change = (level: Level, patch: Partial<Threshold>) =>
    setDanger({ ...danger, [level]: { ...danger[level], ...patch } });
  const { warning: w, critical: c } = danger;
  return (
    <div className="flex flex-col gap-3" data-testid="settings-danger">
      <h3 className="font-semibold">{t('settings.danger')}</h3>
      <p className="text-sm text-ink-muted">{t('settings.dangerHelp')}</p>
      {(['warning', 'critical'] as const).map((level) => {
        const v = danger[level];
        const warn = level === 'warning';
        const label = (key: 'life' | 'commander' | 'poison') =>
          `${t(`settings.danger.${level}`)}: ${t(`settings.danger.${key}`)}`;
        return (
          <fieldset key={level} className="flex min-w-0 flex-col gap-2">
            <legend className="mb-1 text-sm font-semibold">{t(`settings.danger.${level}`)}</legend>
            <Stepper
              label={t('settings.danger.life')}
              labelText={label('life')}
              value={pct(v.lifeShare)}
              step={5}
              min={warn ? pct(c.lifeShare) : 1}
              max={warn ? 100 : pct(w.lifeShare)}
              onChange={(d) => change(level, { lifeShare: (pct(v.lifeShare) + d) / 100 })}
              testId={`settings-danger-${level}-life`}
            />
            <Stepper
              label={t('settings.danger.commander')}
              labelText={label('commander')}
              value={v.commander}
              min={warn ? 1 : w.commander}
              max={warn ? c.commander : LETHAL_COMMANDER_DAMAGE}
              onChange={(d) => change(level, { commander: v.commander + d })}
              testId={`settings-danger-${level}-commander`}
            />
            <Stepper
              label={t('settings.danger.poison')}
              labelText={label('poison')}
              value={v.poison}
              min={warn ? 1 : w.poison}
              max={warn ? c.poison : LETHAL_POISON}
              onChange={(d) => change(level, { poison: v.poison + d })}
              testId={`settings-danger-${level}-poison`}
            />
          </fieldset>
        );
      })}
      <button
        type="button"
        className={`${buttonClass.secondary} self-start`}
        onClick={() => setDanger(null)}
        data-testid="settings-danger-reset"
      >
        {t('settings.danger.reset')}
      </button>
    </div>
  );
}

/** Settings → Feel: Calm mode, sound, vibration and the danger thresholds. */
export function FeelSettings() {
  const t = useT();
  const s = useSettings();
  const reduced = useReducedMotion();
  return (
    <section className={`${cardClass} flex flex-col gap-3`} data-testid="settings-feel">
      <h2 className="text-seat font-semibold">{t('settings.feel')}</h2>
      <Toggle
        label={t('settings.calm')}
        help={t('settings.calmHelp')}
        checked={s.calm}
        onChange={s.setCalm}
        testId="settings-calm"
      />
      {reduced && (
        <p className="text-sm text-ink-muted" data-testid="settings-reduced-motion">
          {t('settings.reducedMotion')}
        </p>
      )}
      <Toggle
        label={t('settings.sound')}
        help={t('settings.soundHelp')}
        checked={s.sound}
        onChange={s.setSound}
        testId="settings-sound"
      />
      <Toggle
        label={t('settings.vibration')}
        help={t('settings.vibrationHelp')}
        checked={s.vibration}
        onChange={s.setVibration}
        testId="settings-vibration"
      />
      <DangerSettings />
    </section>
  );
}
