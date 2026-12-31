// ============================================================================
//  Chart → Drawing lowering — cross-host byte-parity (Phase 534, S4).
//
//  The TS lowering (`@fuaran-ui/charts` `lower`) must reproduce the shared
//  wire-format-fixtures/chart-lowering/* goldens byte-for-byte — the same fixtures
//  the F# reference (`Fuaran.UI.Charts.lower`) and the Python host certify against.
//  Each case ships an `<name>.input.json` (the neutral ChartSpec + data contract)
//  and an `<name>.expected.json` (the canonical themed Drawing node JSON). Skips
//  when the corpus is absent (a standalone checkout), mirroring the render-parity
//  pattern.
// ============================================================================

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { decodeNode, encodeNode } from '@fuaran-ui/ops';
import { describe, expect, it } from 'vitest';

import {
  lower,
  lowerNode,
  stage,
  tableModel,
  tryLowerWithDiagnostics,
  TABLE_ROW_LIMIT,
  type ChartAxisUnitMode,
  type ChartTable,
  type ChartLowerSpec,
  type ChartLowerStyle,
  type ChartRow,
} from '../src/index.js';
import type {
  ChartAnnotation,
  ChartAnnotationRange,
  ChartAnnotationX,
  ChartScale,
  TextSource,
} from '@fuaran-ui/schema';

import { WHOLE_VIEW } from '../src/exploration.js';
import { rowOfMarkId } from '../src/markIds.js';
import { derivedSeriesFields, seriesFieldsOf } from '../src/spec.js';

import { wireCorpusRoot } from '../../../dev-scripts/corpus-root.mjs';

/** A `TextSource` in canonical wire JSON: the bare string (the canonical
 * `Literal` form, §16) or a `$type`-tagged arm. */
type WireTextSource = string | { readonly $type: string; readonly [k: string]: unknown };
const CHART_LOWERING_DIR = join(wireCorpusRoot(), 'chart-lowering');

interface ChartInput {
  readonly kind: ChartLowerSpec['kind'];
  readonly xField: string;
  readonly yFields: readonly string[];
  // Phase 2976 — the column order the rows' source states (the table's schema
  // names, in order). An input of the vector, never a chart member: it is handed
  // to the lowering as `ChartLowerSpec.columns`. Omitted where the source states
  // none (`chart-lowering/derived-order/`, WIRE_FORMAT §3.6.29).
  readonly columns?: readonly string[];
  // ABSENT and explicit `null` both mean "no title", and the harness must read
  // either. The corpus has shipped both spellings — `"title":null` historically,
  // and omission once the family adopted the omitted-when-absent posture every
  // other TextSource member here already has — and a reader that models only one
  // dereferences `undefined` the moment the other arrives.
  readonly title?: WireTextSource | null;
  readonly stacked: boolean;
  // Phase 876 — `valueFormat` is a WIRE field carried in canonical `Format`
  // JSON; `axisUnitMode` is a harness-only STYLE selector (the chart style is a
  // lowering parameter, never wire), present so the corpus can pin every mode.
  readonly valueFormat?: { readonly $type: string; readonly [k: string]: unknown };
  readonly axisUnitMode?: ChartAxisUnitMode;
  // Phase 878 — the axis names + the subtitle, beside `title` and carrying the
  // same `TextSource` vocabulary (Phase 1143); omitted when absent (so every
  // pre-878 input is byte-unchanged).
  readonly xTitle?: WireTextSource;
  readonly yTitle?: WireTextSource;
  readonly subtitle?: WireTextSource;
  // Phase 880 — the legend's declared edge, a WIRE field carried as the
  // canonical enum string; omitted when absent (so every pre-880 input is
  // byte-unchanged even though the PICTURE many of them lower to has moved).
  readonly legendPosition?: ChartLowerSpec['legendPosition'];
  // Phase 881 — whether the values are written onto the picture, a WIRE field
  // carried as the canonical enum string; omitted when absent (so every pre-881
  // input AND golden is byte-unchanged).
  readonly dataLabels?: ChartLowerSpec['dataLabels'];
  // Phase 882 — what the x column MEANS, a WIRE field carried as the canonical
  // enum string; omitted when absent (so every pre-882 input AND golden is
  // byte-unchanged — `Category` is what absence means and what it always did).
  readonly xScale?: ChartLowerSpec['xScale'];
  // Phase 1490/1491/1492 — the data-addressed annotations, a WIRE field carried
  // in canonical `$type` JSON; omitted when absent (so every pre-1490 input AND
  // golden is byte-unchanged).
  readonly annotations?: readonly WireCase[];
  // Phase 2655 — a heatmap's declared colour scale, a WIRE field carried in
  // canonical `$type` JSON; omitted when absent (so every pre-2655 input AND
  // golden is byte-unchanged).
  readonly scale?: WireCase;
  // Phase 2809 — the withheld flag column, a WIRE field carried as a string;
  // omitted when absent (so every pre-2809 input AND golden is byte-unchanged).
  readonly withheldField?: string;
  // Phase 2654 — the mark channels, WIRE fields carried in canonical JSON;
  // omitted when absent (so every pre-2654 input AND golden is byte-unchanged).
  readonly interval?: { readonly low: string; readonly high: string };
  readonly sizeField?: string;
  readonly sortBy?: { readonly field: string; readonly direction: 'asc' | 'desc' };
  readonly pathField?: string;
  // Phase 2843 — the layout members, WIRE fields; omitted when absent (so every
  // pre-2843 input AND golden is byte-unchanged).
  readonly orientation?: 'Vertical' | 'Horizontal';
  readonly facetField?: string;
  readonly data: readonly ChartRow[];
}

/** A `$type`-discriminated case in canonical wire JSON. */
type WireCase = { readonly $type: string; readonly [k: string]: unknown };

/** The corpus carries an annotation's x address in canonical wire JSON; the
 * lowering takes the host's tagged-union shape. */
const annotationXOf = (raw: WireCase): ChartAnnotationX => {
  switch (raw['$type']) {
    case 'Category':
      return { kind: 'Category', key: raw['key'] as string };
    case 'Date':
      return { kind: 'Date', iso: raw['iso'] as string };
    default:
      throw new Error(`chart-lowering input: unsupported ChartAnnotationX ${String(raw['$type'])}`);
  }
};

