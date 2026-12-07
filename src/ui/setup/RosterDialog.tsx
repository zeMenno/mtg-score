import { useEffect, useId, useState, type SyntheticEvent } from 'react';
import { MAX_NAME_LENGTH, type SeatColorId } from '../../core/game/types';
import type { RosterRow } from '../../data/db';
import { useT } from '../../i18n';
import { useRoster } from '../../store/roster';
import { Dialog } from '../components/Dialog';
import { Icon } from '../components/Icon';
import { SeatShapeIcon } from '../components/SeatShapeIcon';
import { buttonClass, inputClass } from '../components/styles';
import { seatColor } from '../board/seatText';
import { seatColorVar } from '../theme/seats';
import { ColorPicker } from './ColorPicker';

type Editing = { id: string | null; name: string; color: SeatColorId | null };

function FriendForm({
  initial,
  onDone,
}: {
  initial: Editing;
  onDone: (row: RosterRow | null) => void;
}) {
  const t = useT();
  const add = useRoster((s) => s.add);
  const update = useRoster((s) => s.update);
  const [name, setName] = useState(initial.name);
  const [color, setColor] = useState(initial.color);
  const [error, setError] = useState<string | null>(null);
  const nameId = useId();
  const errorId = useId();

  const submit = async (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    const input = { name, color };
    const result = initial.id === null ? await add(input) : await update(initial.id, input);
    if (result === 'empty') setError(t('roster.errorEmpty'));
    else if (result === 'duplicate') setError(t('roster.errorDuplicate', { name: name.trim() }));
    else {
      const row = result ?? useRoster.getState().friends.find((f) => f.id === initial.id) ?? null;
      onDone(row);
    }
  };

  return (
    <form
      className="flex flex-col gap-3 rounded-xl bg-raised p-3"
      onSubmit={(e) => void submit(e)}
      data-testid="roster-form"
    >
      <label htmlFor={nameId} className="text-sm font-semibold">
        {t('roster.name')}
      </label>
      <input
        id={nameId}
        className={inputClass}
        value={name}
        maxLength={MAX_NAME_LENGTH}
        autoComplete="off"
        onChange={(e) => {
          setName(e.target.value);
          setError(null);
        }}
        aria-invalid={error !== null}
        aria-describedby={error === null ? undefined : errorId}
        data-testid="roster-form-name"
      />
      {error !== null && (
        <p
          id={errorId}
          className="text-sm text-danger"
          role="alert"
          data-testid="roster-form-error"
        >
          {error}
        </p>
      )}
      <p className="text-sm font-semibold">{t('roster.color')}</p>
      <ColorPicker
        value={color}
        onChange={setColor}
        label={t('roster.color')}
        testIdPrefix="roster-form-"
        allowNone
        noneLabel={t('roster.noColor')}
      />
      <div className="flex justify-end gap-2">
        <button
          type="button"
          className={buttonClass.secondary}
          onClick={() => onDone(null)}
          data-testid="roster-form-cancel"
        >
          {t('roster.cancel')}
        </button>
        <button
          type="submit"
          className={`${buttonClass.primary} text-base`}
          data-testid="roster-form-save"
        >
          {t('roster.save')}
        </button>
      </div>
    </form>
  );
}

/**
 * The saved friends roster: add, edit and remove friends, and (when opened for a seat) pick one
 * to sit there.
 */
