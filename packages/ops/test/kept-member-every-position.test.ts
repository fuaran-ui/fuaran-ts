// ============================================================================
//  Phase 2908 — every position of the corpus's node fixtures keeps an
//  undeclared member (WIRE_FORMAT.md §15.8, ruled 2026-11-28 and 2026-11-29).
//
//  For every object of every `nodes/` fixture, one undeclared member is placed
//  on it, once with the fixture as it stands (A) and, where the object is not
//  the root, once with the object reduced to its minimal form (B: `{}`, or its
//  `$type` alone). Each probed document must decode and re-encode holding the
//  member exactly once. A B form whose control (the minimal object without the
//  member) is itself refused is not a document, so it is not probed.
//
//  The domain is every object decoded against a closed table. An object whose
//  declared type is an open map (`FragmentRef.args`, `Mount.inputs`,
//  `TonedPill.map`) is not one: a member placed there is an entry of the map,
//  typed by it, so `"zzProbe":1` is an ill-typed entry the decoder refuses.
//
//  The exceptions are §15.8's, and no other:
//    - the hosted slot: an object that is, or lies inside, a `Transform` or an
//      `Expr` binding (its columnar source and schema, its pipeline and every
//      stage, every expression and cell) keeps the column codec's rule (§3.6.26);
//    - the `Print` arm, an enumerated refusal (§3.6.14): it takes no payload, so
//      the probed document is refused;
//    - a `hostOnly` row: declared, never written, read and dropped (a
//      `"<closure>"` sentinel). Its wire form is a string, so no object of the
//      node corpus sits there and the probe never meets one;
//    - a closed artefact (§18.3, §26.1, the page and demanded documents of
//      §32): none is a node fixture, so the probe never meets one.
// ============================================================================

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  KIND_FIELDS,
  NODE_FIELDS,
  OP_FIELDS,
  RECORD_FIELDS,
  UNION_CASES,
  type FieldRow,
  type IdlType,
} from '@fuaran-ui/schema';

import { decodeNode, encodeNode, parse, renderAstCanonical, type JsonAst } from '../src/index.js';

import { wireCorpusRoot } from '../../../dev-scripts/corpus-root.mjs';

const PROBE = 'zzProbe';
const nodesDir = join(wireCorpusRoot(), 'nodes');

type Step = string | number;

/** Every object of a document, by its path of member names and indices, the root first. */
const objectsOf = (j: JsonAst, at: readonly Step[] = []): (readonly Step[])[] => {
  if (j.kind === 'JArray') return j.items.flatMap((x, i) => objectsOf(x, [...at, i]));
  if (j.kind !== 'JObject') return [];
  return [at, ...[...j.fields].flatMap(([k, v]) => objectsOf(v, [...at, k]))];
};

const at = (j: JsonAst, path: readonly Step[]): JsonAst =>
  path.reduce<JsonAst>((n, s) => {
    if (typeof s === 'number' && n.kind === 'JArray') return n.items[s]!;
    if (typeof s === 'string' && n.kind === 'JObject') return n.fields.get(s)!;
    throw new Error(`no ${String(s)} below a ${n.kind}`);
  }, j);

const tagOf = (j: JsonAst): string | undefined => {
  if (j.kind !== 'JObject') return undefined;
  const t = j.fields.get('$type');
  return t !== undefined && t.kind === 'JString' ? t.value : undefined;
};

/** The document with the object at `path` replaced by `f` of it. */
const replacing = (
  j: JsonAst,
  path: readonly Step[],
  f: (o: ReadonlyMap<string, JsonAst>) => Map<string, JsonAst>,
): JsonAst => {
  if (path.length === 0) {
    if (j.kind !== 'JObject') throw new Error('not an object');
    return { kind: 'JObject', fields: f(j.fields) };
  }
  const [s, ...rest] = path;
  if (typeof s === 'number' && j.kind === 'JArray') {
    const items = [...j.items];
    items[s] = replacing(items[s]!, rest, f);
    return { kind: 'JArray', items };
  }
  if (typeof s === 'string' && j.kind === 'JObject')
    return {
      kind: 'JObject',
      fields: new Map(j.fields).set(s, replacing(j.fields.get(s)!, rest, f)),
    };
  throw new Error('path does not resolve');
};

const withProbe = (o: ReadonlyMap<string, JsonAst>): Map<string, JsonAst> =>
  new Map(o).set(PROBE, { kind: 'JNumber', value: 1 });

const minimal = (o: ReadonlyMap<string, JsonAst>): Map<string, JsonAst> => {
  const t = o.get('$type');
  return t === undefined ? new Map() : new Map([['$type', t]]);
};

/** The §15.8 hosted slot: the object at `path` is, or lies inside, a `Transform` or `Expr` binding. */
const inHostedSlot = (doc: JsonAst, path: readonly Step[]): boolean =>
  [...Array(path.length + 1).keys()].some((n) =>
    ['Transform', 'Expr'].includes(tagOf(at(doc, path.slice(0, n))) ?? ''),
  );

const caseOf = (
  cases: Record<string, readonly FieldRow[]> | undefined,
  j: JsonAst,
): readonly FieldRow[] | undefined => {
  const t = tagOf(j);
  return cases === undefined || t === undefined ? undefined : cases[t];
};