const annotationRangeOf = (raw: WireCase): ChartAnnotationRange => {
  switch (raw['$type']) {
    case 'ValueRange':
      return { kind: 'ValueRange', from: raw['from'] as number, to: raw['to'] as number };
    case 'XRange':
      return {
        kind: 'XRange',
        from: annotationXOf(raw['from'] as WireCase),
        to: annotationXOf(raw['to'] as WireCase),
      };
    default:
      throw new Error(
        `chart-lowering input: unsupported ChartAnnotationRange ${String(raw['$type'])}`,
      );
  }
};

/** The corpus carries a heatmap scale in canonical wire JSON; the lowering takes
 * the host's tagged-union shape. */
const scaleOf = (raw: WireCase): ChartScale => {
  const bound = (key: string): Record<string, number> =>
    raw[key] !== undefined ? { [key]: raw[key] as number } : {};
  switch (raw['$type']) {
    case 'Sequential':
      return { kind: 'Sequential', ...bound('min'), ...bound('max') };
    case 'Diverging':
      return { kind: 'Diverging', ...bound('midpoint'), ...bound('min'), ...bound('max') };
    default:
      throw new Error(`chart-lowering input: unsupported ChartScale ${String(raw['$type'])}`);
  }
};

/** Every annotation's label crosses UNRESOLVED, whichever arm it carries — the
 * Phase 1143 text contract at a new slot. */
const annotationOf = (raw: WireCase): ChartAnnotation => {
  const label =
    raw['label'] !== undefined ? { label: textSourceOf(raw['label'] as WireTextSource) } : {};
  switch (raw['$type']) {
    case 'ReferenceLine':
      return { kind: 'ReferenceLine', value: raw['value'] as number, ...label };
    case 'EventMarker':
      return { kind: 'EventMarker', at: annotationXOf(raw['at'] as WireCase), ...label };
    case 'RangeBand':
      return { kind: 'RangeBand', range: annotationRangeOf(raw['range'] as WireCase), ...label };
    case 'ReferenceLineX':
      return { kind: 'ReferenceLineX', value: raw['value'] as number, ...label };
    default:
      throw new Error(`chart-lowering input: unsupported ChartAnnotation ${String(raw['$type'])}`);
  }
};

/** The corpus carries a `Format` in canonical `$type` wire JSON; the lowering
 * takes the host's tagged-union shape. Only the numeric arms appear here. */
const valueFormatOf = (
  raw: NonNullable<ChartInput['valueFormat']>,
): NonNullable<ChartLowerSpec['valueFormat']> => {
  switch (raw.$type) {
    case 'Number':
      return raw['decimals'] === undefined
        ? { kind: 'Number' }
        : { kind: 'Number', decimals: raw['decimals'] as number };
    case 'Percent':
      return raw['decimals'] === undefined
        ? { kind: 'Percent' }
        : { kind: 'Percent', decimals: raw['decimals'] as number };
    case 'Currency':
      return { kind: 'Currency', isoCode: raw['isoCode'] as string };
    default:
      throw new Error(`chart-lowering input: unsupported valueFormat ${raw.$type}`);
  }
};

/** The corpus carries a `TextSource` in canonical wire JSON; the lowering takes
 * the host's tagged-union shape. Every arm crosses — dropping the non-literal
 * ones is exactly the divergence Phase 1143 closed — so this decodes all three,
 * and throws on a binding arm no fixture uses rather than inventing one. */
const textSourceOf = (raw: WireTextSource): TextSource => {
  if (typeof raw === 'string') return { kind: 'Literal', value: raw };
  // Refuse by NAME rather than dereferencing. A `null`, an `undefined` or a
  // number here is a caller that read a slot this function does not model, and
  // `raw['$type']` on it raises a TypeError from three frames down that names
  // neither the fixture nor the slot — loud, but about the wrong thing.
  if (typeof raw !== 'object' || raw === null) {
    throw new Error(`chart-lowering input: a TextSource slot holds ${JSON.stringify(raw)}`);
  }
  switch (raw['$type']) {
    case 'Literal':
      return { kind: 'Literal', value: raw['text'] as string };
    case 'Bound': {
      const binding = raw['binding'] as { readonly $type: string; readonly [k: string]: unknown };
      if (binding.$type !== 'Static') {
        throw new Error(`chart-lowering input: unsupported Bound binding ${binding.$type}`);
      }
      return { kind: 'Bound', binding: { kind: 'Static', value: binding['value'] as string } };
    }
    case 'I18n':
      return {
        kind: 'I18n',
        key: raw['key'] as string,
        args: (raw['args'] ?? {}) as Readonly<Record<string, never>>,
      };
    default:
      throw new Error(`chart-lowering input: unsupported TextSource ${String(raw['$type'])}`);
  }
};

const cases = (): string[] => {
  if (!existsSync(CHART_LOWERING_DIR)) return [];
  return readdirSync(CHART_LOWERING_DIR)
    .filter((f) => f.endsWith('.input.json'))
    .map((f) => f.slice(0, -'.input.json'.length))
    .sort();
};

