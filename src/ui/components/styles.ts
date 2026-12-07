/** Shared Tailwind class sets, so buttons look and size the same everywhere (≥ 44px targets). */

const base =
  'inline-flex min-h-tap min-w-tap items-center justify-center gap-2 rounded-2xl px-5 font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50';

export const buttonClass = {
  primary: `${base} bg-accent text-accent-ink hover:brightness-110 text-lg py-3`,
  secondary: `${base} bg-raised text-ink hover:bg-line py-3`,
  ghost: `${base} text-ink hover:bg-raised`,
  danger: `${base} bg-danger text-canvas hover:brightness-110 py-3`,
  icon: 'inline-flex min-h-tap min-w-tap items-center justify-center rounded-full text-ink hover:bg-raised',
} as const;

export const inputClass =
  'min-h-tap w-full rounded-xl border border-line bg-canvas px-4 py-2 text-ink placeholder:text-ink-muted focus:border-accent';

export const cardClass = 'rounded-seat border border-line bg-surface p-5';
