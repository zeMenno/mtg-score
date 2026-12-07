import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PreviewServer, ResolvedConfig } from 'vite';
import { ghPages404, ghPagesPreview, resolveGhPagesPath } from './ghPages';

let root: string;
let dist: string;
const BASE = '/mtg-score/';

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'ghpages-'));
  dist = join(root, 'dist');
  mkdirSync(join(dist, 'assets'), { recursive: true });
  mkdirSync(join(dist, 'docs'), { recursive: true });
  writeFileSync(join(dist, 'index.html'), '<p>index</p>');
  writeFileSync(join(dist, 'assets', 'app.js'), 'console.log(1)');
  writeFileSync(join(dist, 'docs', 'index.html'), '<p>docs</p>');
  writeFileSync(join(dist, 'about.html'), '<p>about</p>');
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('resolveGhPagesPath', () => {
  it('redirects the bare base to the base with a slash', () => {
    expect(resolveGhPagesPath(dist, BASE, '/mtg-score')).toEqual({
      kind: 'redirect',
      location: BASE,
    });
  });

  it('leaves paths outside the base to the next handler', () => {
    expect(resolveGhPagesPath(dist, BASE, '/')).toEqual({ kind: 'outside' });
    expect(resolveGhPagesPath(dist, BASE, '/@vite/client')).toEqual({ kind: 'outside' });
  });

  it('serves directory index files', () => {
    expect(resolveGhPagesPath(dist, BASE, '/mtg-score/')).toEqual({
      kind: 'file',
      file: join(dist, 'index.html'),
      urlPath: '/mtg-score/index.html',
    });
    expect(resolveGhPagesPath(dist, BASE, '/mtg-score/docs/')).toMatchObject({
      kind: 'file',
      urlPath: '/mtg-score/docs/index.html',
    });
  });

  it('redirects directories without a trailing slash', () => {
    expect(resolveGhPagesPath(dist, BASE, '/mtg-score/docs')).toEqual({
      kind: 'redirect',
      location: '/mtg-score/docs/',
    });
  });

  it('serves exact files and .html extensions', () => {
    expect(resolveGhPagesPath(dist, BASE, '/mtg-score/assets/app.js')).toMatchObject({
      kind: 'file',
      urlPath: '/mtg-score/assets/app.js',
    });
    expect(resolveGhPagesPath(dist, BASE, '/mtg-score/about')).toMatchObject({
      kind: 'file',
      urlPath: '/mtg-score/about.html',
    });
  });

  it('returns notFound for SPA deep links and missing files', () => {
    expect(resolveGhPagesPath(dist, BASE, '/mtg-score/r/123456')).toEqual({ kind: 'notFound' });
    expect(resolveGhPagesPath(dist, BASE, '/mtg-score/settings')).toEqual({ kind: 'notFound' });
    expect(resolveGhPagesPath(dist, BASE, '/mtg-score/assets/missing.js')).toEqual({
      kind: 'notFound',
    });
    expect(resolveGhPagesPath(dist, BASE, '/mtg-score/nothing/')).toEqual({ kind: 'notFound' });
  });

  it('never escapes the dist folder and survives bad encoding', () => {
    expect(resolveGhPagesPath(dist, BASE, '/mtg-score/..%2F..%2Fetc%2Fpasswd')).toEqual({
      kind: 'notFound',
    });
    expect(resolveGhPagesPath(dist, BASE, '/mtg-score/%E0%A4%A')).toEqual({ kind: 'notFound' });
  });

  it('works with a root base', () => {
    expect(resolveGhPagesPath(dist, '/', '/')).toMatchObject({ kind: 'file' });
  });
});

describe('ghPages404 (build)', () => {
  it('copies index.html to 404.html after writing the bundle', () => {
    const plugin = ghPages404();
    expect(plugin.apply).toBe('build');
    (plugin.configResolved as (c: ResolvedConfig) => void)({
      root,
      build: { outDir: 'dist' },
    } as ResolvedConfig);
    (plugin.writeBundle as () => void)();
    expect(readFileSync(join(dist, '404.html'), 'utf8')).toBe('<p>index</p>');
  });
});

type Handler = (req: FakeReq, res: FakeRes, next: () => void) => void;
type FakeReq = { method?: string; url?: string };
type FakeRes = {
  statusCode: number;
  headers: Record<string, string>;
  body: Buffer | string | undefined;
  ended: boolean;
  setHeader(name: string, value: string): void;
  end(body?: Buffer | string): void;
};

function previewHandler(): Handler {
  let handler: Handler | undefined;
  const server = {
    config: { root, base: BASE, build: { outDir: 'dist' } },
    middlewares: {
      use: (fn: Handler) => {
        handler = fn;
      },
    },
  };
  (ghPagesPreview().configurePreviewServer as (s: PreviewServer) => void)(
    server as unknown as PreviewServer,
  );
  if (!handler) throw new Error('middleware not registered');
  return handler;
}

function run(handler: Handler, req: FakeReq) {
  const res: FakeRes = {
    statusCode: 200,
    headers: {},
    body: undefined,
    ended: false,
    setHeader(name, value) {
      this.headers[name] = value;
    },
    end(body) {
      this.body = body;
      this.ended = true;
    },
  };
  const next = vi.fn();
  handler(req, res, next);
  return { res, next, req };
}

describe('ghPagesPreview (vite preview middleware)', () => {
  it('serves 404.html with status 404 for SPA deep links', () => {
    writeFileSync(join(dist, '404.html'), '<p>fallback</p>');
    const { res, next } = run(previewHandler(), { method: 'GET', url: '/mtg-score/r/123456?x=1' });
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(404);
    expect(res.headers['Content-Type']).toBe('text/html; charset=utf-8');
    expect(String(res.body)).toBe('<p>fallback</p>');
  });

  it('answers HEAD without a body', () => {
    const { res } = run(previewHandler(), { method: 'HEAD', url: '/mtg-score/r/123456' });
    expect(res.statusCode).toBe(404);
    expect(res.ended).toBe(true);
    expect(res.body).toBeUndefined();
  });

  it('rewrites known files for the static middleware and keeps the query', () => {
    const { next, req } = run(previewHandler(), { method: 'GET', url: '/mtg-score/about?q=1' });
    expect(next).toHaveBeenCalledTimes(1);
    expect(req.url).toBe('/mtg-score/about.html?q=1');
  });

  it('redirects the bare base', () => {
    const { res } = run(previewHandler(), { method: 'GET', url: '/mtg-score?display' });
    expect(res.statusCode).toBe(301);
    expect(res.headers.Location).toBe('/mtg-score/?display');
  });

  it('passes through other methods, outside paths and a missing 404.html', () => {
    const handler = previewHandler();
    expect(run(handler, { method: 'POST', url: '/mtg-score/x' }).next).toHaveBeenCalled();
    expect(run(handler, { method: 'GET', url: '/other' }).next).toHaveBeenCalled();
    expect(run(handler, { url: undefined }).next).toHaveBeenCalled();
    expect(run(handler, { method: 'GET', url: undefined }).next).toHaveBeenCalled(); // '/' is outside the base
    rmSync(join(dist, '404.html'));
    expect(run(handler, { method: 'GET', url: '/mtg-score/r/123456' }).next).toHaveBeenCalled();
  });
});