const specAndRows = (
  inp: ChartInput,
): { spec: ChartLowerSpec; rows: readonly ChartRow[]; style: ChartLowerStyle } => ({
  spec: {
    kind: inp.kind,
    xField: inp.xField,
    yFields: inp.yFields,
    ...(inp.title !== null && inp.title !== undefined ? { title: textSourceOf(inp.title) } : {}),
    stacked: inp.stacked,
    ...(inp.valueFormat !== undefined ? { valueFormat: valueFormatOf(inp.valueFormat) } : {}),
    // Phase 878 — the same keys beside `title`, omitted when absent; Phase
    // 1143 — carrying the same `TextSource` vocabulary, every arm.
    ...(inp.xTitle !== undefined ? { xTitle: textSourceOf(inp.xTitle) } : {}),
    ...(inp.yTitle !== undefined ? { yTitle: textSourceOf(inp.yTitle) } : {}),
    ...(inp.subtitle !== undefined ? { subtitle: textSourceOf(inp.subtitle) } : {}),
    // Phase 880 — same omitted-when-absent posture; a real wire field, so it
    // goes on the spec rather than the style.
    ...(inp.legendPosition !== undefined ? { legendPosition: inp.legendPosition } : {}),
    // Phase 881 — same omitted-when-absent posture; a real wire field.
    ...(inp.dataLabels !== undefined ? { dataLabels: inp.dataLabels } : {}),
    // Phase 882 — same omitted-when-absent posture; a real wire field.
    ...(inp.xScale !== undefined ? { xScale: inp.xScale } : {}),
    // Phase 1490/1491/1492 — same omitted-when-absent posture; a real wire field.
    ...(inp.annotations !== undefined ? { annotations: inp.annotations.map(annotationOf) } : {}),
    ...(inp.scale !== undefined ? { scale: scaleOf(inp.scale) } : {}),
    ...(inp.withheldField !== undefined ? { withheldField: inp.withheldField } : {}),
    // Phase 2654 — same omitted-when-absent posture; real wire fields.
    ...(inp.interval !== undefined ? { interval: inp.interval } : {}),
    ...(inp.sizeField !== undefined ? { sizeField: inp.sizeField } : {}),
    ...(inp.sortBy !== undefined ? { sortBy: inp.sortBy } : {}),
    ...(inp.pathField !== undefined ? { pathField: inp.pathField } : {}),
    // Phase 2843 — same omitted-when-absent posture; real wire fields.
    ...(inp.orientation !== undefined ? { orientation: inp.orientation } : {}),
    ...(inp.facetField !== undefined ? { facetField: inp.facetField } : {}),
    // Phase 2976 — the rows' stated column order, omitted when absent.
    ...(inp.columns !== undefined ? { columns: inp.columns } : {}),
  },
  rows: inp.data,
  style: inp.axisUnitMode !== undefined ? { axisUnitMode: inp.axisUnitMode } : {},
});

/** Every top-level member this harness reads. A fixture member absent from this
 * list is REFUSED by `readInput` below rather than ignored. */
const KNOWN_INPUT_MEMBERS: ReadonlySet<string> = new Set([
  'kind',
  'xField',
  'yFields',
  'title',
  'stacked',
  'valueFormat',
  'axisUnitMode',
  'xTitle',
  'yTitle',
  'subtitle',
  'legendPosition',
  'dataLabels',
  'xScale',
  'annotations',
  'scale',
  'withheldField',
  'interval',
  'sizeField',
  'sortBy',
  'pathField',
  'orientation',
  'facetField',
  'columns',
  'data',
]);

/** Read one fixture input, refusing anything this harness does not model.
 *
 * The tagged-union readers above each throw on an unrecognised `$type`, and
 * that is deliberate — Phase 1143 found two hosts whose harnesses instead
 * DEGRADED an unrecognised arm to nothing, so the very fixture that existed to
 * pin the non-literal carry certified nothing and the suite stayed green. This
 * guard closes the same hole one level up, where a plain object cast still left
 * it open: a fixture that GAINS a member — the way `xTitle`, `legendPosition`,
 * `dataLabels`, `xScale` and `annotations` each did — is read here through an
 * unchecked `as ChartInput`, so the new member is silently dropped and this
 * harness certifies the lowering of an input the corpus is no longer sending.
 * Failing names the member and points at the omission; degrading hides it
 * behind a passing byte comparison of the wrong thing.
 *
 * Adding a member to `ChartInput` means adding it here in the same change —
 * which is the point: the list is what makes the omission a compile-adjacent
 * chore rather than an invisible one. */
const unknownMembers = (raw: Record<string, unknown>, known: ReadonlySet<string>): string[] =>
  Object.keys(raw).filter((k) => !known.has(k));

const readInput = (name: string, dir: string = CHART_LOWERING_DIR): ChartInput => {
  const raw = JSON.parse(readFileSync(join(dir, `${name}.input.json`), 'utf8')) as Record<
    string,
    unknown
  >;
  const unknown = unknownMembers(raw, KNOWN_INPUT_MEMBERS);
  if (unknown.length > 0) {
    throw new Error(
      `chart-lowering input ${name}: member(s) this harness does not read: ${unknown.join(', ')}. ` +
        'The corpus grew a field the lowering is not being handed — read it in `specAndRows` ' +
        'and add it to KNOWN_INPUT_MEMBERS, or the byte comparison below certifies an input ' +
        'the corpus is no longer sending.',
    );
  }
  return raw as unknown as ChartInput;
};

// The guard's own go-red. Without it, `readInput`'s refusal is a branch nothing
// exercises — and a guard nothing exercises is exactly how the degrade-to-nothing
// shape survived in two other hosts. This asserts the detector fires, and (the
// half that matters more) that it stays silent on the members the harness really
// reads, so it cannot be "working" by refusing everything.
describe('chart-lowering harness — the unread-member guard', () => {
  it('names a member the harness does not read', () => {
    expect(unknownMembers({ kind: 'Bar', yAxisMax: 100 }, KNOWN_INPUT_MEMBERS)).toEqual([
      'yAxisMax',
    ]);
  });

  it('is silent on every member the harness does read', () => {
    const everyKnown = Object.fromEntries([...KNOWN_INPUT_MEMBERS].map((k) => [k, null]));
    expect(unknownMembers(everyKnown, KNOWN_INPUT_MEMBERS)).toEqual([]);
  });

  it('accepts every input the corpus actually ships — the list is not stale', () => {
    for (const name of cases()) expect(() => readInput(name)).not.toThrow();
  });
});

