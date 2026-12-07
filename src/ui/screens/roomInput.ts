/** Keeps only digits, at most 6 — what a room number can contain. */
export function sanitizeRoomInput(value: string): string {
  return value.replace(/\D/g, '').slice(0, 6);
}
