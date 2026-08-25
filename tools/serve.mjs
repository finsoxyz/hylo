#!/usr/bin/env node
// Static server for the smoke tests. No dependencies.
//
// It serves the repository under a subpath, mirroring the GitHub Pages project
// site at https://username.github.io/gradation/. That is where a leading slash
// in a src, href or import actually breaks, so testing against the subpath
// catches the failure the linter's rule 4 exists to prevent.
//
// ES modules cannot load over file://, so the smoke tests need a server even
// though the shipped site itself has no build step and no server requirement.
//
// Dev only. Never imported by the site.

import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

export const BASE_PATH = process.env.GRADATION_BASE_PATH ?? '/gradation/';
export const PORT = Number(process.env.GRADATION_PORT ?? 4173);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

const server = createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  let pathname = decodeURIComponent(url.pathname);

  // A browser asks for a favicon on its own, without the page requesting it,
  // and it asks at the origin root rather than under the subpath whenever the
  // page declares no icon of its own. The site ships none, so that request
  // 404s, and the 404 lands in the console as a page error which fails the
  // "renders with no console errors" assertion in the specs. That assertion is
  // about resources the page asked for, and this is not one of them. 204 is
  // what a host with no icon should answer. Checked before the subpath guard,
  // because the root request never reaches it, and only while no icon exists,
  // so a real favicon.ico added later is served normally.
  if (pathname === '/favicon.ico' || pathname === `${BASE_PATH}favicon.ico`) {
    if (!existsSync(join(ROOT, 'favicon.ico'))) {
      res.writeHead(204);
      res.end();
      return;
    }
  }

  if (pathname === BASE_PATH.replace(/\/$/, '')) {
    res.writeHead(302, { Location: BASE_PATH });
    res.end();
    return;
  }

  if (!pathname.startsWith(BASE_PATH)) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end(`not found. the site is served under ${BASE_PATH}`);
    return;
  }

  pathname = pathname.slice(BASE_PATH.length);
  if (pathname === '' || pathname.endsWith('/')) pathname += 'index.html';

  const target = join(ROOT, normalize(pathname));

  // The site may not exist yet. Answer the entry point with a real 200 so that
  // Playwright's webServer readiness check succeeds and the smoke tests can
  // skip themselves with a stated reason rather than the run timing out.
  if (pathname === 'index.html' && !existsSync(target)) {
    res.writeHead(200, { 'Content-Type': TYPES['.html'] });
    res.end('<!doctype html><meta charset="utf-8"><title>no site yet</title>');
    return;
  }

  if (!target.startsWith(ROOT + sep) || !existsSync(target) || !statSync(target).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('not found');
    return;
  }

  res.writeHead(200, {
    'Content-Type': TYPES[extname(target).toLowerCase()] ?? 'application/octet-stream',
    'Cache-Control': 'no-store',
  });
  createReadStream(target).pipe(res);
});

server.listen(PORT, () => {
  console.log(`serving ${ROOT} at http://localhost:${PORT}${BASE_PATH}`);
});