describe('chart lowering — cross-host byte-parity', () => {
  const names = cases();

  it.runIf(names.length > 0)('corpus is present', () => {
    expect(names.length).toBeGreaterThan(0);
  });

  it.each(names)('%s — TS lowering is byte-identical to the golden', (name) => {
    const expected = readFileSync(join(CHART_LOWERING_DIR, `${name}.expected.json`), 'utf8');
    const { spec, rows, style } = specAndRows(readInput(name));
    expect(encodeNode(lowerNode(`chart-${name}`, spec, rows, style))).toBe(expected);
  });

  it.each(names)('%s — lowering is order-independent (fields read by name)', (name) => {
    const { spec, rows, style } = specAndRows(readInput(name));
    const reversedRows = rows.map(
      (r) => Object.fromEntries(Object.entries(r).reverse()) as ChartRow,
    );
    const a = encodeNode(lowerNode('c', spec, rows, style));
    const b = encodeNode(lowerNode('c', spec, reversedRows, style));
    expect(a).toBe(b);
  });

  // Phase 882 — the STRONGER form the corpus cannot state. The goldens show that
  // the default is byte-unchanged (not one pre-882 `.expected.json` moved); this
  // shows the two SPELLINGS of the default agree — an absent `xScale` and an
  // explicit `'Category'` lower to the same bytes. Without it, "absent means
  // Category" would be a claim about code nothing checks.
  const categoryNames = names.filter((name) => readInput(name).xScale === undefined);

  it.runIf(names.length > 0)('has cases that declare no x-scale', () => {
    expect(categoryNames.length).toBeGreaterThan(0);
  });

  it.each(categoryNames)(
    '%s — an absent xScale is byte-identical to an explicit Category',
    (name) => {
      const { spec, rows, style } = specAndRows(readInput(name));
      const absent = encodeNode(lowerNode('c', spec, rows, style));
      const explicit = encodeNode(lowerNode('c', { ...spec, xScale: 'Category' }, rows, style));
      expect(absent).toBe(explicit);
    },
  );
});

// Phase 2568 — series read from the rows (`chart-lowering/derived-series/`,
// WIRE_FORMAT §3.6.29). A subfamily, so the top-level enumeration above does
// not reach it: an empty `yFields` plots every numeric column but `xField`,
// Ordinal-ordered and named by column, and a table over the series cap is the
// refusal drawing.
describe('chart lowering — series read from the rows (Phase 2568)', () => {
  const dir = join(CHART_LOWERING_DIR, 'derived-series');
  const names = existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith('.input.json'))
        .map((f) => f.slice(0, -'.input.json'.length))
        .sort()
    : [];

  it.runIf(existsSync(CHART_LOWERING_DIR))('the subfamily is present', () => {
    expect(names.length).toBeGreaterThan(0);
  });

  it.each(names)('%s — TS lowering is byte-identical to the golden', (name) => {
    const expected = readFileSync(join(dir, `${name}.expected.json`), 'utf8');
    const { spec, rows, style } = specAndRows(readInput(name, dir));
    expect(spec.yFields).toEqual([]);
    expect(encodeNode(lowerNode(`chart-${name}`, spec, rows, style))).toBe(expected);
  });

  it.each(names)('%s — the column order the document writes does not matter', (name) => {
    const { spec, rows, style } = specAndRows(readInput(name, dir));
    const reversedRows = rows.map(
      (r) => Object.fromEntries(Object.entries(r).reverse()) as ChartRow,
    );
    expect(encodeNode(lowerNode('c', spec, reversedRows, style))).toBe(
      encodeNode(lowerNode('c', spec, rows, style)),
    );
  });

  it.each(names.filter((n) => n !== 'derived-over-series-cap'))(
    '%s — derived lowers to the bytes of the chart naming the same columns',
    (name) => {
      const { spec, rows, style } = specAndRows(readInput(name, dir));
      const named = derivedSeriesFields(spec.xField, rows);
      expect(encodeNode(lowerNode('c', spec, rows, style))).toBe(
        encodeNode(lowerNode('c', { ...spec, yFields: named }, rows, style)),
      );
    },
  );

  it('reads numeric columns only, Ordinal-ordered, ignoring empty cells', () => {
    expect(
      derivedSeriesFields('x', [
        { x: 'a', b: 1, a: 2, t: 'text', f: true, n: null },
        { x: 'b', b: null, a: 3, t: 'more', f: false, n: 4 },
      ]),
    ).toEqual(['a', 'b', 'n']);
  });
});

// Phase 2976 — the order a source states (`chart-lowering/derived-order/`,
// WIRE_FORMAT §3.6.29). Where the rows were read off a table, its column order is
// the series order: listed series first, in list order; a listed name that is not
// a series is skipped; an unlisted series follows, Ordinal. No list is Ordinal.
// A second subfamily, so the derived-series block above does not reach it.
describe('chart lowering — the order a source states (Phase 2976)', () => {
  const dir = join(CHART_LOWERING_DIR, 'derived-order');
  const names = existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith('.input.json'))
        .map((f) => f.slice(0, -'.input.json'.length))
        .sort()
    : [];

  it.runIf(existsSync(CHART_LOWERING_DIR))('the subfamily is present', () => {
    expect(names.length).toBeGreaterThan(0);
  });

  it.each(names)('%s — TS lowering is byte-identical to the golden', (name) => {
    const expected = readFileSync(join(dir, `${name}.expected.json`), 'utf8');
    const { spec, rows, style } = specAndRows(readInput(name, dir));
    expect(spec.yFields).toEqual([]);
    expect(encodeNode(lowerNode(`chart-${name}`, spec, rows, style))).toBe(expected);
  });

  it.each(names)('%s — stated lowers to the bytes of the chart naming the same columns', (name) => {
    const { spec, rows, style } = specAndRows(readInput(name, dir));
    const named = derivedSeriesFields(spec.xField, rows, spec.columns);
    const { columns: _stated, ...authored } = spec;
    expect(encodeNode(lowerNode('c', spec, rows, style))).toBe(
      encodeNode(lowerNode('c', { ...authored, yFields: named }, rows, style)),
    );
  });

  it('follows the stated order, skips non-series names, then the rest Ordinal', () => {
    const rows = [
      { day: 'Mon', c: 1, a: 2, b: 3, note: 'x', flag: true },
      { day: 'Tue', c: 4, a: 5, b: 6, note: 'y', flag: false },
    ];
    expect(derivedSeriesFields('day', rows, ['day', 'c', 'a', 'b'])).toEqual(['c', 'a', 'b']);
    expect(derivedSeriesFields('day', rows, ['b'])).toEqual(['b', 'a', 'c']);
    expect(derivedSeriesFields('day', rows, ['note', 'flag', 'absent', 'b', 'b', 'a'])).toEqual([
      'b',
      'a',
      'c',
    ]);
    expect(derivedSeriesFields('day', rows, [])).toEqual(['a', 'b', 'c']);
    expect(derivedSeriesFields('day', rows)).toEqual(['a', 'b', 'c']);
  });

  it('an authored list wins over a stated order', () => {
    const spec: ChartLowerSpec = {
      kind: 'Line',
      xField: 'day',
      yFields: ['b', 'a'],
      columns: ['c', 'a', 'b'],
    };
    expect(seriesFieldsOf(spec, [{ day: 'Mon', a: 1, b: 2, c: 3 }])).toEqual(['b', 'a']);
  });
});

