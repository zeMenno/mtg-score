import { useMemo } from 'react';
import { openSuggestions } from '../../store/game';
import { useRoom, useRoomGame } from '../../store/rooms';
import { useSettings } from '../../store/settings';
import { EndGamePrompt } from '../board/KnockoutPrompt';

/** "Anna is the last player standing. End the game?" for the winner's phone and the host. */
export function EndPrompt() {
  const game = useRoomGame((s) => s.game);
  const dismissed = useRoomGame((s) => s.dismissed);
  const confirm = useRoomGame((s) => s.confirm);
  const dismiss = useRoomGame((s) => s.dismiss);
  const seat = useRoom((s) => s.seat);
  const isHost = useRoom((s) => s.isHost);
  const autoConfirm = useSettings((s) => s.autoConfirm);
  const suggestion = useMemo(
    () => openSuggestions({ game, dismissed }).find((s) => s.kind === 'end'),
    [game, dismissed],
  );
  if (suggestion?.kind !== 'end') return null;
  if (!isHost && (suggestion.winner === null || suggestion.winner !== seat)) return null;
  return (
    <EndGamePrompt
      key={suggestion.signature}
      suggestion={suggestion}
      seats={game.seats}
      autoConfirm={autoConfirm}
      onConfirm={() => confirm(suggestion)}
      onDismiss={() => dismiss(suggestion)}
    />
  );
}
