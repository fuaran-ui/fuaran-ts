// ============================================================================
//  @fuaran-ui/ops/seeds — the `Binding.State` SEEDING pass (Phase 1075).
//
//  A `Binding.State` carrying a `defaultValue` DECLARES the value of its slot
//  rather than merely falling back to it for itself, so a grid bound to
//  `$state.members` and a `Transform` deriving over the same key read the same
//  rows. This module collects those declarations once for a tree; the two
//  renderers lay the result UNDER whatever the host already furnished.
//
//  The rules are the shared-data-source charter's §4/§5, and they are stated
//  once here so the two TypeScript renderers cannot drift on them — the same
//  role `BindingWalk.stateSeeds` plays on the F# side.
//
//   * The declaring reader is ANY `Binding.State` with a present
//     `defaultValue`. There is no separate declaration site; that is the whole
//     economy of the rule.
//   * FIRST declaration in walk order wins. Two declarations of one key are a
//     defect (FUARAN106) but a renderer must still be deterministic, and it
//     must not depend on which host walked the tree.
//   * A host-reserved key is never seeded. A seed is a tree-originated write,
//     and the wire must not gain a way around a deliberate floor.
//   * The seed is the FLOOR, never an override: the host's own value wins.
//
//  THE WALK IS STRUCTURAL, and that is a deliberate difference from the F#
//  tier rather than an accident. The F# collector is a typed walk carrying an
//  explicit forward-coupling duty — a new binding-bearing field on any spec
//  must extend it or its declaration is silently dropped. A structural descent
//  over the decoded value graph has no such duty: it finds a `State` binding in
//  any slot, including one added tomorrow. It is a superset of the typed walk,
//  never a subset, so the two hosts cannot disagree by the TS side missing a
//  slot.
//
//  It moves from node to node through the package's one child enumeration
//  (`children` at `Reach.all`, Phase 2046) and walks each node's OWN payload
//  structurally, skipping the positions that enumeration hands it. So a node
//  is walked before its descendants, and a node position the enumeration does
//  not know is still reached by the structural descent — the superset
//  property above survives the shared enumeration.
//
//  It does NOT descend into DATA (Phase 2074): the value a `Static` binding
//  carries, the `defaultValue` of a `State` / `Filter` / `Selection` binding,
//  the `table` of an embedded `DataSource`, and the `value` an `Action.SetState`
//  writes. Each is a JSON value by the schema — no binding can sit inside one,
//  and the F# typed walk never looks there — so skipping them changes no seed
//  a document declares, and stops the walk visiting every cell of every
//  embedded table. ONE exception, since Phase 2811: an option's or a marker's
//  `label` is a `TextSource` (WIRE_FORMAT §5), so a `Static` option or marker
//  list can carry a `Bound` label over a `State` binding, which declares a seed
//  like any other (§24.4 rule 1). The state-seed walk reads each element's
//  `label` of a `Static` list and nothing else of the payload. The walk stays structural over everything else, so a
//  binding slot added tomorrow is still found. The result is also cached per
//  tree identity: a tree is an immutable value, so the walk runs once per tree
//  rather than once per render.
// ============================================================================

import type { Node } from '@fuaran-ui/schema';
import { controlValueDefaults, stateDefaultDeclared } from '@fuaran-ui/schema';

import { children, Reach } from './children.js';

/**
 * Keys under this prefix are HOST-OWNED: a tree-originated write naming one is
 * refused, so a tree-originated SEED naming one must be too.
 *
 * Declared here rather than imported because the TypeScript tier carries no
 * shared state-key policy module (the F# tier's `Fuaran.UI.StateKeyPolicy`).
 * It must stay in step with that definition — there is one prefix, and a host
 * that names a slot `host.<whatever>` is entitled to have every tier honour it.
 */
export const HOST_RESERVED_PREFIX = 'host.';

