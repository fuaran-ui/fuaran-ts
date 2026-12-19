// The browser renderer benchmark (Phase 3057): `<FuaranRenderer>` over the five shared surfaces in
// `surfaces.mjs`, timed in a real headless browser. `page.mjs` is the in-page measurement; this
// file bundles it (against the BUILT renderer, `../dist`, so run `pnpm build` first), serves it,
// drives the browser, summarises the samples, refuses a run that did no work, and prints the
// reading. The method mirrors the .NET renderer benchmark (Phase 2529) and is described in
// docs/RENDERER-BENCHMARKS.md.
//
//   node bench/render.bench.mjs [--samples N] [--surfaces a,b] [--out reading.json]
//
// The browser is `playwright-core`'s Chromium, launched by `FUARAN_BROWSER` (an executable path)
// when it is set and by Playwright channel `FUARAN_BENCH_BROWSER` (default `chromium`) otherwise.

import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { cpus, platform, release, tmpdir, totalmem } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { chromium } from 'playwright-core';
import { build } from 'tsup';

import { summarise } from './surfaces.mjs';

const here = dirname(fileURLToPath(import.meta.url));
// `pnpm bench -- --samples 10` forwards the separator itself; it carries no argument.
const { values: args } = parseArgs({
  args: process.argv.slice(2).filter((a) => a !== '--'),
  options: {
    samples: { type: 'string', default: '30' },
    surfaces: { type: 'string', default: '' },
    out: { type: 'string' },
  },
});
const samples = Number(args.samples);
if (!Number.isInteger(samples) || samples < 1)
  throw new Error('--samples must be a positive integer');
if (!existsSync(join(here, '..', 'dist', 'index.js'))) {
  console.error('the renderer is not built: run `pnpm build` first');
  process.exit(1);
}
const executablePath = process.env.FUARAN_BROWSER;
if (executablePath !== undefined && !existsSync(executablePath)) {
  console.error(`FUARAN_BROWSER names no file: ${executablePath}`);
  process.exit(1);
}

// ─── Bundle the page ───────────────────────────────────────────────────────

// React's production PROFILING build stands in for `react-dom/client` (the renderer's only DOM
// import), so the Profiler reports its durations at production speed. It requires `react-dom`
// itself for the shared internals, so the bare specifier is left alone.
const profilingDom = createRequire(import.meta.url).resolve('react-dom/profiling');
const profiling = {
  name: 'react-dom-profiling',
  setup(b) {
    b.onResolve({ filter: /^react-dom\/client$/ }, () => ({ path: profilingDom }));
  },
};
const dist = await mkdtemp(join(tmpdir(), 'fuaran-render-bench-'));
await build({
  config: false,
  silent: true,
  entry: { page: join(here, 'page.mjs') },
  outDir: dist,
  format: ['esm'],
  platform: 'browser',
  target: 'es2022',
  noExternal: [/.*/],
  splitting: false,
  sourcemap: false,
  minify: false,
  dts: false,
  define: { 'process.env.NODE_ENV': '"production"' },
  esbuildPlugins: [profiling],
});
const css = await readFile(join(here, '..', 'css', 'fuaran.css'));
const files = {
  '/': [
    'text/html',
    '<!doctype html><link rel="stylesheet" href="/fuaran.css"><script type="module" src="/page.js"></script>',
  ],
  '/page.js': ['text/javascript', await readFile(join(dist, 'page.js'))],
  '/fuaran.css': ['text/css', css],
};

// Cross-origin isolation raises performance.now() to 5 microsecond resolution.
const server = createServer((req, res) => {
  const file = files[new URL(req.url, 'http://localhost').pathname];
  if (file === undefined) return void res.writeHead(404).end();
  res.writeHead(200, {
    'content-type': file[0],
    'cross-origin-opener-policy': 'same-origin',
    'cross-origin-embedder-policy': 'require-corp',
  });
  res.end(file[1]);
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));

// ─── Drive the browser ─────────────────────────────────────────────────────