// Phase 2655 — the Heatmap arm (`chart-lowering/heatmap/`, WIRE_FORMAT §3.6.35). A
// subfamily for the derived-series reason: the top-level enumeration above does
// not reach it. A cell grid under a declared scale, binned onto the ramp; an
// absent pair or an empty value cell draws the surface; a grid over the cell
// budget is the refusal drawing.
describe('chart lowering — Heatmap (Phase 2655)', () => {
  const dir = join(CHART_LOWERING_DIR, 'heatmap');
  const names = existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith('.input.json'))
        .map((f) => f.slice(0, -'.input.json'.length))
        .sort()
    : [];

  it.runIf(existsSync(CHART_LOWERING_DIR))('the subfamily is present', () => {
    expect(names.length).toBeGreaterThan(0);
  });

  it.each(names)('%s — TS lowering is byte-identical to the golden', (name) => {
    const expected = readFileSync(join(dir, `${name}.expected.json`), 'utf8');
    const { spec, rows, style } = specAndRows(readInput(name, dir));
    expect(spec.kind).toBe('Heatmap');
    expect(encodeNode(lowerNode(`chart-${name}`, spec, rows, style))).toBe(expected);
  });

  it.each(names)('%s — the member order a row writes does not matter', (name) => {
    const { spec, rows, style } = specAndRows(readInput(name, dir));
    const reversedRows = rows.map(
      (r) => Object.fromEntries(Object.entries(r).reverse()) as ChartRow,
    );
    expect(encodeNode(lowerNode('c', spec, reversedRows, style))).toBe(
      encodeNode(lowerNode('c', spec, rows, style)),
    );
  });

  it('an absent scale lowers as an explicit sequential scale over the data', () => {
    const name = 'heatmap-sequential';
    if (!names.includes(name)) return;
    const { spec, rows, style } = specAndRows(readInput(name, dir));
    expect(spec.scale).toBeUndefined();
    expect(encodeNode(lowerNode('c', spec, rows, style))).toBe(
      encodeNode(lowerNode('c', { ...spec, scale: { kind: 'Sequential' } }, rows, style)),
    );
  });

  // Phase 2810 — a withheld cell is drawn apart from an absent one. The goldens
  // above carry the byte-parity; these say what the bytes mean.
  it.runIf(existsSync(CHART_LOWERING_DIR))('the withheld vectors are present', () => {
    expect(names).toEqual(
      expect.arrayContaining([
        'heatmap-withheld-cells',
        'heatmap-withheld-diverging',
        'heatmap-withheld-only',
      ]),
    );
  });

  it('a withheld cell carries its mark and a numberless readout; the key appears', () => {
    const name = 'heatmap-withheld-cells';
    if (!names.includes(name)) return;
    const { spec, rows, style } = specAndRows(readInput(name, dir));
    const json = encodeNode(lowerNode('c', spec, rows, style));
    expect(json).toContain('Q2 · A · withheld');
    expect(json).toContain('"text":"withheld"');
    expect(json).toContain('3 values withheld');
    expect(json).toContain('5 cells empty');
    expect(json).not.toContain('500');
  });

  it('a declared withheld field no row sets lowers byte-identically to no declaration', () => {
    for (const name of names.filter((n) => !n.startsWith('heatmap-withheld'))) {
      const { spec, rows, style } = specAndRows(readInput(name, dir));
      const flagged = rows.map((r) => ({ ...r, suppressed: false }));
      expect(
        encodeNode(lowerNode('c', { ...spec, withheldField: 'suppressed' }, flagged, style)),
      ).toBe(encodeNode(lowerNode('c', spec, rows, style)));
    }
  });
});

// Phase 2809 — missing and withheld values (`chart-lowering/withheld/`,
// WIRE_FORMAT §3.6.36). A subfamily for the heatmap's reason: the top-level
// enumeration above does not reach it. A missing value is a gap on every arm,
// never a zero; a withheld row draws an outlined placeholder with its own mark
// and a "withheld" readout, and the summary counts it.
describe('chart lowering — missing and withheld values (Phase 2809)', () => {
  const dir = join(CHART_LOWERING_DIR, 'withheld');
  const names = existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith('.input.json'))
        .map((f) => f.slice(0, -'.input.json'.length))
        .sort()
    : [];

  it.runIf(existsSync(CHART_LOWERING_DIR))('the subfamily is present', () => {
    expect(names.length).toBeGreaterThan(0);
  });

  it.each(names)('%s — TS lowering is byte-identical to the golden', (name) => {
    const expected = readFileSync(join(dir, `${name}.expected.json`), 'utf8');
    const { spec, rows, style } = specAndRows(readInput(name, dir));
    expect(encodeNode(lowerNode(`chart-${name}`, spec, rows, style))).toBe(expected);
  });

  it.each(names)('%s — the member order a row writes does not matter', (name) => {
    const { spec, rows, style } = specAndRows(readInput(name, dir));
    const reversedRows = rows.map(
      (r) => Object.fromEntries(Object.entries(r).reverse()) as ChartRow,
    );
    expect(encodeNode(lowerNode('c', spec, reversedRows, style))).toBe(
      encodeNode(lowerNode('c', spec, rows, style)),
    );
  });

  it('a declared withheld field no row sets lowers byte-identically to no declaration', () => {
    const name = 'bar-missing';
    if (!names.includes(name)) return;
    const { spec, rows, style } = specAndRows(readInput(name, dir));
    const flagged = rows.map((r) => ({ ...r, suppressed: false }));
    expect(
      encodeNode(lowerNode('c', { ...spec, withheldField: 'suppressed' }, flagged, style)),
    ).toBe(encodeNode(lowerNode('c', spec, rows, style)));
  });

  it('a withheld number reaches no tip and no summary', () => {
    const name = 'bar-withheld';
    if (!names.includes(name)) return;
    const { spec, rows, style } = specAndRows(readInput(name, dir));
    const json = encodeNode(lowerNode('c', spec, rows, style));
    expect(json).not.toContain('900');
    expect(json).toContain('train · 10-20 · withheld');
    expect(json).toContain('2 values withheld');
  });
});

