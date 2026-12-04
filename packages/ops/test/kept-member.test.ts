// ============================================================================
//  Phase 2881 — keeping an undeclared member (WIRE_FORMAT.md §15.8, D45): the
//  properties the corpus vectors do not reach on their own.
//
//   1. The guard: no corpus fixture keeps anything. A declared member the
//      decoder never reads looks undeclared, so every node, op and lenient
//      fixture (and every validate-family tree) must decode with every slot
//      empty; a slot that is not is a declared member this host would write
//      twice and warn about.
//   2. A record the encoder omits at its default still holds a kept member.
//      An object a hand-written reader decodes against a closed table keeps
//      one, one case per family of those positions (Phase 2908).
//   3. One property per op family: apply then encode keeps every entry not
//      under a member the op writes, and the op's own value brings its own.
//   4. The default decoder never refuses an undeclared member: every node
//      fixture, seeded with one in every object, decodes (or is refused only at
//      a seeded member: a map entry or the `Print` arm), and re-encodes to a
//      fixed point.
//   5. A kept member passes no gate that would refuse it declared, and no edit
//      writes or names one.
// ============================================================================

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { CLOSED_PROFILE, type KeptMembers, type Node } from '@fuaran-ui/schema';

import {
  ChildReach as Reach,
  apply,
  applyKept,
  children,
  decodeNode,
  decodeOp,
  decodeOpKept,
  encodeNode,
  encodeOpKept,
  keptOp,
  parse,
  renderAstCanonical,
  type JsonAst,
} from '../src/index.js';

import { wireCorpusRoot } from '../../../dev-scripts/corpus-root.mjs';

const corpusRoot = wireCorpusRoot();
const read = (rel: string): string => readFileSync(join(corpusRoot, rel), 'utf8');

interface Fixture {
  readonly id: string;
  readonly kind: string;
  readonly decoder: string;
  readonly inputFile: string;
}

const manifest = JSON.parse(read('manifest.json')) as { readonly fixtures: readonly Fixture[] };
const nodeFixtures = manifest.fixtures.filter(
  (f) => (f.kind === 'node-round-trip' || f.kind === 'lenient-accept') && f.decoder === 'node',
);
const opFixtures = manifest.fixtures.filter(
  (f) => (f.kind === 'op-round-trip' || f.kind === 'lenient-accept') && f.decoder === 'op',
);

