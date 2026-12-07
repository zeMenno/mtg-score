/**
 * ULID (Universally Unique Lexicographically Sortable Identifier), pure implementation.
 *
 * Core stays deterministic: the clock and the random source are passed in by the caller
 * (the UI/net layers use `Date.now()` and `crypto.getRandomValues`; tests use fixed values).
 *
 * Layout: 10 chars of time (48-bit milliseconds) + 16 chars of randomness (80 bits),
 * Crockford base32, upper case. Lexicographic order == time order.
 */

/** Crockford base32 alphabet (no I, L, O, U). */
export const ULID_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const ULID_TIME_LENGTH = 10;
export const ULID_RANDOM_LENGTH = 16;
export const ULID_LENGTH = ULID_TIME_LENGTH + ULID_RANDOM_LENGTH;
/** Largest timestamp a ULID can hold (2^48 - 1 ms, year 10889). */
export const ULID_MAX_TIME = 2 ** 48 - 1;

const ULID_PATTERN = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/;
const BASE32_PATTERN = /^[0-9A-HJKMNP-TV-Z]*$/;
const BASE = ULID_ALPHABET.length;

/** Returns a float in [0, 1), like `Math.random`. Injected to keep core pure. */
export type RandomSource = () => number;

/** Encodes a millisecond timestamp as the 10-char ULID time prefix. */
export function encodeTime(time: number): string {
  if (!Number.isInteger(time) || time < 0 || time > ULID_MAX_TIME) {
    throw new RangeError(`ULID time must be an integer in [0, ${ULID_MAX_TIME}], got ${time}`);
  }
  let out = '';
  let rest = time;
  for (let i = 0; i < ULID_TIME_LENGTH; i++) {
    const digit = rest % BASE;
    out = ULID_ALPHABET.charAt(digit) + out;
    rest = (rest - digit) / BASE;
  }
  return out;
}

/** Draws the 16-char random part from `random`. */
export function encodeRandom(random: RandomSource): string {
  let out = '';
  for (let i = 0; i < ULID_RANDOM_LENGTH; i++) {
    const r = random();
    if (!(r >= 0 && r < 1)) {
      throw new RangeError(`RandomSource must return a number in [0, 1), got ${r}`);
    }
    out += ULID_ALPHABET.charAt(Math.floor(r * BASE));
  }
  return out;
}

/** Creates a ULID for `time` (ms since epoch) using `random`. */
export function ulid(time: number, random: RandomSource): string {
  return encodeTime(time) + encodeRandom(random);
}

/** True when `value` is a syntactically valid ULID (canonical upper case). */
export function isUlid(value: string): boolean {
  return ULID_PATTERN.test(value);
}

/** Extracts the millisecond timestamp from a ULID. */
export function decodeTime(id: string): number {
  if (!isUlid(id)) {
    throw new TypeError(`Not a valid ULID: "${id}"`);
  }
  let time = 0;
  for (let i = 0; i < ULID_TIME_LENGTH; i++) {
    time = time * BASE + ULID_ALPHABET.indexOf(id.charAt(i));
  }
  return time;
}

/** Increments a base32 string by one ("…0Z" → "…10"). Throws when it would overflow. */
export function incrementBase32(value: string): string {
  if (!BASE32_PATTERN.test(value)) {
    throw new TypeError(`Not a base32 string: "${value}"`);
  }
  const chars = value.split('');
  for (let i = chars.length - 1; i >= 0; i--) {
    const index = ULID_ALPHABET.indexOf(chars[i] as string);
    if (index < BASE - 1) {
      chars[i] = ULID_ALPHABET.charAt(index + 1);
      return chars.join('');
    }
    chars[i] = ULID_ALPHABET.charAt(0);
  }
  throw new RangeError('ULID randomness overflow');
}

/**
 * Returns a generator whose ULIDs strictly increase, even when called several times in the same
 * millisecond or when the clock moves backwards (the last time is kept and the random part is
 * incremented, as the ULID spec's monotonic mode does).
 */
export function monotonicUlid(random: RandomSource): (time: number) => string {
  let lastTime = -1;
  let lastRandom = '';
  let lastPrefix = '';
  return (time: number) => {
    const prefix = encodeTime(time); // validates `time` on every call
    if (time <= lastTime) {
      lastRandom = incrementBase32(lastRandom);
      return lastPrefix + lastRandom;
    }
    lastTime = time;
    lastPrefix = prefix;
    lastRandom = encodeRandom(random);
    return prefix + lastRandom;
  };
}