// Phase 2654 — the mark channels (`chart-lowering/channels/`, WIRE_FORMAT
// §3.6.37, D39): the interval, the size, the declared order, the path and the x
// reference line. A subfamily for the heatmap's reason: the top-level enumeration
// above does not reach it.
describe('chart lowering — mark channels (Phase 2654)', () => {
  const dir = join(CHART_LOWERING_DIR, 'channels');
  const names = existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith('.input.json'))
        .map((f) => f.slice(0, -'.input.json'.length))
        .sort()
    : [];

  it.runIf(existsSync(CHART_LOWERING_DIR))('the subfamily is present', () => {
    expect(names.length).toBeGreaterThan(0);
  });

  it.each(names)('%s — TS lowering is byte-identical to the golden', (name) => {
    const expected = readFileSync(join(dir, `${name}.expected.json`), 'utf8');
    const { spec, rows, style } = specAndRows(readInput(name, dir));
    expect(encodeNode(lowerNode(`chart-${name}`, spec, rows, style))).toBe(expected);
  });

  it.each(names)('%s — the member order a row writes does not matter', (name) => {
    const { spec, rows, style } = specAndRows(readInput(name, dir));
    const reversedRows = rows.map(
      (r) => Object.fromEntries(Object.entries(r).reverse()) as ChartRow,
    );
    expect(encodeNode(lowerNode('c', spec, reversedRows, style))).toBe(
      encodeNode(lowerNode('c', spec, rows, style)),
    );
  });

  it('a neutralised channel lowers byte-identically to its absence', () => {
    for (const name of names.filter((n) => n.endsWith('-neutralised'))) {
      const { spec, rows, style } = specAndRows(readInput(name, dir));
      const {
        interval: _interval,
        sizeField: _sizeField,
        sortBy: _sortBy,
        pathField: _pathField,
        ...bare
      } = spec;
      const annotations = (spec.annotations ?? []).filter((a) => a.kind !== 'ReferenceLineX');
      const plain = {
        ...bare,
        ...(annotations.length > 0 ? { annotations } : {}),
      };
      expect(encodeNode(lowerNode('c', spec, rows, style))).toBe(
        encodeNode(lowerNode('c', plain, rows, style)),
      );
    }
  });

  it('a withheld row reaches no channel readout', () => {
    if (!names.includes('bar-interval')) return;
    const { spec, rows, style } = specAndRows(readInput('bar-interval', dir));
    const json = encodeNode(lowerNode('c', spec, rows, style));
    expect(json).not.toContain('11 – 19');
    expect(json).toContain('effect · E · 6 – 13');
  });
});

// Phase 2843 — the layout members (`chart-lowering/layout/`, WIRE_FORMAT §3.6.43,
// D86): a horizontal Bar and the facet grid. A subfamily for the channels'
// reason: the top-level enumeration above does not reach it.
describe('chart lowering — layout members (Phase 2843)', () => {
  const dir = join(CHART_LOWERING_DIR, 'layout');
  const names = existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith('.input.json'))
        .map((f) => f.slice(0, -'.input.json'.length))
        .sort()
    : [];

  it.runIf(existsSync(CHART_LOWERING_DIR))('the subfamily is present', () => {
    expect(names.length).toBeGreaterThan(0);
  });

  it.each(names)('%s — TS lowering is byte-identical to the golden', (name) => {
    const expected = readFileSync(join(dir, `${name}.expected.json`), 'utf8');
    const { spec, rows, style } = specAndRows(readInput(name, dir));
    expect(encodeNode(lowerNode(`chart-${name}`, spec, rows, style))).toBe(expected);
  });

  it('a neutralised layout member lowers byte-identically to its absence', () => {
    for (const name of names.filter((n) => n.endsWith('-neutralised'))) {
      const { spec, rows, style } = specAndRows(readInput(name, dir));
      const { orientation: _orientation, facetField: _facetField, ...bare } = spec;
      expect(encodeNode(lowerNode('c', spec, rows, style))).toBe(
        encodeNode(lowerNode('c', bare, rows, style)),
      );
    }
  });

  it('a horizontal Bar drops an event marker and a range band (FUARAN207)', () => {
    if (!names.includes('bar-horizontal-grouped')) return;
    const { spec, rows, style } = specAndRows(readInput('bar-horizontal-grouped', dir));
    const marked: ChartLowerSpec = {
      ...spec,
      annotations: [
        { kind: 'EventMarker', at: { kind: 'Category', key: 'South' } },
        { kind: 'RangeBand', range: { kind: 'ValueRange', from: 10, to: 20 } },
      ],
    };
    expect(encodeNode(lowerNode('c', marked, rows, style))).toBe(
      encodeNode(lowerNode('c', { ...spec, annotations: [] }, rows, style)),
    );
  });

  it('a faceted chart past the cap is refused, never truncated', () => {
    if (!names.includes('scatter-facets-refused')) return;
    const { spec, rows, style } = specAndRows(readInput('scatter-facets-refused', dir));
    expect(encodeNode(lowerNode('c', spec, rows, style))).toContain(
      'Chart not rendered: 13 facets exceeds the limit of 12.',
    );
    // The values are as good to read as they ever were (Phase 3130, D95).
    expect(tableModel(spec, rows)?.rowCount).toBe(13);
  });

  it("a panel's marks carry their facet key, and the table names each row's panel", () => {
    if (!names.includes('bar-facets')) return;
    const { spec, rows, style } = specAndRows(readInput('bar-facets', dir));
    const json = encodeNode(lowerNode('c', spec, rows, style));
    expect(json).toContain('"markId":"online|South|Q1"');
    expect(tableModel(spec, rows)?.columns).toEqual(['quarter', 'region', 'online', 'store']);
  });
});