const isHostReserved = (key: string): boolean =>
  typeof key === 'string' && key.startsWith(HOST_RESERVED_PREFIX);

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * A `Binding.State` declaration, as the walk recognises one: the `kind` tag,
 * a string `key`, and a DECLARED `defaultValue` — the encoder's own test
 * (`stateDefaultDeclared`), so a binding seeds exactly when it writes a default.
 * The `into` target of an `Action.SetState` wears the same tag and carries no
 * `defaultValue`, which is exactly what tells a write destination from a
 * declaring read. A decoded binding whose document declared none (absent,
 * `null`, or a default its reader could not read: `defaultDeclared: false`)
 * declares nothing, though its decoder may hold the slot's typed reading of
 * `null` there (§5, §24.4 rule 1; Phase 2952).
 */
const isStateDeclaration = (v: unknown): v is { key: string; defaultValue: unknown } =>
  isPlainObject(v) &&
  v['kind'] === 'State' &&
  typeof v['key'] === 'string' &&
  stateDefaultDeclared(v as { readonly defaultValue: unknown; readonly defaultDeclared?: boolean });

const controlDefaults: readonly unknown[] = Object.values(controlValueDefaults);

/**
 * The member of `obj` that holds DATA rather than tree structure, when `obj` is
 * one of the four shapes whose payload is a JSON value by the schema (see the
 * module header). The tags are matched together with the member they name, so
 * a node — whose `kind` is an object, never a string — is never mistaken for one.
 */
const dataMemberOf = (obj: Record<string, unknown>): string | undefined => {
  switch (obj['kind']) {
    case 'Static':
      return 'value' in obj ? 'value' : undefined;
    case 'State':
    case 'Filter':
    case 'Selection':
      return 'defaultValue' in obj ? 'defaultValue' : undefined;
    case 'Embedded':
      return 'table' in obj ? 'table' : undefined;
    case 'SetState':
      return 'value' in obj ? 'value' : undefined;
    default:
      return undefined;
  }
};

/**
 * Phase 3255 (D93) — the wire's names for the two ends of a range control's value. The
 * decoder holds a declared pair as a tuple; state holds the object the control writes, so
 * a parameter reads an end of either by its `field`.
 */
const PAIR_ENDS: Readonly<Record<string, readonly [string, string]>> = {
  Range: ['min', 'max'],
  DateTimeRange: ['from', 'to'],
};

/** The value a declaration in the `value` slot of `owner` seeds. */
const seedOf = (owner: Record<string, unknown> | undefined, value: unknown): unknown => {
  const kind = owner?.['kind'];
  const ends =
    typeof kind === 'string' && Object.hasOwn(PAIR_ENDS, kind) ? PAIR_ENDS[kind] : undefined;
  return ends !== undefined && Array.isArray(value) && value.length === 2
    ? { [ends[0]]: value[0], [ends[1]]: value[1] }
    : value;
};

/** Phase 2074 — the seeds of a tree, computed once per tree identity. */
const seedCache = new WeakMap<object, Readonly<Record<string, unknown>>>();

const deepEqual = (a: unknown, b: unknown): boolean => {
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
};

/**
 * A form field with NO `value` slot on the wire is auto-bound at DECODE time to
 * `{kind:'State', key:<field id>, defaultValue:<the control's default>}` — a
 * binding the document never wrote. The F# tier keeps the slot as an absent
 * option and auto-binds at RENDER time instead, so it has no such binding to
 * see.
 *
 * A synthesised default is not a declaration: nothing in the tree said it, and
 * `WIRE_FORMAT.md` has no bytes for it — the encoder recognises exactly this
 * shape and omits the slot again. Seeding it would put a `''` under the field's
 * key in this tier and nothing in the F# tier, from ONE document. So it is
 * recognised by the encoder's own test (key matches the field id, value matches
 * the control default for its kind) and skipped.
 *
 * An author who explicitly writes the control default for a field's own key is
 * skipped too, and that is correct rather than collateral: the encoder omits
 * that slot, so the two spellings are the same document and must seed the same
 * thing.
 */
const isAutoBoundFieldValue = (binding: { key: string; defaultValue: unknown }, fieldId: string) =>
  binding.key === fieldId && controlDefaults.some((d) => deepEqual(d, binding.defaultValue));