/** The declared rows of an object of type `t`, read by its `$type`. */
const rowsOf = (t: IdlType, j: JsonAst): readonly FieldRow[] | undefined => {
  switch (t.$type) {
    case 'node':
      return NODE_FIELDS.concat([{ name: 'kind', opt: 'required', type: { $type: 'kind' } }]);
    case 'kind':
      return caseOf(KIND_FIELDS as Record<string, readonly FieldRow[]>, j);
    case 'op':
      return caseOf(OP_FIELDS as Record<string, readonly FieldRow[]>, j);
    case 'record':
      return (RECORD_FIELDS as Record<string, readonly FieldRow[]>)[t.name];
    case 'union':
      return caseOf(
        (UNION_CASES as Record<string, Record<string, readonly FieldRow[]>>)[t.name],
        j,
      );
    default:
      return undefined;
  }
};

/**
 * The declared type of the value at `path`, walked from the node envelope by the
 * generated tables; `undefined` below a member no table types (a `hosted` or `var`
 * member, read by a hand-written reader).
 */
const declaredTypeAt = (doc: JsonAst, path: readonly Step[]): IdlType | undefined => {
  let t: IdlType | undefined = { $type: 'node' };
  let j = doc;
  for (const s of path) {
    if (t === undefined) return undefined;
    if (t.$type === 'list') t = t.of;
    else if (t.$type === 'map') t = t.values;
    else if (typeof s === 'string') t = rowsOf(t, j)?.find((r) => r.name === s)?.type;
    else return undefined;
    j = at(j, [s]);
  }
  return t;
};

type Outcome =
  | { readonly refused: true; readonly code: string; readonly path: string }
  | { readonly refused: false; readonly count: number };

const probed = (doc: JsonAst): Outcome => {
  const r = decodeNode(renderAstCanonical(doc));
  if (!r.ok) return { refused: true, code: r.error.code, path: r.error.path };
  const out = encodeNode(r.value);
  return { refused: false, count: out.split(`"${PROBE}":1`).length - 1 };
};

const where = (path: readonly Step[]): string =>
  '$' + path.map((s) => (typeof s === 'number' ? `[${s}]` : `.${s}`)).join('');

interface Tally {
  kept: number;
  hostedSlot: number;
  printArm: number;
  openMap: number;
  controlRefused: number;
}

/**
 * Every position of every node fixture that does not keep its probe member,
 * outside the exceptions above, as `fixture variant path: what happened`.
 */
const droppedPositions = (): { readonly dropped: string[]; readonly tally: Tally } => {
  const dropped: string[] = [];
  const tally: Tally = { kept: 0, hostedSlot: 0, printArm: 0, openMap: 0, controlRefused: 0 };
  const files = readdirSync(nodesDir)
    .filter((f) => f.endsWith('.json'))
    .sort();
  for (const file of files) {
    const name = file.slice(0, -'.json'.length);
    const parsed = parse(readFileSync(join(nodesDir, file), 'utf8').trimEnd());
    if (!parsed.ok) throw new Error(`${file}: ${parsed.error.message}`);
    const doc = parsed.value;
    if (!decodeNode(renderAstCanonical(doc)).ok) throw new Error(`${file} does not decode`);
    for (const path of objectsOf(doc)) {
      if (inHostedSlot(doc, path)) {
        tally.hostedSlot += 1;
        continue;
      }
      const variants: [string, JsonAst][] = [['A', replacing(doc, path, withProbe)]];
      if (path.length > 0) {
        if (probed(replacing(doc, path, minimal)).refused) tally.controlRefused += 1;
        else variants.push(['B', replacing(doc, path, (o) => withProbe(minimal(o)))]);
      }
      for (const [variant, d] of variants) {
        const o = probed(d);
        const label = `${name} ${variant} ${where(path)}`;
        if (!o.refused) {
          if (o.count === 1) tally.kept += 1;
          else dropped.push(`${label}: written ${o.count} times`);
        } else if (o.path === `${where(path)}.${PROBE}` && tagOf(at(doc, path)) === 'Print') {
          tally.printArm += 1;
        } else if (
          o.path === `${where(path)}.${PROBE}` &&
          declaredTypeAt(doc, path)?.$type === 'map'
        ) {
          tally.openMap += 1;
        } else dropped.push(`${label}: refused ${o.code} at ${o.path}`);
      }
    }
  }
  return { dropped, tally };
};

/**
 * Not an exception: the one B form whose base form is not yet ruled. An empty
 * `DateTimeRangePair` as a `State` default has no agreed canonical form across
 * the hosts (Phase 2911 rules on it): this host reads the unreadable pair as its
 * placeholder, which makes the field's value its auto-binding, omitted whole, so
 * the member has no object to travel with. Pinned, so the ruling's change is seen.
 */
const AWAITING_RULING = [
  'form-date-range B $.kind.fields[1].kind.value.defaultValue: written 0 times',
];

describe('every position of the node fixtures keeps an undeclared member (Phase 2908)', () => {
  const { dropped, tally } = droppedPositions();

  it('reads the whole node corpus', () => {
    expect(readdirSync(nodesDir).filter((f) => f.endsWith('.json')).length).toBeGreaterThan(250);
    expect(tally.kept).toBeGreaterThan(3500);
  });

  it('meets each exception it allows', () => {
    expect(tally.hostedSlot).toBeGreaterThan(0);
    expect(tally.printArm).toBeGreaterThan(0);
    expect(tally.openMap).toBeGreaterThan(0);
  });

  it('every object keeps its member, outside the §15.8 exceptions', () => {
    expect(dropped).toEqual(AWAITING_RULING);
  });
});
