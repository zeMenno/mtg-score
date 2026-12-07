/**
 * Ids and time for new events, from outside core: ULIDs from the clock plus crypto randomness.
 */
import { monotonicUlid, type RandomSource } from '../core/ids/ulid';

/** A crypto-backed RandomSource in [0, 1). */
export const cryptoRandom: RandomSource = () => {
  const [value] = crypto.getRandomValues(new Uint32Array(1));
  return (value as number) / 2 ** 32;
};

const next = monotonicUlid(cryptoRandom);

/** A new, strictly increasing ULID. */
export function newId(): string {
  return next(Date.now());
}
