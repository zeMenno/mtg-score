import { useId, useState, type ChangeEvent } from 'react';
import { useT } from '../../i18n';
import { parseRelayInput } from '../../net/relays';
import { THEMES, isTheme, useSettings, type LanguagePreference } from '../../store/settings';
import { isLocale } from '../../i18n/translate';
import { AppShell } from '../components/AppShell';
import { buttonClass, cardClass, inputClass } from '../components/styles';
import { AutoConfirmToggle } from '../board/TablePanel';
import { FeelSettings } from './FeelSettings';

const LANGUAGE_OPTIONS = ['auto', 'en', 'nl'] as const satisfies readonly LanguagePreference[];

function RelaySettings() {
  const t = useT();
  const id = useId();
  const relays = useSettings((s) => s.relays);
  const setRelays = useSettings((s) => s.setRelays);
  const [text, setText] = useState(() => relays.join('\n'));
  const [status, setStatus] = useState<{ kind: 'saved' } | { kind: 'invalid'; url: string } | null>(
    null,
  );

  const save = () => {
    const result = parseRelayInput(text);
    if (!result.ok) {
      setStatus({ kind: 'invalid', url: result.invalid });
      return;
    }
    setRelays(result.relays);
    setText(result.relays.join('\n'));
    setStatus({ kind: 'saved' });
  };

  const reset = () => {
    setRelays([]);
    setText('');
    setStatus({ kind: 'saved' });
  };

  return (
    <section className={`${cardClass} flex flex-col gap-3`}>
      <label htmlFor={id} className="text-seat font-semibold">
        {t('settings.relays')}
      </label>
      <p id={`${id}-help`} className="text-sm text-ink-muted">
        {t('settings.relays.help')}
      </p>
      <textarea
        id={id}
        className={`${inputClass} min-h-28 font-mono text-sm`}
        aria-describedby={`${id}-help ${id}-status`}
        aria-invalid={status?.kind === 'invalid' ? true : undefined}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        placeholder="wss://relay.example.com"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setStatus(null);
        }}
        data-testid="settings-relays"
      />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={buttonClass.primary}
          onClick={save}
          data-testid="settings-relays-save"
        >
          {t('settings.relays.save')}
        </button>
        <button
          type="button"
          className={buttonClass.secondary}
          onClick={reset}
          data-testid="settings-relays-reset"
        >
          {t('settings.relays.reset')}
        </button>
      </div>
      <div id={`${id}-status`} aria-live="polite" className="text-sm">
        {status?.kind === 'invalid' && (
          <p className="text-danger" data-testid="settings-relays-error">
            {t('settings.relays.invalid', { url: status.url })}
          </p>
        )}
        {status?.kind === 'saved' && (
          <p className="text-success" data-testid="settings-relays-saved">
            {t('settings.relays.saved')}
          </p>
        )}
        <p className="text-ink-muted" data-testid="settings-relays-summary">
          {relays.length > 0
            ? t('settings.relays.count', { count: relays.length })
            : t('settings.relays.default')}
        </p>
      </div>
    </section>
  );
}

export function SettingsScreen() {
  const t = useT();
  const id = useId();
  const language = useSettings((s) => s.language);
  const theme = useSettings((s) => s.theme);
  const setLanguage = useSettings((s) => s.setLanguage);
  const setTheme = useSettings((s) => s.setTheme);
  const autoConfirm = useSettings((s) => s.autoConfirm);
  const setAutoConfirm = useSettings((s) => s.setAutoConfirm);

  const onLanguage = (e: ChangeEvent<HTMLSelectElement>) => {
    const value = e.target.value;
    setLanguage(isLocale(value) ? value : 'auto');
  };
  const onTheme = (e: ChangeEvent<HTMLSelectElement>) => {
    if (isTheme(e.target.value)) setTheme(e.target.value);
  };

  return (
    <AppShell title={t('settings.title')} showSettings={false}>
      <div data-testid="settings-screen" className="flex flex-col gap-5">
        <section className={`${cardClass} flex flex-col gap-4`}>
          <div className="flex flex-col gap-2">
            <label htmlFor={`${id}-lang`} className="text-seat font-semibold">
              {t('settings.language')}
            </label>
            <select
              id={`${id}-lang`}
              className={inputClass}
              value={language}
              onChange={onLanguage}
              data-testid="settings-language"
            >
              {LANGUAGE_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {t(`settings.language.${option}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor={`${id}-theme`} className="text-seat font-semibold">
              {t('settings.theme')}
            </label>
            <select
              id={`${id}-theme`}
              className={inputClass}
              value={theme}
              onChange={onTheme}
              data-testid="settings-theme"
            >
              {THEMES.map((option) => (
                <option key={option} value={option}>
                  {t(`settings.theme.${option}`)}
                </option>
              ))}
            </select>
          </div>
        </section>

        <RelaySettings />

        <section className={`${cardClass} flex flex-col gap-3`}>
          <h2 className="text-seat font-semibold">{t('settings.autoConfirm')}</h2>
          <AutoConfirmToggle
            checked={autoConfirm}
            onChange={setAutoConfirm}
            testId="settings-autoconfirm"
          />
        </section>
        <FeelSettings />
        <section className={cardClass}>
          <h2 className="text-seat font-semibold">{t('settings.about')}</h2>
          <p className="text-sm text-ink-muted" data-testid="app-version">
            {t('settings.version', { version: __APP_VERSION__ })}
          </p>
        </section>
      </div>
    </AppShell>
  );
}
