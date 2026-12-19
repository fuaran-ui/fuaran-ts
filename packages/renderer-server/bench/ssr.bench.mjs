// The SSR renderer benchmark (Phase 3057): `renderToHtml` over the five shared surfaces in
// `../../renderer/bench/surfaces.mjs`, timed in Node. Three operations per surface, each a full
// `renderToHtml` call, because a string renderer has no retained tree to patch:
//
//   fullRender  the surface against empty sources
//   write       the surface after one write to its channel (alternating between two values)
//   structural  the surface with one child appended at its root, alternating with the original
//
// Per sample: wall-clock latency and the heap delta across the call (`heapUsed` after minus
// before, with a forced GC before the sample, so the figure is what one render allocates and has
// not yet released). Warm-up rounds run first, untimed: the JIT is a one-off no render pays.
//
//   node --expose-gc bench/ssr.bench.mjs [--samples N] [--surfaces a,b] [--out reading.json]
//
// It refuses (exit 1) a run that measured nothing: a surface whose markup is empty or carries
// fewer than 100 elements, a write that left the markup unchanged, or a structural change that
// added nothing. See docs/RENDERER-BENCHMARKS.md for the method and the reading.

import { writeFile } from 'node:fs/promises';
import { cpus, platform, release, totalmem } from 'node:os';
import { performance } from 'node:perf_hooks';
import { parseArgs } from 'node:util';

import * as charts from '@fuaran-ui/charts';
import { registerCharts } from '@fuaran-ui/renderer';
import { renderToHtml } from '@fuaran-ui/renderer-server';

import {
  buildSurfaces,
  selectSurfaces,
  summarise,
  written,
} from '../../renderer/bench/surfaces.mjs';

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
  throw new Error(`--samples must be a positive integer`);
if (typeof globalThis.gc !== 'function') {
  console.error(
    "gc is not exposed: run under `node --expose-gc`, or samples carry each other's garbage",
  );
  process.exit(1);
}

// A charting host registers the lowering once, before the first render.
registerCharts(charts);

const elementCount = (html) => (html.match(/<[a-zA-Z]/g) ?? []).length;

/** `render(i)` for warm-up rounds then `samples` timed rounds; raw columns per measure. */
const sampled = (render) => {
  for (let i = 0; i < Math.max(10, samples / 2); i++) render(i);
  const latency = [];
  const heapDelta = [];
  for (let i = 0; i < samples; i++) {
    globalThis.gc();
    const heap0 = process.memoryUsage().heapUsed;
    const t0 = performance.now();
    render(i);
    const t1 = performance.now();
    heapDelta.push((process.memoryUsage().heapUsed - heap0) / 1024);
    latency.push(t1 - t0);
  }
  return { latencyMs: summarise(latency), heapDeltaKiB: summarise(heapDelta) };
};

const surfaces = [];
const refuse = [];
for (const surface of selectSurfaces(buildSurfaces(), args.surfaces)) {
  const [first, second] = surface.values;
  const sourcesFor = (i) => written({}, surface, i % 2 === 0 ? first : second);
  const treeFor = (i) => (i % 2 === 0 ? surface.grown : surface.tree);

  // What each operation draws, once, so a run that did no work is refused.
  const plain = renderToHtml(surface.tree, {});
  const afterFirst = renderToHtml(surface.tree, { sources: sourcesFor(0) });
  const afterSecond = renderToHtml(surface.tree, { sources: sourcesFor(1) });
  const grown = renderToHtml(surface.grown, {});
  const elements = elementCount(plain);
  if (elements < 100) refuse.push(`${surface.name}: a full render drew ${elements} elements`);
  if (afterFirst === afterSecond) refuse.push(`${surface.name}: a write left the markup unchanged`);
  if (elementCount(grown) <= elements)
    refuse.push(`${surface.name}: the structural change added no element`);

  surfaces.push({
    surface: surface.name,
    markupLength: plain.length,
    elements,
    fullRender: sampled(() => renderToHtml(surface.tree, {})),
    write: sampled((i) => renderToHtml(surface.tree, { sources: sourcesFor(i) })),
    structural: sampled((i) => renderToHtml(treeFor(i), {})),
  });
}

const reading = {
  machine: {
    cpu: cpus()[0].model,
    logicalCores: cpus().length,
    memoryGiB: Math.round(totalmem() / 2 ** 30),
    os: `${platform()} ${release()}`,
    node: process.version,
  },
  samples,
  surfaces,
};

console.log(
  '| Surface | Elements | fullRender ms | write ms | structural ms | fullRender heap KiB |',
);
console.log('|---|---|---|---|---|---|');
for (const s of surfaces)
  console.log(
    `| \`${s.surface}\` | ${s.elements} | ${s.fullRender.latencyMs.median} | ${s.write.latencyMs.median} | ` +
      `${s.structural.latencyMs.median} | ${s.fullRender.heapDeltaKiB.median} |`,
  );
if (args.out) {
  await writeFile(args.out, JSON.stringify(reading, null, 2) + '\n');
  console.log(`wrote ${args.out}`);
}
if (refuse.length > 0) {
  console.error(refuse.join('\n'));
  process.exitCode = 1;
}
