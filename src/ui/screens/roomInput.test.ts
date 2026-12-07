import { describe, expect, it } from 'vitest';
import { sanitizeRoomInput } from './roomInput';

describe('sanitizeRoomInput', () => {
  it.each([
    ['123456', '123456'],
    ['12 34 56', '123456'],
    ['1234567', '123456'],
    ['abc', ''],
    ['٣٤', ''], // only ASCII digits form room numbers
  ])('%j → %j', (input, output) => {
    expect(sanitizeRoomInput(input)).toBe(output);
  });
});