export function RosterDialog({
  pickFor,
  seatedIds,
  onPick,
  onChanged,
  onRemoved,
  onClose,
}: {
  /** Seat number to pick a friend for, or null to manage the roster. */
  pickFor: number | null;
  /** Friends already sitting at another seat. */
  seatedIds: readonly string[];
  onPick: (friend: RosterRow) => void;
  onChanged: (friend: RosterRow) => void;
  onRemoved: (id: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  const friends = useRoster((s) => s.friends);
  const status = useRoster((s) => s.status);
  const load = useRoster((s) => s.load);
  const remove = useRoster((s) => s.remove);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  useEffect(() => {
    if (status === 'idle') void load();
  }, [status, load]);

  return (
    <Dialog
      title={pickFor === null ? t('roster.title') : t('roster.pickTitle', { n: pickFor })}
      onClose={onClose}
      closeLabel={t('roster.close')}
      testId="roster-dialog"
      closeTestId="roster-close"
      wide
    >
      {status === 'ready' && friends.length === 0 && editing === null && (
        <p className="mb-4 text-ink-muted" data-testid="roster-empty">
          {t('roster.empty')}
        </p>
      )}
      <ul className="flex flex-col gap-2" data-testid="roster-list">
        {friends.map((friend) => {
          const color = friend.color === null ? null : seatColor(friend.color);
          const seated = seatedIds.includes(friend.id);
          if (editing?.id === friend.id) {
            return (
              <li key={friend.id}>
                <FriendForm
                  initial={editing}
                  onDone={(row) => {
                    if (row) onChanged(row);
                    setEditing(null);
                  }}
                />
              </li>
            );
          }
          return (
            <li
              key={friend.id}
              className="flex flex-wrap items-center gap-2 rounded-xl bg-raised p-2 pl-3"
              data-testid="roster-friend"
              data-id={friend.id}
            >
              {color ? (
                <SeatShapeIcon shape={color.shape} color={seatColorVar(color.index)} />
              ) : (
                <span className="size-5" aria-hidden="true" />
              )}
              <span
                className="min-w-0 flex-1 truncate font-semibold"
                data-testid="roster-friend-name"
              >
                {friend.name}
              </span>
              {removing === friend.id ? (
                <span
                  className="flex w-full flex-wrap items-center justify-end gap-2"
                  data-testid="roster-remove-ask"
                >
                  <span className="flex-1 text-sm">
                    {t('roster.removeConfirm', { name: friend.name })}
                  </span>
                  <button
                    type="button"
                    className={buttonClass.secondary}
                    onClick={() => setRemoving(null)}
                    data-testid="roster-remove-cancel"
                  >
                    {t('roster.cancel')}
                  </button>
                  <button
                    type="button"
                    className={`${buttonClass.secondary} text-danger`}
                    onClick={() => {
                      void remove(friend.id).then(() => onRemoved(friend.id));
                      setRemoving(null);
                    }}
                    data-testid="roster-remove-confirm"
                  >
                    {t('roster.removeYes')}
                  </button>
                </span>
              ) : (
                <>
                  {pickFor !== null &&
                    (seated ? (
                      <span className="px-2 text-sm text-ink-muted" data-testid="roster-seated">
                        {t('roster.seated')}
                      </span>
                    ) : (
                      <button
                        type="button"
                        className={`${buttonClass.primary} text-base`}
                        onClick={() => onPick(friend)}
                        aria-label={t('roster.pick', { name: friend.name })}
                        data-testid="roster-pick"
                      >
                        <Icon name="plus" />
                      </button>
                    ))}
                  <button
                    type="button"
                    className={buttonClass.icon}
                    onClick={() =>
                      setEditing({ id: friend.id, name: friend.name, color: friend.color })
                    }
                    aria-label={t('roster.edit', { name: friend.name })}
                    data-testid="roster-edit"
                  >
                    <Icon name="edit" />
                  </button>
                  <button
                    type="button"
                    className={buttonClass.icon}
                    onClick={() => setRemoving(friend.id)}
                    aria-label={t('roster.remove', { name: friend.name })}
                    data-testid="roster-remove"
                  >
                    <Icon name="trash" />
                  </button>
                </>
              )}
            </li>
          );
        })}
      </ul>
      <div className="mt-4">
        {editing?.id === null ? (
          <FriendForm
            initial={editing}
            onDone={(row) => {
              setEditing(null);
              if (row && pickFor !== null) onPick(row);
            }}
          />
        ) : (
          <button
            type="button"
            className={`${buttonClass.secondary} w-full`}
            onClick={() => setEditing({ id: null, name: '', color: null })}
            data-testid="roster-add"
          >
            <Icon name="plus" />
            {t('roster.add')}
          </button>
        )}
      </div>
    </Dialog>
  );
}
