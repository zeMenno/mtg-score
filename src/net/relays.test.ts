import { describe, expect, it } from 'vitest';
import { isRelayUrl, parseRelayInput, parseRelayOverride } from './relays';

describe('isRelayUrl', () => {
  it.each(['wss://relay.example.com', 'ws://localhost:7777', 'ws://127.0.0.1:7000/path'])(
    'accepts %s',
    (url) => {
      expect(isRelayUrl(url)).toBe(true);
    },
  );

  it.each(['', 'relay.example.com', 'https://relay.example.com', 'ws://', 'not a url'])(
    'rejects %j',
    (url) => {
      expect(isRelayUrl(url)).toBe(false);
    },
  );
});

describe('parseRelayOverride', () => {
  it('returns [] when nothing is stored', () => {
    expect(parseRelayOverride(null)).toEqual([]);
  });

  it('parses the canonical JSON array, dropping invalid and duplicate entries', () => {
    const raw = JSON.stringify([
      'ws://localhost:7777',
      'nope',
      42,
      ' wss://a.example ',
      'ws://localhost:7777',
    ]);
    expect(parseRelayOverride(raw)).toEqual(['ws://localhost:7777', 'wss://a.example']);
  });

  it('treats non-array JSON as no override', () => {
    expect(parseRelayOverride('{"a":1}')).toEqual([]);
    expect(parseRelayOverride('"ws://x.example"')).toEqual([]);
  });

  it('accepts a plain separated list for robustness', () => {
    expect(parseRelayOverride('ws://a.example, wss://b.example\nws://c.example')).toEqual([
      'ws://a.example',
      'wss://b.example',
      'ws://c.example',
    ]);
  });
});

describe('parseRelayInput', () => {
  it('accepts one URL per line, ignoring blank lines and duplicates', () => {
    expect(parseRelayInput('ws://a.example\n\n  wss://b.example  \r\nws://a.example\n')).toEqual({
      ok: true,
      relays: ['ws://a.example', 'wss://b.example'],
    });
  });

  it('accepts empty input as "no override"', () => {
    expect(parseRelayInput('  \n')).toEqual({ ok: true, relays: [] });
  });

  it('reports the first invalid line', () => {
    expect(parseRelayInput('ws://a.example\nhttp://b.example\nbad')).toEqual({
      ok: false,
      invalid: 'http://b.example',
    });
  });
});
