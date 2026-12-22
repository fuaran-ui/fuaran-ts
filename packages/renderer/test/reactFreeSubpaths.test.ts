// ============================================================================
//  Phase 2045 — React-free renderer subpaths (`./bindings`, `./classNames`,
//  `./accessibility`, `./treeModel`).
//
//  Every subpath `@fuaran-ui/renderer-server` imports must be declared in
//  `package.json` `exports`, built by `tsup.config.ts`, free of any static
//  transitive value import of `react` / `react-dom` (or `.tsx` modules), and
//  loadable in a Node process where `react` and `react-dom` are unresolvable.
// ============================================================================

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const packageDir = resolve(here, '..');
const srcDir = join(packageDir, 'src');

const SUBPATHS = [
  { exportKey: './bindings', stem: 'bindings' },
  { exportKey: './classNames', stem: 'classNames' },
  { exportKey: './accessibility', stem: 'accessibility' },
  { exportKey: './treeModel', stem: 'treeModel' },
] as const;

/** The VALUE imports/re-exports of a module (type-only and dynamic `import()` excluded). */
const staticValueImports = (file: string): string[] => {
  const text = readFileSync(file, 'utf8');
  const specs: string[] = [];
  const re = /^(?:import|export)\s+(type\s+)?(?:[^'";]*?\sfrom\s+)?'([^']+)'/gms;
  for (let m = re.exec(text); m !== null; m = re.exec(text)) {
    if (m[1] === undefined) specs.push(m[2]!);
  }
  return specs;
};

const resolveLocal = (from: string, spec: string): string | undefined => {
  const base = resolve(dirname(from), spec).replace(/\.js$/, '');
  for (const ext of ['.ts', '.tsx']) if (existsSync(base + ext)) return base + ext;
  return undefined;
};

const staticGraph = (entry: string): { modules: Set<string>; packages: Set<string> } => {
  const modules = new Set<string>();
  const packages = new Set<string>();
  const visit = (file: string): void => {
    if (modules.has(file)) return;
    modules.add(file);
    for (const spec of staticValueImports(file)) {
      if (spec.startsWith('.')) {
        const next = resolveLocal(file, spec);
        if (next !== undefined) visit(next);
      } else packages.add(spec);
    }
  };
  visit(entry);
  return { modules, packages };
};

const isReactPackage = (pkg: string): boolean =>
  pkg === 'react' ||
  pkg.startsWith('react/') ||
  pkg === 'react-dom' ||
  pkg.startsWith('react-dom/');

describe('React-free renderer subpaths (Phase 2045)', () => {
  it('declares all four subpaths in package.json exports and tsup.config.ts', () => {
    const pkg = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'));
    const tsup = readFileSync(join(packageDir, 'tsup.config.ts'), 'utf8');
    for (const { exportKey, stem } of SUBPATHS) {
      expect(pkg.exports[exportKey], exportKey).toEqual({
        types: `./dist/${stem}.d.ts`,
        import: `./dist/${stem}.js`,
        require: `./dist/${stem}.cjs`,
      });
      expect(tsup, exportKey).toContain(`'src/${stem}.ts'`);
    }
  });

  it('declares react and react-dom as optional peers for React-free subpath consumers', () => {
    const pkg = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'));
    expect(pkg.peerDependencies.react).toBeDefined();
    expect(pkg.peerDependencies['react-dom']).toBeDefined();
    expect(pkg.peerDependenciesMeta.react?.optional).toBe(true);
    expect(pkg.peerDependenciesMeta['react-dom']?.optional).toBe(true);
  });

  it.each(SUBPATHS)(
    '$exportKey has no react / react-dom or .tsx module in its transitive source graph',
    ({ stem }) => {
      const { modules, packages } = staticGraph(join(srcDir, `${stem}.ts`));
      const reactDeps = [...packages].filter(isReactPackage);
      expect(reactDeps).toEqual([]);
      const tsxModules = [...modules].filter((m) => m.endsWith('.tsx'));
      expect(tsxModules).toEqual([]);
    },
  );

  it('built ESM and CJS outputs for all four subpaths load and execute with react unresolvable', () => {
    for (const { stem } of SUBPATHS) {
      for (const ext of ['.js', '.cjs', '.d.ts']) {
        expect(existsSync(join(packageDir, 'dist', `${stem}${ext}`)), `dist/${stem}${ext}`).toBe(
          true,
        );
      }
    }
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', BUILT_SUBPATHS_CHECK], {
      cwd: packageDir,
      encoding: 'utf8',
    });
    expect(child.stderr).toBe('');
    expect(child.status).toBe(0);
    expect(child.stdout.trim().split('\n')).toEqual([
      'bindings ok',
      'classNames ok',
      'accessibility ok',
      'treeModel ok',
    ]);
  });

  it('registerCharts shares one slot between the root barrel and ./treeModel', async () => {
    const charts = await import('@fuaran-ui/charts');
    const root = await import('../src/index.js');
    const treeModel = await import('../src/treeModel.js');
    const prev = root.registeredCharts();
    try {
      treeModel.registerCharts(charts);
      expect(root.registeredCharts()).toBe(charts);
      root.registerCharts(null);
      expect(treeModel.registeredCharts()).toBeNull();
    } finally {
      root.registerCharts(prev);
    }
  });
});

const BUILT_SUBPATHS_CHECK = String.raw`
import { register, createRequire } from 'node:module';
import Module from 'node:module';

const isReact = (s) =>
  s === 'react' || s.startsWith('react/') || s === 'react-dom' || s.startsWith('react-dom/');

register('data:text/javascript,' + encodeURIComponent(
  "export async function resolve(s, c, next) {" +
  "  if (s === 'react' || s.startsWith('react/') || s === 'react-dom' || s.startsWith('react-dom/')) {" +
  "    const e = new Error('Cannot find package ' + s); e.code = 'ERR_MODULE_NOT_FOUND'; throw e; }" +
  "  return next(s, c); }"));

const original = Module._resolveFilename;
Module._resolveFilename = function (s, ...rest) {
  if (isReact(s)) {
    const e = new Error('Cannot find module ' + s); e.code = 'MODULE_NOT_FOUND'; throw e;
  }
  return original.call(this, s, ...rest);
};

const require = createRequire(import.meta.url);

const check = async (stem, requiredExports) => {
  const esm = await import('./dist/' + stem + '.js');
  const cjs = require('./dist/' + stem + '.cjs');
  for (const name of requiredExports) {
    if (typeof esm[name] !== 'function') throw new Error(stem + ' esm missing ' + name);
    if (typeof cjs[name] !== 'function') throw new Error(stem + ' cjs missing ' + name);
  }
  console.log(stem + ' ok');
};

await check('bindings', ['resolve', 'tryResolve', 'renderText', 'formatNumber', 'renderCellValue', 'withUnit']);
await check('classNames', ['nodeClassName', 'kindClass', 'styleClassName', 'toneVar']);
await check('accessibility', ['accessibilityAttributes', 'forwardsToSemanticElement', 'partitionExtraAttributes']);
await check('treeModel', [
  'collectFragments',
  'namespaceNode',
  'containsUnwiredAction',
  'effectiveSortDescriptor',
  'sortRowsByDescriptor',
  'sliceRowsToPage',
  'gridPage',
  'gridWindow',
  'tonedPillOf',
  'deterministicCorrelationId',
  'registerCharts',
  'registeredCharts',
]);
`;
