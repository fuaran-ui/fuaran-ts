// The in-page half of the browser renderer benchmark (Phase 3057). `render.bench.mjs` bundles
// this file with React's production PROFILING build (so the Profiler reports render-phase
// durations at production speed), serves it cross-origin isolated (5 microsecond clock), and calls
// `window.__runBench(samples, only)`. This file measures; the driver summarises and refuses.
//
// Three operations per surface, each mounted through `<FuaranRenderer>` inside a React Profiler:
//
//   fullRender  a first mount of the surface into a fresh root
//   write       one write to the surface's channel on a mounted surface: a re-render with new
//               `sources`, which is how a host hands this renderer a state, filter or selection
//   structural  one re-render that appends a child at the root, or removes it again
//
// Per sample: `script` (the `flushSync` that renders and commits), `reactRender` (the Profiler's
// `actualDuration`), `commit` (script less reactRender), `layout` (forcing layout after the
// commit; paint is not measured), `total` (script + layout), `commits` (Profiler commits) and
// what the sample changed (`elements`, `domChanged`, `elementsMoved`). A GC is forced before every
// sample and warm-up rounds run first. DOM mutation records per update are tallied in a separate,
// unsampled pass, because an observer is a cost on the path it watches.

import * as charts from '@fuaran-ui/charts';
import { Profiler, createElement } from 'react';

import { createRoot, flushSync } from 'react-dom/client';

import { FuaranRenderer, permissiveEgress, registerCharts } from '../dist/index.js';
import { buildSurfaces, selectSurfaces, written } from './surfaces.mjs';

registerCharts(charts);

let renderPhaseMs = 0;
let commitCount = 0;
const onRender = (_id, _phase, actual) => {
  renderPhaseMs += actual;
  commitCount += 1;
};
const resetProfile = () => {
  renderPhaseMs = 0;
  commitCount = 0;
};

const view = (tree, sources) =>
  createElement(
    Profiler,
    { id: 'bench', onRender },
    createElement(FuaranRenderer, { tree, sources, egressPolicy: permissiveEgress }),
  );

const newContainer = () => document.body.appendChild(document.createElement('div'));
const elementCount = (container) => container.querySelectorAll('*').length;
const collectGarbage = () => globalThis.gc?.();

const mount = (tree, sources) => {
  const container = newContainer();
  const root = createRoot(container);
  flushSync(() => root.render(view(tree, sources)));
  flushSync(() => {}); // mount effects settle before a sample
  return { root, container };
};
const unmount = ({ root, container }) => {
  flushSync(() => root.unmount());
  container.remove();
};

/** Raw samples per column, after warm-up rounds no sample pays for. */
const sampled = (samples, body) => {
  for (let i = 0; i < Math.max(10, samples / 2); i++) body();
  const columns = {};
  for (let i = 0; i < samples; i++) {
    collectGarbage();
    for (const [name, value] of Object.entries(body())) (columns[name] ??= []).push(value);
  }
  return columns;
};

/** One update with the stages timed around it. */
const timedUpdate = (container, update) => {
  resetProfile();
  const t0 = performance.now();
  flushSync(update);
  const t1 = performance.now();
  void container.offsetHeight;
  const t2 = performance.now();
  return {
    total: t2 - t0,
    script: t1 - t0,
    reactRender: renderPhaseMs,
    commit: t1 - t0 - renderPhaseMs,
    layout: t2 - t1,
    commits: commitCount,
  };
};

const mutationsOf = (container, update) => {
  const observer = new MutationObserver(() => {});
  observer.observe(container, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });
  update();
  const records = observer.takeRecords();
  observer.disconnect();
  const tally = { total: records.length };
  for (const r of records) {
    const k = `${r.type}:${r.attributeName ?? r.target.nodeName}`;
    tally[k] = (tally[k] ?? 0) + 1;
  }
  return tally;
};

const fullRender = (surface, samples) =>
  sampled(samples, () => {
    const container = newContainer();
    const root = createRoot(container);
    const stages = timedUpdate(container, () => root.render(view(surface.tree, {})));
    const elements = elementCount(container);
    unmount({ root, container });
    return { ...stages, elements };
  });

const write = (surface, samples) => {
  const mounted = mount(surface.tree, {});
  const { root, container } = mounted;
  let useSecond = false;
  let sources = {};
  const next = () => {
    sources = written(sources, surface, surface.values[useSecond ? 1 : 0]);
    useSecond = !useSecond;
    return sources;
  };
  const result = sampled(samples, () => {
    const before = container.textContent;
    const s = next();
    const stages = timedUpdate(container, () => root.render(view(surface.tree, s)));
    return { ...stages, domChanged: container.textContent === before ? 0 : 1 };
  });
  // The surface after its last write against a fresh mount of the same sources.
  const fresh = mount(surface.tree, sources);
  const matchesFresh = container.innerHTML === fresh.container.innerHTML;
  unmount(fresh);
  const mutations = mutationsOf(container, () => {
    const s = next();
    flushSync(() => root.render(view(surface.tree, s)));
  });
  unmount(mounted);
  return { samples: result, mutations, matchesFresh };
};

const structural = (surface, samples) => {
  const mounted = mount(surface.tree, {});
  const { root, container } = mounted;
  let grow = true;
  const next = () => {
    const tree = grow ? surface.grown : surface.tree;
    grow = !grow;
    return tree;
  };
  const result = sampled(samples, () => {
    const before = elementCount(container);
    const tree = next();
    const stages = timedUpdate(container, () => root.render(view(tree, {})));
    return { ...stages, elementsMoved: Math.abs(elementCount(container) - before) };
  });
  const mutations = mutationsOf(container, () => {
    const tree = next();
    flushSync(() => root.render(view(tree, {})));
  });
  unmount(mounted);
  return { samples: result, mutations };
};

window.__runBench = (samples, only) =>
  selectSurfaces(buildSurfaces(), only).map((surface) => ({
    surface: surface.name,
    fullRender: fullRender(surface, samples),
    write: write(surface, samples),
    structural: structural(surface, samples),
  }));
