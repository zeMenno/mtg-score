/**
 * Relay list handling for room signalling (Trystero over Nostr, from P3).
 * The user (and the e2e tests) can override the default public relays in Settings; the override
 * is stored as a JSON array under the `mtgscore.relays` preference.
 */

/** True for an absolute ws:// or wss:// URL with a host. */
export function isRelayUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === 'ws:' || url.protocol === 'wss:') && url.host !== '';
  } catch {
    return false;
  }
}

/**
 * Parses the stored override. Accepts a JSON array of strings (the canonical form) and, for
 * robustness, a plain whitespace/comma separated list. Invalid entries are dropped; duplicates
 * are removed. Returns [] when there is no usable override.
 */
export function parseRelayOverride(raw: string | null): string[] {
  if (raw === null) return [];
  let entries: unknown[];
  try {
    const parsed: unknown = JSON.parse(raw);
    entries = Array.isArray(parsed) ? parsed : [];
  } catch {
    entries = raw.split(/[\s,]+/);
  }
  const urls = entries
    .filter((entry): entry is string => typeof entry === 'string')
    .map((entry) => entry.trim())
    .filter(isRelayUrl);
  return [...new Set(urls)];
}

export type RelayInputResult = { ok: true; relays: string[] } | { ok: false; invalid: string };

/** Validates the Settings textarea: one URL per line (blank lines ignored). */
export function parseRelayInput(text: string): RelayInputResult {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');
  const invalid = lines.find((line) => !isRelayUrl(line));
  if (invalid !== undefined) return { ok: false, invalid };
  return { ok: true, relays: [...new Set(lines)] };
}