// Phase 3126 — the series stated one by one (`chart-lowering/series/`, WIRE_FORMAT
// §3.6.47, D90) — and Phase 3127's analytical forms (`forms/`, §3.6.48, D91). An input
// — and Phase 3130's boxes, spans, tiles and flows (`marks/`, §3.6.51, D95). An input is a
// whole Chart node in canonical JSON beside its rows, so the codec that reads it is the
// host's own and no member can go unread here; each case has its drawing, its layout
// diagnostics and its data table.
describe.each([
  ['series', 26],
  ['forms', 99],
  ['marks', 62],
  ['promoted', 24],
])('chart lowering — whole Chart nodes in %s/', (family, atLeast) => {
  const dir = join(CHART_LOWERING_DIR, family);
  const names = existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith('.input.json'))
        .map((f) => f.slice(0, -'.input.json'.length))
        .sort()
    : [];
  const golden = (name: string, part: string): string =>
    readFileSync(join(dir, `${name}.${part}.json`), 'utf8');
  const read = (name: string): { spec: ChartLowerSpec; rows: readonly ChartRow[] } => {
    const input = JSON.parse(golden(name, 'input')) as { node: unknown; data: ChartRow[] };
    const decoded = decodeNode(JSON.stringify(input.node));
    const kind = decoded.ok ? decoded.value.kind : undefined;
    if (kind?.kind !== 'Visualisation' || kind.visualisation.kind !== 'Chart')
      throw new Error(`${name}: the input is not a Chart this host decodes`);
    return { spec: kind.visualisation.spec, rows: input.data };
  };

  it('every input has its three goldens, and the subfamily is not empty', () => {
    if (!existsSync(dir)) return;
    for (const part of ['expected', 'diagnostics', 'table'])
      expect(
        readdirSync(dir)
          .filter((f) => f.endsWith(`.${part}.json`))
          .map((f) => f.slice(0, -`.${part}.json`.length))
          .sort(),
      ).toEqual(names);
    expect(names.length).toBeGreaterThanOrEqual(atLeast);
  });

  it.each(names)('%s — the drawing is byte-identical to the golden', (name) => {
    const { spec, rows } = read(name);
    expect(encodeNode(lowerNode(`chart-${name}`, spec, rows))).toBe(golden(name, 'expected'));
  });

  it.each(names)('%s — the diagnostics are byte-identical to the golden', (name) => {
    const { spec, rows } = read(name);
    const result = tryLowerWithDiagnostics(spec, rows);
    const answer = 'refusal' in result ? { refusal: result.refusal } : result.diagnostics;
    expect(JSON.stringify(answer)).toBe(golden(name, 'diagnostics'));
  });

  it.each(names)('%s — the table is byte-identical to the golden', (name) => {
    const { spec, rows } = read(name);
    expect(tableJson(tableModel(spec, rows))).toBe(golden(name, 'table'));
  });

  if (family === 'promoted') {
    it.each(names)('%s — every mark a client reads is drawn, and finds its row', (name) => {
      const { spec, rows } = read(name);
      const drawing = golden(name, 'expected');
      for (const mark of stage(spec, rows).readout(undefined, WHOLE_VIEW)?.marks ?? []) {
        if (mark.state === 'released') {
          expect(drawing).toContain(`"markId":${JSON.stringify(mark.markId)}`);
        }
        expect(rowOfMarkId(spec, rows, mark.markId)).toBeDefined();
      }
    });
    return;
  }

  if (family !== 'marks') return;

  it.each(names)('%s — the marks a client steps through are the golden', (name) => {
    const { spec, rows } = read(name);
    const marks = stage(spec, rows)
      .readout(undefined, WHOLE_VIEW)
      ?.marks.map((mark) => ({
        box: [mark.x0, mark.y0, mark.x1, mark.y1],
        lines: mark.lines,
        mark: mark.markId,
        ...(mark.ribbon === undefined
          ? {}
          : { ribbon: [mark.ribbon.fromY, mark.ribbon.intoY, mark.ribbon.thickness] }),
        ...(mark.rings === undefined ? {} : { rings: mark.rings }),
        state: mark.state,
        title: mark.title,
      }));
    expect(JSON.stringify(marks ?? null)).toBe(golden(name, 'marks'));
  });

  it.each(names)('%s — every mark a client reads is drawn, and finds its row', (name) => {
    const { spec, rows } = read(name);
    const drawing = golden(name, 'expected');
    for (const { markId } of stage(spec, rows).readout(undefined, WHOLE_VIEW)?.marks ?? []) {
      expect(drawing).toContain(`"markId":${JSON.stringify(markId)}`);
      const node = spec.kind === 'Sankey' && markId.startsWith(`${spec.xField}|`);
      // A region that no row names is drawn all the same.
      const rowless =
        spec.kind === 'Choropleth' &&
        !rows.some((row) => markId === `${spec.yFields[0]}|${String(row[spec.xField])}`);
      if (rowless) expect(rowOfMarkId(spec, rows, markId)).toBeUndefined();
      else if (!node) expect(rowOfMarkId(spec, rows, markId)).toBeDefined();
    }
  });
});

describe('chart lowering — the series stated one by one (Phase 3126)', () => {
  it('a list that says nothing but its columns draws what `yFields` draws', () => {
    const rows = [
      { x: 'p', a: 3, b: 5 },
      { x: 'q', a: 4, b: 2 },
    ];
    for (const kind of ['Bar', 'Line', 'Area'] as const)
      for (const stacked of [false, true]) {
        const named: ChartLowerSpec = { kind, xField: 'x', yFields: ['a', 'b'], stacked };
        const stated: ChartLowerSpec = {
          ...named,
          yFields: [],
          series: [{ field: 'a' }, { field: 'b' }],
        };
        expect(lower(stated, rows)).toEqual(lower(named, rows));
        expect(tableModel(stated, rows)).toEqual(tableModel(named, rows));
      }
  });

  it('the table reads each column by its field, whatever the header calls it', () => {
    const table = tableModel(
      {
        kind: 'Bar',
        xField: 'x',
        yFields: [],
        series: [{ field: 'a', label: { kind: 'Literal', value: 'Amount' }, role: 'Forecast' }],
      },
      [{ x: 'p', a: 3 }],
    );
    expect(table?.columns).toEqual(['x', 'Amount (forecast)']);
    expect(table?.fields).toEqual(['x', 'a']);
  });
});

