import { useT } from '../../i18n';
import { AppShell } from '../components/AppShell';
import { buttonClass, cardClass } from '../components/styles';
import { Link } from '../router';

export function NotFoundScreen() {
  const t = useT();
  return (
    <AppShell title={t('notFound.title')}>
      <section
        className={`${cardClass} flex flex-col items-center gap-4 text-center`}
        data-testid="not-found-screen"
      >
        <p className="text-ink-muted">{t('notFound.body')}</p>
        <Link to="/" className={buttonClass.primary} data-testid="not-found-home">
          {t('notFound.home')}
        </Link>
      </section>
    </AppShell>
  );
}
