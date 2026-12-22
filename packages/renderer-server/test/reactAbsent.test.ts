// ============================================================================
//  @fuaran-ui/renderer-server — React-free runtime guarantee & no local copies
//  (Phase 2045).
//
//  1. The three copied modules (`bindings.ts`, `classNames.ts`,
//     `accessibility.ts`) are deleted; no module under `src/` calls itself a
//     copy of a renderer module, and none imports the React root barrel
//     `@fuaran-ui/renderer` (only its React-free subpaths).
//  2. Both built bundles (`dist/index.js` and `dist/index.cjs`) load and render
//     a tree (exercising bindings, classNames, accessibility, fragments, and a
//     sorted/paged grid with a toned pill) inside a child Node process where
//     `react` and `react-dom` are unresolvable.
// ============================================================================

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = join(packageRoot, 'src');

describe('@fuaran-ui/renderer-server is React-free with no copied renderer modules (Phase 2045)', () => {
  it('deletes the three copied modules and leaves no copy-header or root-barrel import in src/', () => {
    for (const deleted of ['bindings.ts', 'classNames.ts', 'accessibility.ts']) {
      expect(existsSync(join(srcDir, deleted)), `${deleted} deleted`).toBe(false);
    }
    const files = readdirSync(srcDir).filter((f) => f.endsWith('.ts'));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const text = readFileSync(join(srcDir, file), 'utf8');
      const header = text.split('\n').slice(0, 20).join('\n');
      expect(header, `${file} header`).not.toMatch(
        /verbatim copy|behavioural twin of @fuaran-ui\/renderer/i,
      );
      // Only React-free `@fuaran-ui/renderer/*` subpaths may be imported, never the root barrel.
      expect(text, `${file} root barrel import`).not.toMatch(/from\s+['"]@fuaran-ui\/renderer['"]/);
    }
  });

  it('the built ESM and CJS entries load and render with react and react-dom unresolvable', () => {
    for (const file of ['dist/index.js', 'dist/index.cjs']) {
      expect(existsSync(resolve(packageRoot, file)), `${file} is built`).toBe(true);
    }
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', BUILT_LEG], {
      cwd: packageRoot,
      encoding: 'utf8',
    });
    expect(child.stderr).toBe('');
    expect(child.status).toBe(0);
    expect(child.stdout.trim().split('\n')).toEqual(['esm ok', 'cjs ok']);
  });
});

const BUILT_LEG = String.raw`
import { register, createRequire } from 'node:module';
import Module from 'node:module';

const refuse = (s) =>
  s === 'react' || s.startsWith('react/') || s === 'react-dom' || s.startsWith('react-dom/');

register('data:text/javascript,' + encodeURIComponent(
  "export async function resolve(s, c, next) {" +
  "  if (s === 'react' || s.startsWith('react/') || s === 'react-dom' || s.startsWith('react-dom/')) {" +
  "    const e = new Error('Cannot find package ' + s); e.code = 'ERR_MODULE_NOT_FOUND'; throw e; }" +
  "  return next(s, c); }"));

const original = Module._resolveFilename;
Module._resolveFilename = function (s, ...rest) {
  if (refuse(s)) {
    const e = new Error('Cannot find module ' + s); e.code = 'MODULE_NOT_FOUND'; throw e;
  }
  return original.call(this, s, ...rest);
};

const require = createRequire(import.meta.url);
const { defaults } = await import('@fuaran-ui/schema');

const tree = {
  id: 'root',
  kind: {
    kind: 'Layout',
    layout: {
      kind: 'Box',
      spec: {
        role: 'Group',
        layout: { kind: 'Auto' },
        children: [
          {
            id: 'frag-decl',
            kind: {
              kind: 'FragmentDecl',
              spec: {
                name: 'badge',
                body: {
                  id: 'inner',
                  kind: {
                    kind: 'Display',
                    display: {
                      kind: 'Text',
                      spec: { text: { kind: 'Literal', value: 'Hello SSR' } },
                    },
                  },
                  state: defaults.stateBehaviour(),
                  style: defaults.style,
                },
              },
            },
            state: defaults.stateBehaviour(),
            style: defaults.style,
          },
          {
            id: 'frag-ref',
            kind: { kind: 'FragmentRef', spec: { name: 'badge' } },
            state: defaults.stateBehaviour(),
            style: defaults.style,
          },
          {
            id: 'grid',
            kind: {
              kind: 'Visualisation',
              visualisation: {
                kind: 'Grid',
                spec: {
                  source: {
                    kind: 'Static',
                    value: [
                      { name: 'Beta', status: 'warn' },
                      { name: 'Alpha', status: 'ok' },
                    ],
                  },
                  defaultSort: { column: 0, direction: 'asc' },
                  pageSize: 1,
                  pageStateKey: 'p',
                  columns: [
                    { label: 'Name', field: 'name', format: { kind: 'None' }, kind: { kind: 'Text' } },
                    {
                      label: 'Status',
                      field: 'status',
                      format: { kind: 'None' },
                      kind: {
                        kind: 'TonedPill',
                        field: 'status',
                        map: { ok: 'Success', warn: 'Warning' },
                        defaultTone: 'Default',
                      },
                    },
                  ],
                },
              },
            },
            state: defaults.stateBehaviour(),
            style: defaults.style,
          },
        ],
      },
    },
  },
  accessibility: { label: { kind: 'Static', value: 'Main region' } },
  state: defaults.stateBehaviour(),
  style: defaults.style,
};

const check = (label, server) => {
  const html = server.renderToHtml(tree);
  if (!html.includes('aria-label="Main region"')) throw new Error(label + ': missing aria-label');
  if (!html.includes('Hello SSR')) throw new Error(label + ': missing fragment body');
  if (!html.includes('Alpha')) throw new Error(label + ': missing sorted first-page row');
  if (html.includes('Beta')) throw new Error(label + ': second-page row leaked onto page 1');
  if (!html.includes('fuaran-pill-success')) throw new Error(label + ': missing toned pill');
  console.log(label + ' ok');
};

check('esm', await import('./dist/index.js'));
check('cjs', require('./dist/index.cjs'));
`;