const browser = await chromium.launch({
  ...(executablePath !== undefined
    ? { executablePath }
    : { channel: process.env.FUARAN_BENCH_BROWSER ?? 'chromium' }),
  headless: true,
  args: ['--js-flags=--expose-gc'],
});
let raw;
let environment;
let browserVersion;
const consoleErrors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
  page.on('pageerror', (e) => consoleErrors.push(String(e)));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page
    .waitForFunction(() => typeof window.__runBench === 'function', null, { timeout: 30000 })
    .catch((e) => {
      console.error(consoleErrors.join('\n'));
      throw e;
    });
  environment = await page.evaluate(() => ({
    crossOriginIsolated: self.crossOriginIsolated,
    gc: typeof globalThis.gc === 'function',
  }));
  page.setDefaultTimeout(0);
  raw = await page.evaluate(([n, o]) => window.__runBench(n, o), [samples, args.surfaces]);
} finally {
  browserVersion = browser.version();
  await browser.close();
  server.close();
  await rm(dist, { recursive: true, force: true });
}

// ─── Summarise, refuse, report ─────────────────────────────────────────────

const summariseAll = (columns) =>
  Object.fromEntries(Object.entries(columns).map(([name, values]) => [name, summarise(values)]));
const surfaces = raw.map((s) => ({
  surface: s.surface,
  fullRender: summariseAll(s.fullRender),
  write: { ...summariseAll(s.write.samples), matchesFresh: s.write.matchesFresh },
  structural: summariseAll(s.structural.samples),
  mutationsPerUpdate: { write: s.write.mutations, structural: s.structural.mutations },
}));

// A run that skipped its work measures nothing.
const refuse = [];
for (const s of surfaces) {
  if (s.fullRender.elements.median < 100)
    refuse.push(`${s.surface}: a full render built ${s.fullRender.elements.median} elements`);
  if (s.fullRender.commits.min < 1) refuse.push(`${s.surface}: a full render committed nothing`);
  if (s.write.commits.min < 1) refuse.push(`${s.surface}: a write re-rendered nothing`);
  if (s.write.domChanged.min < 1) refuse.push(`${s.surface}: a write left the DOM unchanged`);
  if (s.mutationsPerUpdate.write.total < 1)
    refuse.push(`${s.surface}: a write mutated no DOM node`);
  if (!s.write.matchesFresh)
    refuse.push(`${s.surface}: the written surface differs from a fresh render`);
  if (s.structural.elementsMoved.min < 1)
    refuse.push(`${s.surface}: the structural change moved no element`);
}
if (!environment.crossOriginIsolated)
  refuse.push('the page is not cross-origin isolated: the clock is coarse');
if (!environment.gc) refuse.push("gc is not exposed: samples would carry each other's garbage");
if (consoleErrors.length > 0)
  refuse.push(`the page logged ${consoleErrors.length} error(s): ${consoleErrors[0]}`);

const reading = {
  machine: {
    cpu: cpus()[0].model,
    logicalCores: cpus().length,
    memoryGiB: Math.round(totalmem() / 2 ** 30),
    os: `${platform()} ${release()}`,
    node: process.version,
    browser: browserVersion,
  },
  samples,
  surfaces,
};

const m = (x) => x?.median ?? '-';
console.log(
  '| Surface | Operation | total ms | script ms | reactRender ms | layout ms | commits | mutations |',
);
console.log('|---|---|---|---|---|---|---|---|');
for (const s of surfaces)
  for (const op of ['fullRender', 'write', 'structural'])
    console.log(
      `| \`${s.surface}\` | \`${op}\` | ${m(s[op].total)} | ${m(s[op].script)} | ${m(s[op].reactRender)} | ` +
        `${m(s[op].layout)} | ${m(s[op].commits)} | ${s.mutationsPerUpdate[op]?.total ?? '-'} |`,
    );
console.log(`browser ${browserVersion}, ${samples} samples, medians`);
if (args.out) {
  await writeFile(args.out, JSON.stringify(reading, null, 2) + '\n');
  console.log(`wrote ${args.out}`);
}
if (refuse.length > 0) {
  console.error(refuse.join('\n'));
  process.exitCode = 1;
}
