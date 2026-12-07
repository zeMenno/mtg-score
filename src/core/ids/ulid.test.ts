import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  ULID_ALPHABET,
  ULID_LENGTH,
  ULID_MAX_TIME,
  decodeTime,
  encodeRandom,
  encodeTime,
  incrementBase32,
  isUlid,
  monotonicUlid,
  ulid,
  type RandomSource,
} from './ulid';

/** Deterministic random source cycling through `values`. */
function sequence(...values: number[]): RandomSource {
  let i = 0;
  return () => values[i++ % values.length] as number;
}

const zero: RandomSource = () => 0;
const almostOne: RandomSource = () => 0.999999;

/** fast-check random source: a fixed array of floats in [0, 1). */
const randomSourceArb = fc
  .array(fc.double({ min: 0, max: 1, maxExcluded: true, noNaN: true }), {
    minLength: 16,
    maxLength: 16,
  })
  .map((values) => sequence(...values));

const timeArb = fc.integer({ min: 0, max: ULID_MAX_TIME });

describe('encodeTime', () => {
  it('encodes known values', () => {
    expect(encodeTime(0)).toBe('0000000000');
    expect(encodeTime(1)).toBe('0000000001');
    expect(encodeTime(32)).toBe('0000000010');
    expect(encodeTime(1469918176385)).toBe('01ARYZ6S41');
    expect(encodeTime(ULID_MAX_TIME)).toBe('7ZZZZZZZZZ');
  });

  it.each([-1, 1.5, ULID_MAX_TIME + 1, Number.NaN, Number.POSITIVE_INFINITY])(
    'rejects %s',
    (bad) => {
      expect(() => encodeTime(bad)).toThrow(RangeError);
    },
  );
});

describe('encodeRandom', () => {
  it('maps the random source onto the alphabet', () => {
    expect(encodeRandom(zero)).toBe('0'.repeat(16));
    expect(encodeRandom(almostOne)).toBe('Z'.repeat(16));
    expect(encodeRandom(sequence(0.5))).toBe('G'.repeat(16));
  });

  it.each([1, -0.1, Number.NaN, 2])('rejects a source returning %s', (bad) => {
    expect(() => encodeRandom(() => bad)).toThrow(RangeError);
  });
});

describe('ulid', () => {
  it('combines time and randomness into 26 chars', () => {
    const id = ulid(1469918176385, zero);
    expect(id).toBe('01ARYZ6S41' + '0'.repeat(16));
    expect(id).toHaveLength(ULID_LENGTH);
  });

  it('property: always valid, round-trips the time', () => {
    fc.assert(
      fc.property(timeArb, randomSourceArb, (time, random) => {
        const id = ulid(time, random);
        expect(isUlid(id)).toBe(true);
        expect(decodeTime(id)).toBe(time);
      }),
    );
  });

  it('property: lexicographic order follows time order', () => {
    fc.assert(
      fc.property(timeArb, timeArb, randomSourceArb, randomSourceArb, (t1, t2, r1, r2) => {
        fc.pre(t1 !== t2);
        const a = ulid(t1, r1);
        const b = ulid(t2, r2);
        expect(a < b).toBe(t1 < t2);
      }),
    );
  });
});

describe('isUlid', () => {
  it('accepts canonical ids', () => {
    expect(isUlid('01ARYZ6S41TSV4RRFFQ69G5FAV')).toBe(true);
    expect(isUlid('7ZZZZZZZZZZZZZZZZZZZZZZZZZ')).toBe(true);
  });

  it.each([
    '',
    '01ARYZ6S41TSV4RRFFQ69G5FA', // too short
    '01ARYZ6S41TSV4RRFFQ69G5FAVX', // too long
    '01aryz6s41tsv4rrffq69g5fav', // lower case
    '01ARYZ6S41TSV4RRFFQ69G5FAI', // I is not in the alphabet
    '81ARYZ6S41TSV4RRFFQ69G5FAV', // time overflow
  ])('rejects %j', (value) => {
    expect(isUlid(value)).toBe(false);
  });
});

describe('decodeTime', () => {
  it('decodes a known id', () => {
    expect(decodeTime('01ARYZ6S41TSV4RRFFQ69G5FAV')).toBe(1469918176385);
  });

  it('throws on invalid input', () => {
    expect(() => decodeTime('nope')).toThrow(TypeError);
  });
});

describe('incrementBase32', () => {
  it('increments the last digit', () => {
    expect(incrementBase32('0000')).toBe('0001');
    expect(incrementBase32('000Y')).toBe('000Z');
  });

  it('carries', () => {
    expect(incrementBase32('00ZZ')).toBe('0100');
    expect(incrementBase32('0Z')).toBe('10');
  });

  it('throws on overflow', () => {
    expect(() => incrementBase32('ZZZ')).toThrow(RangeError);
  });

  it('throws on characters outside the alphabet', () => {
    expect(() => incrementBase32('00U0')).toThrow(TypeError);
  });

  it('property: increment preserves length and sorts after the input', () => {
    fc.assert(
      fc.property(
        fc
          .array(fc.constantFrom(...ULID_ALPHABET.split('')), { minLength: 1, maxLength: 16 })
          .map((chars) => chars.join('')),
        (value) => {
          fc.pre(!/^Z+$/.test(value));
          const next = incrementBase32(value);
          expect(next).toHaveLength(value.length);
          expect(next > value).toBe(true);
        },
      ),
    );
  });
});

describe('monotonicUlid', () => {
  it('uses fresh randomness when time advances', () => {
    const next = monotonicUlid(zero);
    expect(next(1)).toBe('0000000001' + '0'.repeat(16));
    expect(next(2)).toBe('0000000002' + '0'.repeat(16));
  });

  it('increments within the same millisecond', () => {
    const next = monotonicUlid(zero);
    expect(next(5)).toBe('0000000005' + '0'.repeat(16));
    expect(next(5)).toBe('0000000005' + '0'.repeat(15) + '1');
  });

  it('keeps the last time when the clock goes backwards', () => {
    const next = monotonicUlid(zero);
    const a = next(10);
    const b = next(3);
    expect(decodeTime(b)).toBe(10);
    expect(b > a).toBe(true);
  });

  it('works for time 0 on the first call', () => {
    expect(monotonicUlid(zero)(0)).toBe('0'.repeat(26));
  });

  it('validates time on every call, also when it would increment', () => {
    const next = monotonicUlid(zero);
    next(10);
    expect(() => next(-1)).toThrow(RangeError);
  });

  it('throws when the random part overflows within one millisecond', () => {
    const next = monotonicUlid(almostOne);
    next(7);
    expect(() => next(7)).toThrow(RangeError);
  });

  it('property: a run of ids is strictly increasing and unique', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 2_000 }), { minLength: 1, maxLength: 60 }),
        randomSourceArb,
        (times, random) => {
          // Keep the random source in the lower half so increments cannot overflow.
          const next = monotonicUlid(() => random() / 2);
          const ids = times.map((t) => next(t));
          for (let i = 1; i < ids.length; i++) {
            expect((ids[i] as string) > (ids[i - 1] as string)).toBe(true);
          }
          expect(new Set(ids).size).toBe(ids.length);
        },
      ),
    );
  });
});
