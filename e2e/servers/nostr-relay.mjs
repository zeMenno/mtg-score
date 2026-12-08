#!/usr/bin/env node
/**
 * A minimal Nostr relay (NIP-01) for the e2e tests: Trystero signals over it instead of the public
 * relays, which the build sandbox cannot reach.
 *
 * Supports what Trystero uses: EVENT (store + broadcast, answered with OK), REQ with filters on
 * ids, authors, kinds, #<tag>, since, until and limit (stored events, then EOSE, then live
 * events), and CLOSE. Ephemeral kinds (20000–29999, which Trystero uses for every topic) are
 * broadcast but never stored, like a real relay. Signatures are not verified.
 *
 * Usage: node e2e/servers/nostr-relay.mjs [port]   (default 4174, or RELAY_PORT)
 * GET / on the same port answers 200 "ok" (Playwright's webServer readiness check).
 */
import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';

/**
 * @typedef {{ id: string; pubkey?: string; kind?: number; created_at: number; tags?: unknown[]; content?: string }} NostrEvent
 * @typedef {Record<string, unknown>} Filter
 * @typedef {import('ws').WebSocket} Socket
 */

const port = Number(process.argv[2] ?? process.env.RELAY_PORT ?? 4174);
const MAX_STORED = 10_000;

/** @type {NostrEvent[]} */
const stored = [];
/** @type {Map<Socket, Map<string, Filter[]>>} */
const subscriptions = new Map();

/** @param {unknown} kind */
const isEphemeral = (kind) => typeof kind === 'number' && kind >= 20000 && kind < 30000;

/**
 * @param {NostrEvent} event
 * @param {Filter} filter
 */
export function matchesFilter(event, filter) {
  /** @param {unknown} list @param {unknown} value */
  const prefixOf = (list, value) =>
    Array.isArray(list) && list.some((p) => String(value).startsWith(String(p)));
  if (Array.isArray(filter.ids) && !prefixOf(filter.ids, event.id)) return false;
  if (Array.isArray(filter.authors) && !prefixOf(filter.authors, event.pubkey)) return false;
  if (Array.isArray(filter.kinds) && !filter.kinds.includes(event.kind)) return false;
  if (typeof filter.since === 'number' && event.created_at < filter.since) return false;
  if (typeof filter.until === 'number' && event.created_at > filter.until) return false;
  for (const [key, values] of Object.entries(filter)) {
    if (!key.startsWith('#') || !Array.isArray(values)) continue;
    const name = key.slice(1);
    const tags = Array.isArray(event.tags) ? event.tags : [];
    if (
      !tags.some(
        (/** @type {unknown} */ t) => Array.isArray(t) && t[0] === name && values.includes(t[1]),
      )
    )
      return false;
  }
  return true;
}

/** @param {Socket} socket @param {unknown[]} message */
function send(socket, message) {
  if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
}

/** @param {unknown} value @returns {value is NostrEvent} */
function isEvent(value) {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (/** @type {Record<string, unknown>} */ (value).id) === 'string' &&
    typeof (/** @type {Record<string, unknown>} */ (value).created_at) === 'number'
  );
}

/** @param {Socket} socket @param {unknown} event */
function onEvent(socket, event) {
  if (!isEvent(event)) {
    send(socket, ['NOTICE', 'invalid: event']);
    return;
  }
  if (!isEphemeral(event.kind)) {
    if (stored.some((e) => e.id === event.id)) {
      send(socket, ['OK', event.id, false, 'duplicate: already have this event']);
      return;
    }
    stored.push(event);
    if (stored.length > MAX_STORED) stored.shift();
  }
  send(socket, ['OK', event.id, true, '']);
  for (const [client, subs] of subscriptions) {
    for (const [subId, filters] of subs) {
      if (filters.some((f) => matchesFilter(event, f))) send(client, ['EVENT', subId, event]);
    }
  }
}

/** @param {Socket} socket @param {unknown} subId @param {Filter[]} filters */
function onReq(socket, subId, filters) {
  if (typeof subId !== 'string') return;
  const subs = subscriptions.get(socket);
  if (subs === undefined) return;
  subs.set(subId, filters);
  const limit = Math.min(...filters.map((f) => (typeof f.limit === 'number' ? f.limit : Infinity)));
  const matching = stored
    .filter((e) => filters.some((f) => matchesFilter(e, f)))
    .sort((a, b) => b.created_at - a.created_at)
    .slice(0, Number.isFinite(limit) ? limit : undefined)
    .reverse();
  for (const event of matching) send(socket, ['EVENT', subId, event]);
  send(socket, ['EOSE', subId]);
}

const server = createServer((_req, res) => {
  res.writeHead(200, { 'content-type': 'text/plain' });
  res.end('ok');
});
const wss = new WebSocketServer({ server });

wss.on('connection', (socket) => {
  subscriptions.set(socket, new Map());
  socket.on('message', (/** @type {Buffer} */ raw) => {
    /** @type {unknown} */
    let message;
    try {
      message = JSON.parse(raw.toString('utf8'));
    } catch {
      send(socket, ['NOTICE', 'invalid: json']);
      return;
    }
    if (!Array.isArray(message)) return;
    const parts = /** @type {unknown[]} */ (message);
    const [type, ...rest] = parts;
    if (type === 'EVENT') onEvent(socket, rest[0]);
    else if (type === 'REQ') {
      const filters = rest
        .slice(1)
        .filter(
          /** @returns {f is Filter} */ (/** @type {unknown} */ f) =>
            typeof f === 'object' && f !== null,
        );
      onReq(socket, rest[0], filters);
    } else if (type === 'CLOSE' && typeof rest[0] === 'string') {
      subscriptions.get(socket)?.delete(rest[0]);
    }
  });
  socket.on('close', () => subscriptions.delete(socket));
  socket.on('error', () => subscriptions.delete(socket));
});

server.listen(port, () => {
  console.log(`nostr relay listening on ws://localhost:${port}`);
});
