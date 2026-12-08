import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { startedGame } from '../game/testkit';
import { claimBeats, electionWinner, ranksBefore } from './election';
import { logHash } from './hash';

describe('election', () => {
  it('picks the highest seq, then the lowest device id', () => {
    expect(electionWinner([])).toBeNull();
    expect(electionWinner([{ id: 'b', seq: 5 }])).toBe('b');
    expect(
      electionWinner([
        { id: 'b', seq: 5 },
        { id: 'a', seq: 4 },
        { id: 'c', seq: 5 },
      ]),
    ).toBe('b');
    expect(
      electionWinner([
        { id: 'c', seq: 5 },
        { id: 'b', seq: 5 },
      ]),
    ).toBe('b');
    expect(
      electionWinner([
        { id: 'z', seq: 9 },
        { id: 'a', seq: 1 },
      ]),
    ).toBe('z');
  });

  it('is deterministic: every device computes the same winner in any order', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(
          fc.record({ id: fc.string({ minLength: 1, maxLength: 4 }), seq: fc.nat(20) }),
          {
            minLength: 1,
            maxLength: 8,
            selector: (c) => c.id,
          },
        ),
        (candidates) => {
          const winner = electionWinner(candidates);
          expect(electionWinner([...candidates].reverse())).toBe(winner);
          const best = candidates.find((c) => c.id === winner);
          for (const c of candidates) if (c !== best) expect(ranksBefore(c, best!)).toBe(false);
        },
      ),
    );
  });

  it('a higher epoch wins; at the same epoch the lower device id', () => {
    expect(claimBeats({ id: 'z', epoch: 3 }, { id: 'a', epoch: 2 })).toBe(true);
    expect(claimBeats({ id: 'a', epoch: 2 }, { id: 'z', epoch: 3 })).toBe(false);
    expect(claimBeats({ id: 'a', epoch: 2 }, { id: 'b', epoch: 2 })).toBe(true);
    expect(claimBeats({ id: 'b', epoch: 2 }, { id: 'a', epoch: 2 })).toBe(false);
    expect(claimBeats({ id: 'a', epoch: 2 }, { id: 'a', epoch: 2 })).toBe(false);
  });
});

describe('logHash', () => {
  it('equal logs hash equal; any change in order or content changes it', () => {
    const { events } = startedGame(3);
    expect(logHash(events)).toBe(logHash(structuredClone(events)));
    expect(logHash(events)).toMatch(/^5-[0-9a-f]{8}$/);
    expect(logHash(events.slice(0, -1))).not.toBe(logHash(events));
    const swapped = [...events];
    [swapped[1], swapped[2]] = [swapped[2]!, swapped[1]!];
    expect(logHash(swapped)).not.toBe(logHash(events));
    expect(logHash([])).toBe('0-811c9dc5');
  });
});
