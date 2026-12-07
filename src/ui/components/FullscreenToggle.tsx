import { useT } from '../../i18n';
import { useFullscreen } from '../platform/useFullscreen';
import { Icon } from './Icon';
import { buttonClass } from './styles';

/** Enter/leave fullscreen. Hidden where the Fullscreen API is missing (iPhone Safari). */
export function FullscreenToggle() {
  const t = useT();
  const { supported, active, toggle } = useFullscreen();
  if (!supported) return null;
  const label = active ? t('fullscreen.exit') : t('fullscreen.enter');
  return (
    <button
      type="button"
      className={buttonClass.icon}
      onClick={toggle}
      aria-label={label}
      title={label}
      aria-pressed={active}
      data-testid="fullscreen-toggle"
    >
      <Icon name={active ? 'collapse' : 'expand'} />
    </button>
  );
}
