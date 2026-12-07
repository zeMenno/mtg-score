/**
 * GitHub Pages behaviour for the build and for `vite preview`.
 *
 * - `ghPages404()` copies `index.html` to `404.html` after the build. GitHub Pages serves 404.html
 *   (status 404) for unknown paths, so SPA deep links such as `/mtg-score/r/123456` still boot the
 *   app on a first visit, before the service worker exists.
 * - `ghPagesPreview()` makes `vite preview` resolve paths the way GitHub Pages does (exact file,
 *   `.html` extension, directory `index.html`, directory redirect, else 404.html with status 404),
 *   instead of Vite's own SPA fallback, so e2e tests exercise the same path as production.
 */
import { copyFileSync, existsSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import type { Plugin, ResolvedConfig } from 'vite';

export type GhPagesResolution =
  | { kind: 'outside' }
  | { kind: 'file'; file: string; urlPath: string }
  | { kind: 'redirect'; location: string }
  | { kind: 'notFound' };

function isFile(path: string): boolean {
  return existsSync(path) && statSync(path).isFile();
}

function isDir(path: string): boolean {
  return existsSync(path) && statSync(path).isDirectory();
}

/**
 * Resolves a request path against `distDir`, served under `base` (e.g. "/mtg-score/"), using
 * GitHub Pages rules. `pathname` must not contain a query string.
 */
export function resolveGhPagesPath(
  distDir: string,
  base: string,
  pathname: string,
): GhPagesResolution {
  const baseNoSlash = base.replace(/\/$/, '');
  if (pathname === baseNoSlash && baseNoSlash !== '') {
    return { kind: 'redirect', location: base };
  }
  if (!pathname.startsWith(base)) return { kind: 'outside' };

  let rel: string;
  try {
    rel = decodeURIComponent(pathname.slice(base.length));
  } catch {
    return { kind: 'notFound' };
  }
  const root = resolve(distDir);
  const target = resolve(root, rel);
  const inside = relative(root, target);
  if (inside.startsWith('..') || inside.startsWith(sep)) return { kind: 'notFound' };

  const candidates: { file: string; urlPath: string }[] = [];
  if (rel === '' || rel.endsWith('/')) {
    candidates.push({ file: join(target, 'index.html'), urlPath: `${pathname}index.html` });
  } else {
    if (isDir(target)) return { kind: 'redirect', location: `${pathname}/` };
    candidates.push({ file: target, urlPath: pathname });
    candidates.push({ file: `${target}.html`, urlPath: `${pathname}.html` });
  }
  const hit = candidates.find((c) => isFile(c.file));
  return hit ? { kind: 'file', ...hit } : { kind: 'notFound' };
}

/** Build plugin: emits dist/404.html as a copy of dist/index.html. */
export function ghPages404(): Plugin {
  let config: ResolvedConfig;
  return {
    name: 'mtg-score:gh-pages-404',
    apply: 'build',
    enforce: 'post',
    configResolved(resolved) {
      config = resolved;
    },
    writeBundle() {
      const outDir = resolve(config.root, config.build.outDir);
      copyFileSync(join(outDir, 'index.html'), join(outDir, '404.html'));
    },
  };
}

/** Preview plugin: GitHub Pages path resolution and 404.html fallback for `vite preview`. */
export function ghPagesPreview(): Plugin {
  return {
    name: 'mtg-score:gh-pages-preview',
    configurePreviewServer(server) {
      const { config } = server;
      const distDir = resolve(config.root, config.build.outDir);
      server.middlewares.use((req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          next();
          return;
        }
        const url = new URL(req.url ?? '/', 'http://localhost');
        const result = resolveGhPagesPath(distDir, config.base, url.pathname);
        if (result.kind === 'outside') {
          next();
        } else if (result.kind === 'file') {
          // Let Vite's static middleware serve it (it does not try `.html` extensions itself).
          req.url = result.urlPath + url.search;
          next();
        } else if (result.kind === 'redirect') {
          res.statusCode = 301;
          res.setHeader('Location', result.location + url.search);
          res.end();
        } else {
          const page = join(distDir, '404.html');
          if (!isFile(page)) {
            next();
            return;
          }
          res.statusCode = 404;
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache');
          if (req.method === 'HEAD') res.end();
          else res.end(readFileSync(page));
        }
      });
    },
  };
}