/**
 * An EMPTY table declares nothing: it is the value an unseeded slot already
 * resolves to, so `"defaultValue":[]` adds nothing an absent declaration does
 * not already say.
 *
 * Load-bearing rather than tidy, for the same two reasons it is on the F# side.
 * A Transform's source slot cannot spell "I read this key and carry no data" as
 * a bare `{"$type":"State","key":k}` on the wire today — that wrapper is
 * refused as un-unwrappable — so `[]` is how the charter's own §3.1 pair is
 * written. If it seeded, a badge appearing before its grid would seed the slot
 * EMPTY and document order would silently decide what renders.
 */
const isEmptyDeclaration = (value: unknown): boolean => {
  if (Array.isArray(value)) return value.length === 0;
  if (isPlainObject(value)) {
    const columns = value['columns'];
    if (isPlainObject(columns)) return Object.keys(columns).length === 0;
  }
  return false;
};

/**
 * Collect the seed map for a tree: the value each `$state.<key>` slot carries
 * before anything else has said anything.
 *
 * Order-independent by construction (charter §5) — the whole tree is walked
 * before any binding resolves, so a badge declared before the grid that carries
 * its rows is not a special case.
 */
export const collectStateSeeds = <TMsg>(tree: Node<TMsg>): Readonly<Record<string, unknown>> => {
  const cached = seedCache.get(tree);
  if (cached !== undefined) return cached;
  // Phase 1931 — null-prototype, so a document may seed the key `__proto__`
  // (on a `{}` literal the assignment hit the prototype setter and vanished) and
  // no key reads as already seeded because `Object` happens to define it.
  const seeds = Object.create(null) as Record<string, unknown>;
  const seen = new Set<unknown>();

  const visit = (
    value: unknown,
    autoBindFieldId: string | undefined,
    childNodes: ReadonlySet<unknown>,
    owner?: Record<string, unknown>,
  ): void => {
    if (value === null || typeof value !== 'object') return;
    // A child node is walked as a node of its own, after this one.
    if (childNodes.has(value)) return;
    // A tree is a value, but a host may hand us one with shared sub-objects;
    // the guard keeps the walk linear and makes a cyclic host structure
    // terminate rather than hang.
    if (seen.has(value)) return;
    seen.add(value);

    if (Array.isArray(value)) {
      for (const item of value) visit(item, autoBindFieldId, childNodes);
      return;
    }

    const obj = value as Record<string, unknown>;

    if (isStateDeclaration(obj)) {
      const key = obj.key;
      const shouldSkip =
        isHostReserved(key) ||
        Object.hasOwn(seeds, key) ||
        isEmptyDeclaration(obj.defaultValue) ||
        (autoBindFieldId !== undefined && isAutoBoundFieldValue(obj, autoBindFieldId));

      if (!shouldSkip) seeds[key] = seedOf(owner, obj.defaultValue);
      // Keep descending: a `Local` re-sync source or an `I18n` arg can nest
      // another binding underneath this one.
    }

    const record = obj as Record<string, unknown>;
    const ownId: unknown = record['id'];

    // A FORM FIELD, and nothing else, is where the decoder's auto-bind lands.
    // It is told from a `Node` — which also carries `id` + `kind` — by
    // `required`, a required boolean on every field and absent from every node.
    // Without that discriminator a `Badge` whose id happened to match a state
    // key would suppress a real declaration.
    const fieldId =
      typeof ownId === 'string' && typeof record['required'] === 'boolean' ? ownId : undefined;

    const dataMember = dataMemberOf(obj);
    for (const [k, v] of Object.entries(obj)) {
      if (k === dataMember) {
        if (record['kind'] === 'Static') visitStaticLabels(v, autoBindFieldId, childNodes);
        continue;
      }
      // The id follows the field's own `kind` subtree, where the synthesised
      // binding sits (`kind.value`), and is otherwise inherited unchanged so it
      // reaches through the `FormFieldKind` wrapper to the value slot.
      const established = k === 'kind' && fieldId !== undefined ? fieldId : undefined;
      visit(v, established ?? autoBindFieldId, childNodes, k === 'value' ? obj : undefined);
    }
  };

  /**
   * Phase 2811 — the `label` of each element of a `Static` list: an option's or a
   * marker's label is a `TextSource`, so a `Bound` one carries a binding. A plain
   * string label (the `Literal` form) is not an object and is passed over.
   */
  const visitStaticLabels = (
    payload: unknown,
    autoBindFieldId: string | undefined,
    childNodes: ReadonlySet<unknown>,
  ): void => {
    if (!Array.isArray(payload)) return;
    for (const item of payload) {
      if (isPlainObject(item) && isPlainObject(item['label'])) {
        visit(item['label'], autoBindFieldId, childNodes);
      }
    }
  };

  const visitNode = (node: Node<TMsg>): void => {
    if (seen.has(node)) return;
    const kids = children(node, Reach.all);
    visit(node, undefined, new Set<unknown>(kids));
    for (const c of kids) visitNode(c);
  };

  visitNode(tree);
  // Frozen because it is shared: every caller holding this tree gets this object.
  const result = Object.freeze(seeds);
  seedCache.set(tree, result);
  return result;
};

