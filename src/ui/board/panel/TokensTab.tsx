import { blessingDraft, seatTokenDraft, speedDraft } from '../../../core/game/drafts';
import type { EventDraft } from '../../../core/game/log';
import type { GameState, SeatState } from '../../../core/game/state';
import { MAX_SPEED, TABLE_ACTOR, type SeatToken } from '../../../core/game/types';
import { useT } from '../../../i18n';
import { Icon } from '../../components/Icon';
import { buttonClass } from '../../components/styles';
import { nameOf } from '../seatText';

type Props = {
  game: GameState;
  seat: SeatState;
  onApply: (drafts: readonly EventDraft[]) => boolean;
};

const ICONS = { monarch: 'crown', initiative: 'flag' } as const;

/** Monarch, Initiative, City's Blessing and speed for this seat. Changes apply right away. */
export function TokensTab({ game, seat, onApply }: Props) {
  const t = useT();
  const holder = (token: SeatToken) => {
    const id = game[token];
    const has = id === seat.id;
    return (
      <div className="flex items-center gap-3 rounded-xl bg-canvas/60 px-3 py-2" key={token}>
        <Icon name={ICONS[token]} />
        <div className="flex-1">
          <div className="font-semibold">{t(`tokens.${token}`)}</div>
          <div className="text-sm text-ink-muted" data-testid={`panel-${token}-status`}>
            {id === null
              ? t('tokens.nobody')
              : t('tokens.holds', { name: nameOf(game.seats, id, t) })}
          </div>
        </div>
        {has ? (
          <button
            type="button"
            className={buttonClass.secondary}
            onClick={() => onApply([seatTokenDraft(game, token, null, TABLE_ACTOR)])}
            data-testid={`panel-${token}-remove`}
          >
            {t('tokens.remove')}
          </button>
        ) : (
          <button
            type="button"
            className={buttonClass.secondary}
            onClick={() => onApply([seatTokenDraft(game, token, seat.id, TABLE_ACTOR)])}
            data-testid={`panel-${token}-take`}
          >
            {t('tokens.take')}
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-2">
      {holder('monarch')}
      {holder('initiative')}
      <div className="flex items-center gap-3 rounded-xl bg-canvas/60 px-3 py-2">
        <Icon name="shield" />
        <div
          className="flex-1 font-semibold"
          data-testid="panel-blessing-status"
          data-state={seat.citysBlessing}
        >
          {t('tokens.blessing')}
        </div>
        {seat.citysBlessing ? (
          <button
            type="button"
            className={buttonClass.ghost}
            onClick={() => onApply([blessingDraft(game, seat.id, false, TABLE_ACTOR)])}
            data-testid="panel-blessing-remove"
          >
            {t('tokens.blessingRemove')}
          </button>
        ) : (
          <button
            type="button"
            className={buttonClass.secondary}
            onClick={() => onApply([blessingDraft(game, seat.id, true, TABLE_ACTOR)])}
            data-testid="panel-blessing-get"
          >
            {t('tokens.blessingGet')}
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3 rounded-xl bg-canvas/60 px-3 py-2">
        <Icon name="bolt" />
        <div className="flex-1 font-semibold">
          {t('tokens.speed')}{' '}
          <span className="tabular-nums" data-testid="panel-speed-value">
            {seat.speed}
          </span>
          {seat.speed === MAX_SPEED && (
            <span className="ml-2 text-sm text-ink-muted">{t('tokens.speedMax')}</span>
          )}
        </div>
        <button
          type="button"
          className={buttonClass.ghost}
          disabled={seat.speed === 0}
          onClick={() => onApply([speedDraft(game, seat.id, seat.speed - 1, TABLE_ACTOR)])}
          data-testid="panel-speed-down"
        >
          {t('tokens.speedDown')}
        </button>
        <button
          type="button"
          className={buttonClass.secondary}
          disabled={seat.speed === MAX_SPEED}
          onClick={() => onApply([speedDraft(game, seat.id, seat.speed + 1, TABLE_ACTOR)])}
          data-testid="panel-speed-up"
        >
          {t('tokens.speedUp')}
        </button>
      </div>
    </div>
  );
}
