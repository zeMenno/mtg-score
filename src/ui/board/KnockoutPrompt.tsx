import type { SeatState } from '../../core/game/state';
import type { EndSuggestion, KnockoutSuggestion, Suggestion } from '../../core/rules/knockout';
import { useT, type TFunction } from '../../i18n';
import { Icon } from '../components/Icon';
import { commanderOf } from './commanderText';
import { nameOf } from './seatText';
import { useConfirmCountdown } from './useConfirmCountdown';

function reasonText(s: KnockoutSuggestion, seats: readonly SeatState[], t: TFunction): string {
  const first = s.conditions[0];
  switch (first?.cause) {
    case 'commander':
      return t('ko.reasonCommander', {
        damage: first.value,
        source: commanderOf(seats, first.fromSeat, first.commanderIdx, t),
      });
    case 'poison':
      return t('ko.reasonPoison', { count: first.value });
    default:
      return t('ko.reasonLife', { life: first?.value ?? 0 });
  }
}

type PromptProps<S extends Suggestion> = {
  suggestion: S;
  seats: readonly SeatState[];
  autoConfirm: boolean;
  onConfirm: () => void;
  onDismiss: () => void;
};

const promptButton =
  'inline-flex min-h-tap min-w-tap items-center justify-center gap-1 rounded-xl px-3 font-bold';
const yesButton = `${promptButton} bg-danger text-canvas`;
const endButton = `${promptButton} bg-accent text-accent-ink`;
const noButton = `${promptButton} bg-raised text-ink`;

/** "Eliminated? ✓ / Not yet" on the seat itself (rotated with it). */
export function SeatKnockoutPrompt({
  suggestion,
  seats,
  autoConfirm,
  onConfirm,
  onDismiss,
}: PromptProps<KnockoutSuggestion>) {
  const t = useT();
  const { phase, seconds } = useConfirmCountdown(suggestion, autoConfirm, onConfirm);
  const name = nameOf(seats, suggestion.seat, t);
  const n = suggestion.seat;
  const asking = phase === 'asking';
  return (
    <div
      role="alertdialog"
      aria-label={t('ko.question', { name })}
      data-testid={`seat-${n}-ko-prompt`}
      data-state={phase}
      data-cause={suggestion.cause}
      onPointerDown={(e) => e.stopPropagation()}
      className={`absolute inset-x-0 bottom-0 z-20 flex flex-col items-center justify-center gap-[1.5cqh] border-t-2 border-danger bg-canvas/90 px-[3cqw] py-[2cqh] text-center ${asking ? 'top-0 motion-safe:animate-pulse' : ''}`}
    >
      <p className="text-[clamp(0.85rem,min(8cqh,5.5cqw),1.5rem)] font-bold">
        {t('ko.question', { name })}
      </p>
      <p
        className="text-[clamp(0.75rem,min(6cqh,4.5cqw),1.1rem)] text-ink-muted"
        data-testid={`seat-${n}-ko-reason`}
      >
        {reasonText(suggestion, seats, t)}
      </p>
      {asking && autoConfirm && (
        <p className="text-sm font-semibold text-danger" data-testid={`seat-${n}-ko-countdown`}>
          {t('ko.countdown', { seconds })}
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          className={noButton}
          onClick={onDismiss}
          aria-label={t('ko.noLabel', { name })}
          data-testid={`seat-${n}-ko-no`}
        >
          {t('ko.no')}
        </button>
        <button
          type="button"
          className={yesButton}
          onClick={onConfirm}
          aria-label={t('ko.yesLabel', { name })}
          data-testid={`seat-${n}-ko-yes`}
        >
          <Icon name="check" />
          {t('ko.yes')}
        </button>
      </div>
    </div>
  );
}

/** "Anna is the last player standing. End the game?" in the middle of the board. */
export function EndGamePrompt({
  suggestion,
  seats,
  autoConfirm,
  onConfirm,
  onDismiss,
}: PromptProps<EndSuggestion>) {
  const t = useT();
  const { phase, seconds } = useConfirmCountdown(suggestion, autoConfirm, onConfirm);
  const text =
    suggestion.winner === null
      ? t('ko.endNobody')
      : t('ko.endWinner', { name: nameOf(seats, suggestion.winner, t) });
  return (
    <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center p-4">
      <section
        role="alertdialog"
        aria-label={text}
        data-testid="ko-end"
        data-state={phase}
        className="pointer-events-auto flex w-full max-w-sm flex-col items-center gap-3 rounded-seat border-2 border-accent bg-surface/95 p-5 text-center shadow-2xl"
      >
        <p className="text-seat font-bold" data-testid="ko-end-text">
          {text}
        </p>
        {phase === 'asking' && autoConfirm && (
          <p className="text-sm font-semibold text-accent" data-testid="ko-end-countdown">
            {t('ko.countdown', { seconds })}
          </p>
        )}
        <div className="flex gap-2">
          <button type="button" className={noButton} onClick={onDismiss} data-testid="ko-end-no">
            {t('ko.no')}
          </button>
          <button type="button" className={endButton} onClick={onConfirm} data-testid="ko-end-yes">
            <Icon name="check" />
            {t('ko.endYes')}
          </button>
        </div>
      </section>
    </div>
  );
}