/**
 * Lay a tree's seeds UNDER a host's own binding sources. The host's map wins on
 * every key it names — a seed is the value before anything else has said
 * anything, never an override, which is the only reading consistent with the
 * wire's standing posture that the host owns named data.
 *
 * Returns the caller's own object unchanged when the tree declares nothing, so
 * an unseeded tree costs one walk and no allocation.
 */
export const withStateSeeds = <
  TMsg,
  S extends { readonly state?: Readonly<Record<string, unknown>> },
>(
  tree: Node<TMsg>,
  sources: S,
): S => {
  const seeds = collectStateSeeds(tree);
  if (Object.keys(seeds).length === 0) return sources;
  const state = Object.assign(Object.create(null) as Record<string, unknown>, seeds, sources.state);
  return { ...sources, state };
};

// ============================================================================
//  Phase 2474 — a static table's DESIGNED selection.
//
//  A static `DataGrid` whose `rowKeyField` names one of its declared columns is
//  selectable: a row click publishes the row's record under the table's id. A
//  `Selection` on such a table projecting that field with a `defaultValue`
//  names the row selected before any click. The table's rows are in the tree,
//  so that declaration names a ROW, and both renderers lay its record under the
//  host's `selections` before the first render (the host's own entry wins; a
//  key naming no row seeds nothing; a bound grid is never seeded). Parity-locked
//  with F# `StateSeeds.apply` / `BindingWalk.selectionSeedsOf`.
// ============================================================================

/**
 * A static row as a record: each declared column's `field` to the text of the
 * row's cell at the column's position. Parity-locked with F# `GridModel.staticRow`.
 */
export const staticRowRecord = (
  columns: readonly { readonly field?: string }[],
  texts: readonly string[],
): Record<string, string> => {
  const row = Object.create(null) as Record<string, string>;
  texts.forEach((t, k) => {
    const f = columns[k]?.field;
    if (f !== undefined) row[f] = t;
  });
  return row;
};

/**
 * The position of a static table's row-key cell — the declared column whose
 * `field` is the grid's `rowKeyField`. Defined only when the table is selectable.
 * Parity-locked with F# `GridModel.staticKeyColumn`.
 */
export const staticKeyColumn = (
  columns: readonly { readonly field?: string }[],
  rowKeyField: string | undefined,
): number | undefined => {
  if (rowKeyField === undefined) return undefined;
  const at = columns.findIndex((c) => c.field === rowKeyField);
  return at < 0 ? undefined : at;
};

/** A designed key as text — the row-key projection's canonical text. */
const keyText = (v: unknown): string | undefined => {
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return String(v);
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  return undefined;
};

const isSelectionDeclaration = (
  v: unknown,
): v is { nodeId: string; field: string; defaultValue: unknown } =>
  isPlainObject(v) &&
  v['kind'] === 'Selection' &&
  typeof v['nodeId'] === 'string' &&
  typeof v['field'] === 'string' &&
  v['defaultValue'] !== undefined &&
  v['defaultValue'] !== null;

