// ============================================================================
//  Phase 3221 — the declared narrow-screen column rules and the shipped sheets
//  cannot drift apart unnoticed.
//
//  `narrowColumnRules` states, as data, what the reference stylesheet's
//  narrow-screen rules do to a grid's or a masonry's column count. The sheets
//  are a byte-copy of the canonical sheet, so this test is where a change to
//  those rules meets the declaration:
//
//   1. every `!important` declaration under a `max-width` condition, in either
//      packaged sheet, is a declared row (a new collapse rule reddens here);
//   2. every declared row is a rule in both sheets, with its media condition,
//      property and value, in the declared order;
//   3. each row's `fromCount` is what its selectors actually match, read by the
//      DOM's own selector engine over the classes every host emits — so a
//      selector rewrite that changes which layouts collapse reddens here, and
//      one that does not stays green;
//   4. each row's `columns` and `maxWidth` agree with its value and condition.
// ============================================================================

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { narrowColumnRules, type NarrowColumnRule } from '../src/index.js';

const packageDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const cssDir = join(packageDir, 'css');
const sheets = ['fuaran.css', 'fuaran-mechanics.css'] as const;

interface SheetDeclaration {
  media: string;
  selector: string;
  property: string;
  value: string;
  important: boolean;
}

/** Every declaration inside an `@media` block of a stylesheet, in source order. */
const mediaDeclarations = (css: string): SheetDeclaration[] => {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out: SheetDeclaration[] = [];
  const at = /@media\s+([^{]+)\{/g;
  for (let m = at.exec(text); m !== null; m = at.exec(text)) {
    const media = m[1]!.trim();
    let depth = 1;
    let i = at.lastIndex;
    while (depth > 0 && i < text.length) {
      if (text[i] === '{') depth++;
      else if (text[i] === '}') depth--;
      i++;
    }
    const body = text.slice(at.lastIndex, i - 1);
    for (const r of body.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector = r[1]!.trim().replace(/\s+/g, ' ');
      for (const d of r[2]!.split(';')) {
        const colon = d.indexOf(':');
        if (colon < 0) continue;
        const raw = d.slice(colon + 1).trim();
        const important = /!\s*important$/.test(raw);
        out.push({
          media,
          selector,
          property: d.slice(0, colon).trim(),
          value: raw.replace(/\s*!\s*important$/, ''),
          important,
        });
      }
    }
    at.lastIndex = i;
  }
  return out;
};

const read = (sheet: string): SheetDeclaration[] =>
  mediaDeclarations(readFileSync(join(cssDir, sheet), 'utf8'));

const sameRule = (d: SheetDeclaration, row: NarrowColumnRule): boolean =>
  d.media === row.media &&
  d.property === row.property &&
  d.value === row.value &&
  d.important === row.important;

/** The element a host emits for a layout from `count` columns, or from a declared template. */
const layoutElement = (layout: NarrowColumnRule['layout'], count: number, declared: boolean) => {
  const el = document.createElement('div');
  const base = `fuaran-layout-${layout}`;
  el.className = [
    base,
    count === 1 ? `${base}-single` : '',
    declared && layout === 'grid' ? 'fuaran-layout-grid-declared' : '',
  ]
    .filter(Boolean)
    .join(' ');
  return el;
};

/** The tracks a `grid-template-columns` value lays out, or a `column-count`. */
const columnsOf = (property: string, value: string): number => {
  if (property === 'column-count') return Number(value);
  const repeat = /^repeat\((\d+),/.exec(value);
  return repeat ? Number(repeat[1]) : value.split(/\s+/).length;
};

describe('narrowColumnRules (Phase 3221)', () => {
  it('declares four rules, frozen', () => {
    expect(narrowColumnRules).toHaveLength(4);
    expect(Object.isFrozen(narrowColumnRules)).toBe(true);
    for (const row of narrowColumnRules) expect(Object.isFrozen(row)).toBe(true);
  });

  for (const sheet of sheets) {
    describe(sheet, () => {
      const decls = read(sheet);

      it('reads the narrow-screen blocks (the parser sees the sheet)', () => {
        expect(decls.filter((d) => d.media.includes('max-width')).length).toBeGreaterThan(10);
      });

      it('declares every !important rule under a max-width condition', () => {
        const undeclared = decls
          .filter((d) => d.important && d.media.includes('max-width'))
          .filter((d) => !narrowColumnRules.some((row) => sameRule(d, row)));
        expect(undeclared).toEqual([]);
      });

      it('holds every declared row, in the declared order', () => {
        const positions = narrowColumnRules.map((row) => decls.findIndex((d) => sameRule(d, row)));
        expect(positions.every((p) => p >= 0)).toBe(true);
        expect([...positions].sort((a, b) => a - b)).toEqual(positions);
      });

      it("matches each row's fromCount with its selectors, and leaves a declared grid alone", () => {
        for (const row of narrowColumnRules) {
          const selectors = decls.filter((d) => sameRule(d, row)).map((d) => d.selector);
          const matches = (el: Element) => selectors.some((s) => el.matches(s));
          for (const count of [1, 2, 3, 4]) {
            expect(
              matches(layoutElement(row.layout, count, false)),
              `${row.media} ${row.layout} of ${count}`,
            ).toBe(count >= row.fromCount);
            if (row.layout === 'grid')
              expect(
                matches(layoutElement('grid', count, true)),
                `${row.media} declared grid`,
              ).toBe(false);
          }
        }
      });
    });
  }

  it('is published React-free at the narrow-column-rules subpath, the same rows as the root', async () => {
    const pkg = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'));
    expect(pkg.exports['./narrow-column-rules'].import).toBe('./dist/narrowColumnRules.js');
    expect(readFileSync(join(packageDir, 'tsup.config.ts'), 'utf8')).toContain(
      "'src/narrowColumnRules.ts'",
    );
    const source = readFileSync(join(packageDir, 'src', 'narrowColumnRules.ts'), 'utf8');
    expect(source).not.toMatch(/^\s*import\s/m);
    const subpath = await import('../src/narrowColumnRules.js');
    expect(subpath.narrowColumnRules).toBe(narrowColumnRules);
  });

  it("agrees with each row's own value and condition", () => {
    for (const row of narrowColumnRules) {
      expect(columnsOf(row.property, row.value)).toBe(row.columns);
      expect(row.media).toBe(`(max-width: ${row.maxWidth}px)`);
      expect(row.columns, 'a rule never raises a count it acts on').toBeLessThanOrEqual(
        row.fromCount,
      );
    }
    const widths = narrowColumnRules.map((r) => r.maxWidth);
    expect([...widths].sort((a, b) => b - a)).toEqual(widths);
  });
});