// Phase 2804 — the data-table alternative (`chart-lowering/table-model/`, the
// reference host's Phase 2776 subfamily). Each case is a BYTE COPY of an
// existing chart-lowering input beside `<name>.table.json`: the table model in
// canonical JSON (`caption` as the `TextSource`'s canonical form), or `null`
// where the cost caps refuse the chart. A subdirectory, so the top-level
// enumeration above never reads it.
const tableJson = (table: ChartTable | null): string => {
  if (table === null) return 'null';
  if (table.caption.kind !== 'Literal')
    throw new Error('a table-model caption is a Literal in every corpus case');
  return JSON.stringify({
    caption: table.caption.value,
    columns: table.columns,
    rowCount: table.rowCount,
    rows: table.rows,
  });
};

describe('chart lowering — the data-table alternative (Phase 2804)', () => {
  const dir = join(CHART_LOWERING_DIR, 'table-model');
  const names = existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith('.input.json'))
        .map((f) => f.slice(0, -'.input.json'.length))
        .sort()
    : [];

  it('every input has its table golden, and the subfamily is not empty', () => {
    if (!existsSync(dir)) return;
    const goldens = readdirSync(dir)
      .filter((f) => f.endsWith('.table.json'))
      .map((f) => f.slice(0, -'.table.json'.length))
      .sort();
    expect(goldens).toEqual(names);
    // A subfamily that lost its cases would make the sweep below vacuous.
    expect(names.length).toBeGreaterThanOrEqual(25);
  });

  it.each(names)('%s yields its table golden byte-for-byte', (name) => {
    const expected = readFileSync(join(dir, `${name}.table.json`), 'utf8');
    const { spec, rows } = specAndRows(readInput(name, dir));
    expect(tableJson(tableModel(spec, rows))).toBe(expected);
  });

  it('the caption is the title carried unresolved, or minted from the kind', () => {
    const rows = [{ x: 'p', a: 1, b: 2 }];
    const bound: TextSource = { kind: 'Bound', binding: { kind: 'State', key: 'title' } } as never;
    const spec: ChartLowerSpec = { kind: 'Bar', xField: 'x', yFields: ['a', 'b'], title: bound };
    expect(tableModel(spec, rows)?.caption).toBe(bound);
    const untitled = tableModel(
      { kind: 'Area', xField: 'x', yFields: ['a', 'b'], stacked: true },
      rows,
    );
    expect(untitled?.caption).toEqual({ kind: 'Literal', value: 'Stacked area chart data' });
  });

  it('no rows, or a chart the caps refuse, offers no table', () => {
    expect(tableModel({ kind: 'Bar', xField: 'x', yFields: ['v'] }, [])).toBeNull();
    const many = Array.from({ length: 33 }, (_, i) => `s${i}`);
    const wide = [{ x: 'q', ...Object.fromEntries(many.map((f, i) => [f, i])) }];
    expect(tableModel({ kind: 'Bar', xField: 'x', yFields: many }, wide)).toBeNull();
    const deep = Array.from({ length: 10_001 }, (_, i) => ({ x: `r${i}`, v: i }));
    expect(tableModel({ kind: 'Line', xField: 'x', yFields: ['v'] }, deep)).toBeNull();
  });

  it('past the row limit the table holds the first rows and states the count', () => {
    const rows = Array.from({ length: TABLE_ROW_LIMIT + 3 }, (_, i) => ({ x: `r${i}`, v: i }));
    const table = tableModel({ kind: 'Line', xField: 'x', yFields: ['v'] }, rows)!;
    expect(table.rows).toHaveLength(TABLE_ROW_LIMIT);
    expect(table.rowCount).toBe(TABLE_ROW_LIMIT + 3);
    expect(table.rows[TABLE_ROW_LIMIT - 1]).toEqual([
      `r${TABLE_ROW_LIMIT - 1}`,
      `${TABLE_ROW_LIMIT - 1}`,
    ]);
  });
});

// Phase 3124 — what a chart's layout cost its reader (`chart-lowering/diagnostics/`,
// WIRE_FORMAT §3.6.46). Each input is a chart in the shape of the family it comes
// from, and its golden the diagnostics' canonical JSON, or the refusal's. This host
// lowers every kind the family holds, so no case is listed as not lowered.
describe('chart lowering — the layout diagnostics (Phase 3124)', () => {
  const dir = join(CHART_LOWERING_DIR, 'diagnostics');
  const names = existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith('.input.json'))
        .map((f) => f.slice(0, -'.input.json'.length))
        .sort()
    : [];
  const diagnose = (name: string) => {
    const { spec, rows, style } = specAndRows(readInput(name, dir));
    return tryLowerWithDiagnostics(spec, rows, style);
  };

  it('every input has its golden, and the subfamily is not empty', () => {
    if (!existsSync(dir)) return;
    const goldens = readdirSync(dir)
      .filter((f) => f.endsWith('.expected.json'))
      .map((f) => f.slice(0, -'.expected.json'.length))
      .sort();
    expect(goldens).toEqual(names);
    expect(names.length).toBeGreaterThanOrEqual(21);
  });

  it.each(names)('%s measures its golden byte-for-byte', (name) => {
    const result = diagnose(name);
    const answer = 'refusal' in result ? { refusal: result.refusal } : result.diagnostics;
    expect(JSON.stringify(answer)).toBe(readFileSync(join(dir, `${name}.expected.json`), 'utf8'));
  });

  it.each(names)('%s draws what `lower` draws', (name) => {
    const { spec, rows, style } = specAndRows(readInput(name, dir));
    expect(diagnose(name).drawing).toEqual(lower(spec, rows, style));
  });

  it('a clean chart has no finding, and every finding is raised by some case', () => {
    if (!existsSync(dir)) return;
    const codes = (name: string): string[] => {
      const result = diagnose(name);
      return 'refusal' in result ? [] : result.diagnostics.findings.map((f) => f.code);
    };
    expect(codes('clean')).toEqual([]);
    expect([...new Set(names.flatMap(codes))].sort()).toEqual([
      'annotation-labels-suppressed',
      'category-labels-truncated',
      'data-labels-suppressed',
      'legend-band-overflowed',
      'legend-entries-hidden',
      'legend-labels-truncated',
      'plot-area-starved',
      'scatter-overplotted',
      'tick-labels-truncated',
      'x-labels-vertical',
    ]);
  });
});