const selectionSeedKey = (nodeId: string, field: string): string => `${nodeId}\u0000${field}`;

const selectionSeedCache = new WeakMap<object, ReadonlyMap<string, unknown>>();

/**
 * Every designed-selection declaration in a tree: for each (node, field), the
 * `defaultValue` of the first projecting `Selection` in walk order.
 */
export const collectSelectionSeeds = <TMsg>(tree: Node<TMsg>): ReadonlyMap<string, unknown> => {
  const cached = selectionSeedCache.get(tree);
  if (cached !== undefined) return cached;
  const seeds = new Map<string, unknown>();
  const seen = new Set<unknown>();

  const visit = (value: unknown, childNodes: ReadonlySet<unknown>): void => {
    if (value === null || typeof value !== 'object') return;
    if (childNodes.has(value) || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) {
      for (const item of value) visit(item, childNodes);
      return;
    }
    const obj = value as Record<string, unknown>;
    if (isSelectionDeclaration(obj)) {
      const key = selectionSeedKey(obj.nodeId, obj.field);
      if (!seeds.has(key)) seeds.set(key, obj.defaultValue);
    }
    const dataMember = dataMemberOf(obj);
    for (const [k, v] of Object.entries(obj)) {
      if (k === dataMember) continue;
      visit(v, childNodes);
    }
  };

  const visitNode = (node: Node<TMsg>): void => {
    if (seen.has(node)) return;
    const kids = children(node, Reach.all);
    visit(node, new Set<unknown>(kids));
    for (const c of kids) visitNode(c);
  };

  visitNode(tree);
  selectionSeedCache.set(tree, seeds);
  return seeds;
};

/**
 * Lay a tree's designed static-table selections UNDER a host's own
 * `selections`. `resolveText` is the calling renderer's own cell resolver, so the
 * key is matched against the text the table shows. Returns the caller's object
 * unchanged when nothing is seeded.
 */
export const withSelectionSeeds = <
  TMsg,
  S extends { readonly selections?: Readonly<Record<string, unknown>> },
>(
  tree: Node<TMsg>,
  sources: S,
  resolveText: (sources: S, cell: unknown) => string,
): S => {
  const declared = collectSelectionSeeds(tree);
  if (declared.size === 0) return sources;
  const added = Object.create(null) as Record<string, unknown>;
  let any = false;

  const visitNode = (node: Node<TMsg>): void => {
    const kind = node.kind as unknown as Record<string, unknown>;
    const vis =
      kind['kind'] === 'Visualisation'
        ? (kind['visualisation'] as Record<string, unknown>)
        : undefined;
    if (vis !== undefined && vis['kind'] === 'Grid') {
      const spec = vis['spec'] as {
        readonly columns: readonly { readonly field?: string }[];
        readonly rowKeyField?: string;
        readonly staticRows?: { readonly rows: readonly (readonly unknown[])[] };
      };
      const id = node.id as unknown as string;
      const keyAt = staticKeyColumn(spec.columns, spec.rowKeyField);
      const own = sources.selections !== undefined && Object.hasOwn(sources.selections, id);
      if (
        spec.staticRows !== undefined &&
        keyAt !== undefined &&
        !own &&
        !Object.hasOwn(added, id)
      ) {
        const designed = keyText(declared.get(selectionSeedKey(id, spec.rowKeyField as string)));
        if (designed !== undefined) {
          for (const row of spec.staticRows.rows) {
            const texts = row.map((cell) => resolveText(sources, cell));
            if (texts[keyAt] === designed) {
              added[id] = staticRowRecord(spec.columns, texts);
              any = true;
              break;
            }
          }
        }
      }
    }
    for (const c of children(node, Reach.all)) visitNode(c);
  };

  visitNode(tree);
  if (!any) return sources;
  const selections = Object.assign(
    Object.create(null) as Record<string, unknown>,
    added,
    sources.selections,
  );
  return { ...sources, selections };
};