/** Every non-empty kept-member slot in a decoded value, by where it was found. */
const slotsIn = (value: unknown): string[] => {
  const found: string[] = [];
  const walk = (v: unknown, at: string): void => {
    if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${at}[${i}]`));
    else if (v !== null && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) {
        if (k === 'keptMembers') {
          const entries = (x as KeptMembers).entries;
          if (entries.length > 0) found.push(`${at}: ${JSON.stringify(entries)}`);
        } else walk(x, `${at}.${k}`);
      }
    }
  };
  walk(value, '$');
  return found;
};

describe('the guard — no corpus fixture keeps a declared member', () => {
  it('reads a non-trivial fixture set', () => {
    expect(nodeFixtures.length).toBeGreaterThan(100);
    expect(opFixtures.length).toBeGreaterThan(10);
  });

  it.each(nodeFixtures.map((f) => [f.id, f] as const))('node %s', (_id, f) => {
    const r = decodeNode(read(f.inputFile));
    expect(r.ok, JSON.stringify(r)).toBe(true);
    if (r.ok) expect(slotsIn(r.value)).toEqual([]);
  });

  it.each(opFixtures.map((f) => [f.id, f] as const))('op %s', (_id, f) => {
    const r = decodeOpKept(read(f.inputFile));
    expect(r.ok, JSON.stringify(r)).toBe(true);
    if (r.ok) {
      expect(r.value.keptMembers.entries).toEqual([]);
      expect(slotsIn(r.value.op)).toEqual([]);
    }
  });

  const validate = JSON.parse(read('validate/manifest.json')) as {
    readonly vectors: readonly { readonly id: string; readonly tree: string }[];
  };
  it.each(validate.vectors.map((v) => [v.id, v] as const))('validate tree %s', (_id, v) => {
    const r = decodeNode(v.tree);
    expect(r.ok, JSON.stringify(r)).toBe(true);
    if (r.ok) expect(slotsIn(r.value)).toEqual([]);
  });
});

describe('a record omitted at its default still holds a kept member', () => {
  it.each([
    ['style', '{"id":"a","kind":{"$type":"Heading","level":2,"text":"Hi"},"style":{"zzz":1}}'],
    ['state', '{"id":"a","kind":{"$type":"Heading","level":2,"text":"Hi"},"state":{"zzz":[1,2]}}'],
  ])('%s', (_name, doc) => {
    const r = decodeNode(doc);
    expect(r.ok).toBe(true);
    if (r.ok) expect(encodeNode(r.value)).toBe(doc);
  });
});

// Phase 2952 — a `Switch.on` State with no default is written as the compact
// `stateKey`, which has no object to hold a member; a kept member under it writes
// the selector in full instead, as on the reference, Go and Rust hosts.
describe('a kept member under a compact Switch selector writes it in full (Phase 2952)', () => {
  const sw = (on: string): string =>
    `{"id":"w","kind":{"$type":"Switch","cases":[{"child":{"id":"a","kind":{"$type":"Markdown","text":"A"}},"match":"a"}],"default":{"id":"b","kind":{"$type":"Markdown","text":"B"}},${on}}}`;
  it.each([
    ['no default', '"on":{"$type":"State","key":"k","x":1}'],
    ['a null default', '"on":{"$type":"State","defaultValue":null,"key":"k","x":1}'],
  ])('%s', (_name, on) => {
    const r = decodeNode(sw(on));
    expect(r.ok).toBe(true);
    if (r.ok) expect(encodeNode(r.value)).toBe(sw('"on":{"$type":"State","key":"k","x":1}'));
  });
});

// ─── 2b. The hand-decoded positions (Phase 2908, ruled 2026-11-29) ───────────
//
// An object this host's own hand-written reader decodes against a closed table
// is an ordinary §15.8 position, though the generated table types its member
// `hosted` or by a type parameter. One case per family of those positions; each
// document is canonical, so keeping is the bytes coming back unchanged.

describe('an object a hand-written reader decodes against a closed table keeps a member', () => {
  const form = (field: string): string =>
    `{"id":"f","kind":{"$type":"Form","fields":[${field}],"onSubmit":{"$type":"Chain","ops":[]},"submitLabel":"Save"}}`;
  it.each([
    [
      'a Binding case in a form-field value',
      form(
        '{"id":"n","kind":{"$type":"Text","value":{"$type":"State","defaultValue":"","key":"name","zzz":1}},"label":"Name"}',
      ),
    ],
    [
      'a Binding case in a filter value',
      '{"id":"f","kind":{"$type":"Filters","items":[{"kind":{"$type":"RangedNumber","value":{"$type":"Filter","defaultValue":0,"name":"p","zzz":1}},"label":"P","name":"p"}]}}',
    ],
    [
      "a Local binding's flushOn, codec and initialFrom",
      form(
        '{"id":"u","kind":{"$type":"Number","value":{"$type":"Local","codec":{"$type":"Number","decimals":2,"zc":2},"commitTo":"price","flushOn":{"$type":"OnBlur","zf":1},"format":"<closure>","initialFrom":{"$type":"State","defaultValue":0,"key":"price","zi":3},"parse":"<closure>","zl":4}},"label":"Price"}',
      ),
    ],
    [
      'a Static option row, its labels and the binding inside Bound',
      '{"id":"s","kind":{"$type":"Select","label":"Region","source":{"$type":"Static","value":[{"label":"UK","value":"uk","zr":1},{"label":{"$type":"Bound","binding":{"$type":"State","defaultValue":"France","key":"fr","zb":3},"zl":2},"value":"fr"},{"label":{"$type":"I18n","args":{},"key":"region.de","zi":4},"value":"de"}]},"value":{"$type":"Static","value":"uk"}}}',
    ],
    [
      'a Static map-marker row',
      '{"id":"m","kind":{"$type":"Map","centreLatitude":51.5,"centreLongitude":2.35,"source":{"$type":"Static","value":[{"label":"London","latitude":51.5,"longitude":-0.12,"zzz":1}]},"zoom":4}}',
    ],
    [
      'an I18n argument written as a binding',
      '{"id":"t","kind":{"$type":"Markdown","text":{"$type":"I18n","args":{"count":{"$type":"State","key":"cartCount","zzz":1}},"key":"cart.remaining"}}}',
    ],
    [
      'a bare Range value',
      '{"id":"f","kind":{"$type":"Filters","items":[{"kind":{"$type":"Range","value":{"max":100,"min":0,"zzz":1}},"label":"Age","name":"age"}]}}',
    ],
    [
      'a DateTimeRange State default',
      form(
        '{"id":"s","kind":{"$type":"DateTimeRange","value":{"$type":"State","defaultValue":{"from":"08:00","to":"17:00","zd":1},"key":"shift","zs":2},"variant":"Time"},"label":"Shift"}',
      ),
    ],
  ])('%s', (_name, doc) => {
    const r = decodeNode(doc);
    expect(r.ok, JSON.stringify(r)).toBe(true);
    if (r.ok) expect(encodeNode(r.value)).toBe(doc);
  });
});

// ─── 3. One property per op family ───────────────────────────────────────────

/** The base tree: kept members on the root, a heading (envelope, kind, accessibility, style, state), a metric and an empty box. */
const BASE =
  '{"id":"card","kind":{"$type":"Box","children":[' +
  '{"accessibility":{"ha":3,"role":"status"},"hz":1,"id":"h","kind":{"$type":"Heading","hk":2,"level":1,"text":"Sales"},"state":{"ht":5},"style":{"hs":4}},' +
  '{"id":"m","kind":{"$type":"Metric","label":"Revenue","mk":7,"value":{"$type":"Static","mv":8,"value":1}},"mz":6},' +
  '{"bz":9,"id":"b","kind":{"$type":"Box","children":[],"layout":{"$type":"Flex","direction":"Vertical"},"role":"Group"}}' +
  '],"layout":{"$type":"Flex","direction":"Vertical"},"rk":11,"role":"Card"},"rz":10}';

/** Each node's kept members, as `id path=value`, sorted: the observable the property compares. */
const keptByNode = (tree: Node<unknown>): string[] => {
  const out: string[] = [];
  const visit = (n: Node<unknown>): void => {
    for (const e of n.keptMembers?.entries ?? [])
      out.push(`${n.id} ${e.path.join('.')}=${JSON.stringify(e.value)}`);
    for (const c of children(n, Reach.all)) visit(c);
  };
  visit(tree);
  return out.sort();
};

const baseTree = (): Node<unknown> => {
  const r = decodeNode(BASE);
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
};

const BASE_KEPT = [
  'b bz=9',
  'card kind.rk=11',
  'card rz=10',
  'h accessibility.ha=3',
  'h hz=1',
  'h kind.hk=2',
  'h state.ht=5',
  'h style.hs=4',
  'm kind.mk=7',
  'm kind.value.mv=8',
  'm mz=6',
];

const without = (gone: readonly string[], plus: readonly string[] = []): string[] =>
  [...BASE_KEPT.filter((e) => !gone.includes(e)), ...plus].sort();

interface FamilyCase {
  readonly family: string;
  readonly op: string;
  readonly expected: readonly string[];
}

const FAMILIES: readonly FamilyCase[] = [
  {
    family: 'EditNode',
    op: '{"$type":"EditNode","newKind":{"$type":"Heading","level":3,"nk":12,"text":"Sales"},"target":"h"}',
    expected: without(['h kind.hk=2'], ['h kind.nk=12']),
  },
  {
    family: 'UpdateProp',
    op: '{"$type":"UpdateProp","path":"Text","target":"h","value":"Bye"}',
    expected: BASE_KEPT,
  },
  {
    family: 'ReplaceBinding',
    op: '{"$type":"ReplaceBinding","binding":{"$type":"Static","bb":13,"value":2},"slot":"Value","target":"m"}',
    expected: without(['m kind.value.mv=8'], ['m kind.value.bb=13']),
  },
  {
    family: 'UpdateStyle',
    op: '{"$type":"UpdateStyle","style":{"us":14},"target":"h"}',
    expected: without(['h style.hs=4'], ['h style.us=14']),
  },
  {
    family: 'PatchStyle',
    op: '{"$type":"PatchStyle","style":{"tone":"Default"},"target":"h"}',
    expected: BASE_KEPT,
  },
  {
    family: 'UpdateState',
    op: '{"$type":"UpdateState","state":{"ust":15},"target":"h"}',
    expected: without(['h state.ht=5'], ['h state.ust=15']),
  },
  {
    family: 'UpdateAccessibility',
    op: '{"$type":"UpdateAccessibility","accessibility":{"role":"note","ua":16},"target":"h"}',
    expected: without(['h accessibility.ha=3'], ['h accessibility.ua=16']),
  },
  {
    family: 'UpdateTooltip',
    op: '{"$type":"UpdateTooltip","target":"h","tooltip":{"$type":"I18n","args":{},"key":"k","ut":17}}',
    expected: without([], ['h tooltip.ut=17']),
  },
  {
    family: 'InsertChild',
    op: '{"$type":"InsertChild","child":{"cz":18,"id":"c","kind":{"$type":"Heading","ck":19,"level":2,"text":"Hi"}},"parentId":"card"}',
    expected: without([], ['c cz=18', 'c kind.ck=19']),
  },
  {
    family: 'RemoveNode',
    op: '{"$type":"RemoveNode","target":"m"}',
    expected: without(['m kind.mk=7', 'm kind.value.mv=8', 'm mz=6']),
  },
  {
    family: 'MoveNode',
    op: '{"$type":"MoveNode","newParentId":"b","target":"h"}',
    expected: BASE_KEPT,
  },
  {
    family: 'ReorderChildren',
    op: '{"$type":"ReorderChildren","newOrder":["b","m","h"],"parentId":"card"}',
    expected: BASE_KEPT,
  },
  {
    family: 'ReplaceRoot',
    op: '{"$type":"ReplaceRoot","node":{"id":"r2","kind":{"$type":"Heading","level":1,"r2k":20,"text":"New"},"r2z":21}}',
    expected: ['r2 kind.r2k=20', 'r2 r2z=21'],
  },
  {
    family: 'Batch',
    op: '{"$type":"Batch","ops":[{"$type":"UpdateProp","path":"Text","target":"h","value":"Bye"},{"$type":"EditNode","newKind":{"$type":"Heading","level":2,"text":"Hi","zk":22},"target":"h"}]}',
    expected: without(['h kind.hk=2'], ['h kind.zk=22']),
  },
];

describe('apply then encode keeps every entry not under a written member (one property per op family)', () => {
  it('the base tree decodes with every kept member in its slot', () => {
    expect(keptByNode(baseTree())).toEqual(BASE_KEPT);
    expect(encodeNode(baseTree())).toBe(BASE);
  });

  it('covers every op family', () => {
    expect(new Set(FAMILIES.map((f) => f.family)).size).toBe(14);
  });

  it.each(FAMILIES.map((f) => [f.family, f] as const))('%s', (_family, f) => {
    const op = decodeOpKept(f.op);
    expect(op.ok, JSON.stringify(op)).toBe(true);
    if (!op.ok) return;
    expect(encodeOpKept(op.value)).toBe(f.op);
    const r = applyKept(baseTree(), op.value);
    expect(r.ok, JSON.stringify(r)).toBe(true);
    if (!r.ok) return;
    expect(keptByNode(r.value.newTree)).toEqual([...f.expected].sort());
    // What the slots hold is what the bytes hold: the encoding decodes to the same slots.
    const again = decodeNode(encodeNode(r.value.newTree));
    expect(again.ok).toBe(true);
    if (again.ok) expect(keptByNode(again.value)).toEqual([...f.expected].sort());
  });

  it('an authored op carries the empty slot, and brings nothing', () => {
    const op = decodeOp(FAMILIES[0]!.op);
    expect(op.ok).toBe(true);
    if (!op.ok) return;
    const viaApply = apply(baseTree(), op.value);
    const viaEmpty = applyKept(baseTree(), keptOp(op.value));
    expect(viaApply.ok && viaEmpty.ok).toBe(true);
    if (viaApply.ok && viaEmpty.ok) {
      expect(keptByNode(viaApply.value.newTree)).toEqual(without(['h kind.hk=2']));
      expect(encodeNode(viaEmpty.value.newTree)).toBe(encodeNode(viaApply.value.newTree));
    }
  });
});

// ─── 4. The default decoder never refuses an undeclared member ───────────────

const SEED = 'zzKept';

/** `doc` with `"zzKept":1` added to every object, through this package's own parser and renderer. */
const seeded = (doc: string): string => {
  const seed = (j: JsonAst): JsonAst => {
    if (j.kind === 'JArray') return { kind: 'JArray', items: j.items.map(seed) };
    if (j.kind !== 'JObject') return j;
    const fields = new Map<string, JsonAst>();
    for (const [k, v] of j.fields) fields.set(k, seed(v));
    fields.set(SEED, { kind: 'JNumber', value: 1 });
    return { kind: 'JObject', fields };
  };
  const parsed = parse(doc);
  if (!parsed.ok) throw new Error(parsed.error.message);
  return renderAstCanonical(seed(parsed.value));
};

/**
 * Where a seeded document may be refused: AT a seeded member (an entry of a map
 * whose values are typed, or the payload-free `Print` arm), or inside a hosted
 * columnar source, whose owner's codec keeps its own rule (§15.8, §3.6.26) and
 * names the source rather than the member.
 */
const refusedAtTheSeed = (path: string): boolean =>
  path.endsWith(`.${SEED}`) || path.endsWith('.source.source');

describe('the default decoder never refuses an undeclared member', () => {
  const outcomes = nodeFixtures.map((f) => {
    const doc = seeded(read(f.inputFile));
    return { id: f.id, doc, r: decodeNode(doc) };
  });

  it('most seeded fixtures decode', () => {
    const decoded = outcomes.filter((o) => o.r.ok).length;
    expect(decoded / outcomes.length).toBeGreaterThan(0.85);
  });

  it.each(outcomes.map((o) => [o.id, o] as const))('%s', (_id, o) => {
    if (!o.r.ok) {
      expect(refusedAtTheSeed(o.r.error.path), `${o.r.error.code} ${o.r.error.path}`).toBe(true);
      return;
    }
    const once = encodeNode(o.r.value);
    const twice = decodeNode(once);
    expect(twice.ok).toBe(true);
    if (twice.ok) expect(encodeNode(twice.value)).toBe(once);
  });
});

// ─── 5. Gates and edits ──────────────────────────────────────────────────────

describe('a kept member passes no gate and no edit names one', () => {
  const keptMount =
    '{"id":"a","kind":{"$type":"Heading","level":2,"text":"Hi","zzz":{"$type":"Mount","guest":"g"}}}';

  it('a kept Mount is not a node: the child walk never reaches it', () => {
    const r = decodeNode(keptMount);
    expect(r.ok).toBe(true);
    if (r.ok) expect(children(r.value, Reach.all)).toEqual([]);
  });

  it('under the closed profile the kept Mount is refused at its member, as a declared one is at its kind', () => {
    const kept = decodeNode(keptMount, CLOSED_PROFILE);
    expect(kept.ok).toBe(false);
    if (!kept.ok) {
      expect(kept.error.code).toBe('KIND_NOT_ADMITTED');
      expect(kept.error.path).toBe('$.kind.zzz');
    }
  });

  it('ReplaceBinding naming an undeclared slot is refused, and the tree keeps its members', () => {
    const op = decodeOp(
      '{"$type":"ReplaceBinding","binding":{"$type":"Static","value":2},"slot":"Mk","target":"m"}',
    );
    expect(op.ok).toBe(true);
    if (!op.ok) return;
    const r = apply(baseTree(), op.value);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('SlotNotFound');
  });
});

// Phase 2911 (WIRE_FORMAT.md §5, ruled 2026-11-30): a `defaultValue` the slot's parser
// cannot read is a VALUE. It is written back as the document carried it, re-encoded
// canonically, and the binding is then not the field's auto-binding. And §15.8 rule 5: a
// kept member under a value equal to its auto-binding is written, with the object.
describe('an unreadable default is written back as carried (Phase 2911)', () => {
  const form = (field: string): string =>
    `{"id":"t","kind":{"$type":"Form","fields":[${field}],"onSubmit":{"$type":"Chain","ops":[]},"submitLabel":"Go"}}`;
  const dtr = (value: string): string =>
    form(
      `{"id":"shift","kind":{"$type":"DateTimeRange","value":${value},"variant":"Time"},"label":"Shift"}`,
    );
  const text = (value: string): string =>
    form(`{"id":"f","kind":{"$type":"Text","value":${value}},"label":"F"}`);
  const chip = (kind: string, name: string): string =>
    `{"id":"t","kind":{"$type":"Filters","items":[{"kind":${kind},"label":"L","name":"${name}"}]}}`;
  const same: readonly (readonly [string, string])[] = [
    ['the empty pair at the field key', dtr('{"$type":"State","defaultValue":{},"key":"shift"}')],
    [
      'a pair holding only an undeclared member',
      dtr('{"$type":"State","defaultValue":{"zzProbe":1},"key":"shift"}'),
    ],
    ['one end alone', dtr('{"$type":"State","defaultValue":{"from":"08:00"},"key":"other"}')],
    [
      'a Filter chip whose default is the empty pair',
      chip(
        '{"$type":"DateTimeRange","value":{"$type":"Filter","defaultValue":{},"name":"stay"},"variant":"Date"}',
        'stay',
      ),
    ],
    [
      'a number where the options are typed',
      form(
        '{"id":"c","kind":{"$type":"Choice","options":{"$type":"State","defaultValue":5,"key":"opts"}},"label":"C"}',
      ),
    ],
    [
      'an object where text is typed, on the Selection arm',
      '{"id":"f","kind":{"$type":"Fact","label":"L","value":{"$type":"Bound","binding":{"$type":"Selection","defaultValue":{"zzProbe":1},"field":"id","nodeId":"g"}}}}',
    ],
    [
      'an object at a text field',
      text('{"$type":"Selection","defaultValue":{"a":1},"field":"id","nodeId":"g"}'),
    ],
    [
      'a number where a switch reads a string',
      '{"id":"w","kind":{"$type":"Switch","cases":[{"child":{"id":"a","kind":{"$type":"Markdown","text":"A"}},"match":"a"}],"default":{"id":"b","kind":{"$type":"Markdown","text":"B"}},"on":{"$type":"Selection","defaultValue":5,"field":"status","nodeId":"g"}}}',
    ],
    [
      'an array where a switch reads a string',
      '{"id":"w","kind":{"$type":"Switch","cases":[{"child":{"id":"a","kind":{"$type":"Markdown","text":"A"}},"match":"a"}],"default":{"id":"b","kind":{"$type":"Markdown","text":"B"}},"on":{"$type":"Selection","defaultValue":[1],"field":"status","nodeId":"g"}}}',
    ],
    [
      'a kept member under the field auto-binding',
      text('{"$type":"State","defaultValue":"","key":"f","zzProbe":1}'),
    ],
    [
      'a kept member under the chip auto-binding',
      chip(
        '{"$type":"Choice","options":{"$type":"Static","value":[{"label":"A","value":"a"}]},"value":{"$type":"Filter","name":"tier","zzProbe":1}}',
        'tier',
      ),
    ],
  ];
  it.each(same)('%s re-encodes as itself', (_name, doc) => {
    const d = decodeNode(doc);
    expect(d.ok).toBe(true);
    if (d.ok) expect(encodeNode(d.value)).toBe(doc);
  });

  it('a null inside a carried default goes as rule 3 says, and a null element drops the default', () => {
    const member = decodeNode(
      text('{"$type":"State","defaultValue":{"a":null,"b":1,"c":{"q":[null]}},"key":"other"}'),
    );
    expect(member.ok).toBe(true);
    if (member.ok)
      expect(encodeNode(member.value)).toBe(
        text('{"$type":"State","defaultValue":{"b":1},"key":"other"}'),
      );
    const element = decodeNode(text('{"$type":"State","defaultValue":[1,null],"key":"other"}'));
    expect(element.ok).toBe(true);
    if (element.ok) expect(encodeNode(element.value)).toBe(text('{"$type":"State","key":"other"}'));
  });

  it('a carried default travels with its node through an apply', () => {
    const doc = `{"id":"root","kind":{"$type":"Box","children":[{"id":"h","kind":{"$type":"Heading","level":2,"text":"Hi"}},${dtr('{"$type":"State","defaultValue":{},"key":"shift"}')}],"layout":{"$type":"Flex","direction":"Vertical"},"role":"Card"}}`;
    const d = decodeNode(doc);
    expect(d.ok).toBe(true);
    if (!d.ok) return;
    const op = decodeOpKept('{"$type":"UpdateProp","path":"Text","target":"h","value":"Bye"}');
    expect(op.ok).toBe(true);
    if (!op.ok) return;
    const r = applyKept(d.value, op.value);
    expect(r.ok).toBe(true);
    if (r.ok) expect(encodeNode(r.value.newTree)).toContain('"defaultValue":{},"key":"shift"');
  });
});

// Phase 2926 — the family's op and apply vectors, run here so the two shapes inside an op payload (an
// unreadable default, a kept member under an auto-binding value) are seen through this host's op codec and
// apply engine: each op re-encodes to its canonical bytes, and each applied tree to the expected tree.
describe('the kept-member op and apply vectors (WIRE_FORMAT §5 and §15.8 rule 5 inside an op)', () => {
  const family = JSON.parse(read('kept-member/kept-member-vectors.json')) as {
    readonly ops: readonly {
      readonly id: string;
      readonly input: string;
      readonly canonical: string;
    }[];
    readonly apply: readonly {
      readonly id: string;
      readonly tree: string;
      readonly op: string;
      readonly expected: {
        readonly verdict: string;
        readonly tree?: string;
        readonly code?: string;
      };
    }[];
  };

  it.each(family.ops.map((v) => [v.id, v] as const))('op %s', (_id, v) => {
    const r = decodeOpKept(v.input);
    expect(r.ok, JSON.stringify(r)).toBe(true);
    if (r.ok) expect(encodeOpKept(r.value)).toBe(v.canonical);
  });

  it.each(family.apply.map((v) => [v.id, v] as const))('apply %s', (_id, v) => {
    const tree = decodeNode(v.tree);
    const op = decodeOpKept(v.op);
    expect(tree.ok && op.ok).toBe(true);
    if (!tree.ok || !op.ok) return;
    const r = applyKept(tree.value, op.value);
    if (v.expected.verdict === 'reject') {
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe(v.expected.code);
    } else {
      expect(r.ok, JSON.stringify(r)).toBe(true);
      if (r.ok) expect(encodeNode(r.value.newTree)).toBe(v.expected.tree);
    }
  });
});
