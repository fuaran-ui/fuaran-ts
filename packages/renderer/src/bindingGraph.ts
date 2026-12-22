// ============================================================================
//  @fuaran-ui/renderer/bindingGraph — dependency map and dirty-set propagation
//  for UI trees (Phase 1765; WIRE_FORMAT.md §27.8.2).
//
//  Two layers, matching the specification split between `laws/propagationLaws`
//  (the generic dependency-map closure, topological evaluation order and
//  incremental re-evaluation) and `binding-propagation` (the UI-tree walk that
//  derives which nodes and Transform sites a channel write makes stale):
//
//    1. Generic propagation over `DependencyMap` (`id -> Set<readId>`):
//       `dirtyFromChangedIds` (reverse-reachability closure), `propagationSort`
//       (Tarjan SCC in ascending ordinal order, acyclic dependencies first and
//       cyclic components separated as data), and `propagationEval` /
//       `propagationEvalFrom` (undeclared-read and unknown-change guards).
//    2. UI-tree binding graph (`bindingGraphOfTree` + `dirtyBindings`):
//       walks a decoded or authored `Node<TMsg>` via `@fuaran-ui/ops`'s canonical
//       `children(..., ChildReach.all)` enumeration, attributing `State`,
//       `Filter`, `Selection`, `Query` (with transitive `dependsOn` filter
//       edges), `Transform` (live source + parameter reads) and opaque state
//       readers (`Binding.Computed`, `NodeKind.Custom`, unnamed live sources).
// ============================================================================

import { ChildReach, children, pipelineParams } from '@fuaran-ui/ops';
import type { Node, Transform } from '@fuaran-ui/schema';

/** Strict code-unit ordinal comparison (`WIRE_FORMAT.md` §27.8.2). */
const ordinalCompare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

// ─── Layer 1: Generic dependency-graph propagation ───────────────────────────

/** Dependency map: each node id mapped to the set of ids it declares reading. */
export type DependencyMap = ReadonlyMap<string, ReadonlySet<string>>;

/** Build a `DependencyMap` from a plain `{ [nodeId]: readIds }` record. */
export const dependencyMapOfRecord = (
  record: Readonly<Record<string, readonly string[]>>,
): DependencyMap => {
  const map = new Map<string, ReadonlySet<string>>();
  for (const key of Object.keys(record).sort(ordinalCompare)) {
    if (Object.hasOwn(record, key)) {
      map.set(key, new Set(record[key]));
    }
  }
  return map;
};

/**
 * Reverse-reachability dirty set: `changed` plus every node in `deps` that
 * directly or transitively reads an id in the closure, sorted ordinally.
 */
export const dirtyFromChangedIds = (
  deps: DependencyMap,
  changed: Iterable<string>,
): readonly string[] => {
  const reverse = new Map<string, string[]>();
  for (const [reader, reads] of deps) {
    for (const target of reads) {
      let list = reverse.get(target);
      if (list === undefined) {
        list = [];
        reverse.set(target, list);
      }
      list.push(reader);
    }
  }

  const visited = new Set<string>();
  const queue: string[] = [];
  for (const seed of changed) {
    if (!visited.has(seed)) {
      visited.add(seed);
      queue.push(seed);
    }
  }

  for (let head = 0; head < queue.length; head += 1) {
    const current = queue[head]!;
    const readers = reverse.get(current);
    if (readers === undefined) continue;
    for (const r of readers) {
      if (!visited.has(r)) {
        visited.add(r);
        queue.push(r);
      }
    }
  }

  return [...visited].sort(ordinalCompare);
};

/** Topological evaluation order and cyclic strongly-connected components. */
export interface PropagationOrder {
  /** Acyclic nodes in dependency-first evaluation order. */
  readonly order: readonly string[];
  /** Cyclic SCCs (size > 1 or self-reading), each sorted ordinally. */
  readonly cycles: readonly (readonly string[])[];
}

/**
 * Tarjan SCC topological sort over `deps` in ascending ordinal order, each
 * node's declared reads visited in ascending ordinal order, dependencies first.
 */
export const propagationSort = (deps: DependencyMap): PropagationOrder => {
  const keys = [...deps.keys()].sort(ordinalCompare);
  const indexById = new Map<string, number>();
  const lowlinkById = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const order: string[] = [];
  const cycles: string[][] = [];
  let nextIndex = 0;

  const strongConnect = (v: string): void => {
    const vIndex = nextIndex;
    nextIndex += 1;
    indexById.set(v, vIndex);
    lowlinkById.set(v, vIndex);
    stack.push(v);
    onStack.add(v);

    const reads = [...(deps.get(v) ?? [])].sort(ordinalCompare);
    for (const w of reads) {
      if (!deps.has(w)) continue;
      const wIndex = indexById.get(w);
      if (wIndex === undefined) {
        strongConnect(w);
        const vLow = lowlinkById.get(v)!;
        const wLow = lowlinkById.get(w)!;
        if (wLow < vLow) lowlinkById.set(v, wLow);
      } else if (onStack.has(w)) {
        const vLow = lowlinkById.get(v)!;
        if (wIndex < vLow) lowlinkById.set(v, wIndex);
      }
    }

    if (lowlinkById.get(v) === vIndex) {
      const component: string[] = [];
      while (stack.length > 0) {
        const w = stack.pop()!;
        onStack.delete(w);
        component.push(w);
        if (w === v) break;
      }
      const isSelfCycle = component.length === 1 && (deps.get(v)?.has(v) ?? false);
      if (component.length > 1 || isSelfCycle) {
        cycles.push(component.sort(ordinalCompare));
      } else {
        order.push(v);
      }
    }
  };

  for (const k of keys) {
    if (!indexById.has(k)) strongConnect(k);
  }

  return { order, cycles };
};

/** Typed propagation refusal (`laws/propagationLaws`). */
export type PropagationError =
  | { readonly kind: 'evalUnknownChange'; readonly ids: readonly string[] }
  | { readonly kind: 'evalUndeclaredRead'; readonly node: string; readonly read: string }
  | { readonly kind: 'evalNodeFailed'; readonly node: string; readonly message: string };

/** Successful propagation evaluation payload. */
export interface PropagationOutcome<V> {
  readonly values: ReadonlyMap<string, V>;
  readonly cycles: readonly (readonly string[])[];
  readonly recomputed: readonly string[];
}

export type PropagationResult<V> =
  | { readonly ok: true; readonly value: PropagationOutcome<V> }
  | { readonly ok: false; readonly error: PropagationError };

export type NodeEvaluator<V> = (
  resolve: (readId: string) => V | undefined,
  nodeId: string,
) => { readonly ok: true; readonly value: V } | { readonly ok: false; readonly error: string };

const evalOrderSubset = <V>(
  evaluate: NodeEvaluator<V>,
  deps: DependencyMap,
  seedValues: ReadonlyMap<string, V>,
  shouldEval: ((id: string) => boolean) | undefined,
): PropagationResult<V> => {
  const topo = propagationSort(deps);
  const values = new Map<string, V>(seedValues);
  const recomputed: string[] = [];

  for (const nodeId of topo.order) {
    if (shouldEval !== undefined && !shouldEval(nodeId)) continue;
    const declared = deps.get(nodeId) ?? new Set<string>();
    let undeclaredRead: string | undefined;
    const res = evaluate((readId: string) => {
      if (!declared.has(readId)) {
        if (undeclaredRead === undefined) undeclaredRead = readId;
        return undefined;
      }
      return values.get(readId);
    }, nodeId);

    if (undeclaredRead !== undefined) {
      return {
        ok: false,
        error: { kind: 'evalUndeclaredRead', node: nodeId, read: undeclaredRead },
      };
    }
    if (!res.ok) {
      return {
        ok: false,
        error: { kind: 'evalNodeFailed', node: nodeId, message: res.error },
      };
    }
    values.set(nodeId, res.value);
    recomputed.push(nodeId);
  }

  return {
    ok: true,
    value: {
      values,
      cycles: topo.cycles,
      recomputed: recomputed.sort(ordinalCompare),
    },
  };
};

/** Full topological evaluation over `deps`. */
export const propagationEval = <V>(
  evaluate: NodeEvaluator<V>,
  deps: DependencyMap,
): PropagationResult<V> => evalOrderSubset(evaluate, deps, new Map<string, V>(), undefined);

/** Incremental topological re-evaluation over `deps` from `priorValues` and `changed`. */
export const propagationEvalFrom = <V>(
  evaluate: NodeEvaluator<V>,
  priorValues: ReadonlyMap<string, V>,
  changed: Iterable<string>,
  deps: DependencyMap,
): PropagationResult<V> => {
  const changedSet = new Set<string>(changed);
  const unknown = [...changedSet].filter((id) => !deps.has(id)).sort(ordinalCompare);
  if (unknown.length > 0) {
    return { ok: false, error: { kind: 'evalUnknownChange', ids: unknown } };
  }
  const dirty = new Set<string>(dirtyFromChangedIds(deps, changedSet));
  return evalOrderSubset(evaluate, deps, priorValues, (id) => dirty.has(id));
};

// ─── Layer 2: UI-tree binding dependency graph (`WIRE_FORMAT.md` §27.8.2) ────

/** A channel a write lands on — the inputs of a UI tree's binding graph. */
export type BindingInput =
  | { readonly kind: 'State'; readonly key: string }
  | { readonly kind: 'Filter'; readonly name: string }
  | { readonly kind: 'Selection'; readonly nodeId: string }
  | { readonly kind: 'Query'; readonly name: string };

/** A site in the binding graph: a reader node, or one `Binding.Transform` site on it. */
export type BindingSite =
  | { readonly kind: 'Reader'; readonly nodeId: string }
  | { readonly kind: 'Transform'; readonly reader: string; readonly ordinal: number };

/** An unattributable read that forces a `Conservative` verdict. */
export type OpaqueRead =
  | { readonly kind: 'Computed'; readonly reader: string }
  | { readonly kind: 'Custom'; readonly nodeId: string }
  | { readonly kind: 'LiveSourceUnnamed'; readonly reader: string };

/** The stale-set answer for a channel write over a `BindingGraph`. */
export type DirtyVerdict =
  | {
      readonly verdict: 'Exact';
      readonly sites: readonly BindingSite[];
      readonly readers: readonly string[];
      readonly because: readonly [];
    }
  | {
      readonly verdict: 'Conservative';
      readonly sites: readonly BindingSite[];
      readonly readers: readonly string[];
      readonly because: readonly OpaqueRead[];
    };

/** The layered binding dependency graph of one `Node<TMsg>` tree. */
export interface BindingGraph {
  readonly dependencies: DependencyMap;
  readonly sites: ReadonlyMap<string, BindingSite>;
  readonly computedReaders: readonly string[];
  readonly customReaders: readonly string[];
  readonly unnamedLiveReaders: readonly string[];
  readonly nodes: ReadonlySet<string>;
}

const ANY_STATE_ID = 'opaque:state';
const ANY_WRITE_ID = 'opaque:any';
const siteNodeId = (index: number): string => `site:${index}`;

/** Graph node id of a `BindingInput`. */
export const bindingInputId = (input: BindingInput): string => {
  switch (input.kind) {
    case 'State':
      return `state:${input.key}`;
    case 'Filter':
      return `filter:${input.name}`;
    case 'Selection':
      return `selection:${input.nodeId}`;
    case 'Query':
      return `query:${input.name}`;
  }
};

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * Members whose payload is pure data (never a `Binding`) or a write destination
 * (`Action.Call.into` wears `{ kind: 'State', key }`), matching `@fuaran-ui/ops`
 * `seeds.ts` + `BindingWalk.fs`.
 */
const skippedDataMemberOf = (obj: Record<string, unknown>): string | undefined => {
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
    case 'Call':
      return typeof obj['endpoint'] === 'string' && 'into' in obj ? 'into' : undefined;
    default:
      return undefined;
  }
};

const addQueryDependsOn = (
  queryReads: Map<string, Set<string>>,
  name: string,
  dependsOn: unknown,
): void => {
  const qId = `query:${name}`;
  let set = queryReads.get(qId);
  if (set === undefined) {
    set = new Set<string>();
    queryReads.set(qId, set);
  }
  if (Array.isArray(dependsOn)) {
    for (const dep of dependsOn) {
      if (typeof dep === 'string') set.add(`filter:${dep}`);
    }
  }
};

/**
 * Extract the named channel input(s) a live `Transform` source reads directly
 * (`State`, `Filter`, `Selection`, `Query`, or `Format` wrapping one), matching
 * `BindingWalk.sourceChannelUses` (Phase 1761). Returns `undefined` when the
 * live source reads through an unnamed channel (`Local`, nested `Transform`,
 * `Computed`, `Now`, `Invoke`, `Static`, `Expr`, `I18n`).
 */
const liveSourceChannelReads = (
  binding: unknown,
  queryReads: Map<string, Set<string>>,
): readonly string[] | undefined => {
  if (!isPlainObject(binding)) return undefined;
  switch (binding['kind']) {
    case 'State':
      return typeof binding['key'] === 'string' ? [`state:${binding['key']}`] : undefined;
    case 'Filter':
      return typeof binding['name'] === 'string' ? [`filter:${binding['name']}`] : undefined;
    case 'Selection':
      return typeof binding['nodeId'] === 'string' ? [`selection:${binding['nodeId']}`] : undefined;
    case 'Query':
      if (typeof binding['name'] === 'string') {
        addQueryDependsOn(queryReads, binding['name'], binding['dependsOn']);
        return [`query:${binding['name']}`];
      }
      return undefined;
    case 'Format':
      return liveSourceChannelReads(binding['source'], queryReads);
    default:
      return undefined;
  }
};

interface TransformSiteFact {
  readonly reader: string;
  readonly ordinal: number;
  readonly isLive: boolean;
  readonly namedSourceReads: readonly string[] | undefined;
  readonly hasParams: boolean;
}

const graphCache = new WeakMap<object, BindingGraph>();

/**
 * Derive the layered `BindingGraph` of `tree`. Cached per immutable `tree`
 * object reference so repeated queries across renders allocate nothing.
 */
export const bindingGraphOfTree = <TMsg>(tree: Node<TMsg>): BindingGraph => {
  const cached = graphCache.get(tree);
  if (cached !== undefined) return cached;

  const nodes = new Set<string>();
  const readerOrder: string[] = [];
  const readerOrderSeen = new Set<string>();
  const readerReads = new Map<string, Set<string>>();
  const queryReads = new Map<string, Set<string>>();
  const computedReaders: string[] = [];
  const computedSeen = new Set<string>();
  const customReaders: string[] = [];
  const customSeen = new Set<string>();
  const unnamedLiveReaders: string[] = [];
  const unnamedLiveSeen = new Set<string>();
  const transformFacts: TransformSiteFact[] = [];
  const transformOrdinals = new Map<string, number>();

  const ensureReader = (readerId: string): Set<string> => {
    if (!readerOrderSeen.has(readerId)) {
      readerOrderSeen.add(readerId);
      readerOrder.push(readerId);
    }
    let set = readerReads.get(readerId);
    if (set === undefined) {
      set = new Set<string>();
      readerReads.set(readerId, set);
    }
    return set;
  };

  const visitPayload = (
    readerId: string,
    value: unknown,
    childNodes: ReadonlySet<unknown>,
    seenObjects: Set<unknown>,
  ): void => {
    if (value === null || typeof value !== 'object') return;
    if (childNodes.has(value) || seenObjects.has(value)) return;
    seenObjects.add(value);

    if (Array.isArray(value)) {
      for (const item of value) visitPayload(readerId, item, childNodes, seenObjects);
      return;
    }

    const obj = value as Record<string, unknown>;
    const kind = obj['kind'];

    if (kind === 'State' && typeof obj['key'] === 'string') {
      ensureReader(readerId).add(`state:${obj['key']}`);
    } else if (kind === 'Filter' && typeof obj['name'] === 'string') {
      ensureReader(readerId).add(`filter:${obj['name']}`);
    } else if (kind === 'Selection' && typeof obj['nodeId'] === 'string') {
      ensureReader(readerId).add(`selection:${obj['nodeId']}`);
    } else if (kind === 'Query' && typeof obj['name'] === 'string') {
      ensureReader(readerId).add(`query:${obj['name']}`);
      addQueryDependsOn(queryReads, obj['name'], obj['dependsOn']);
    } else if (kind === 'Computed' && typeof obj['compute'] === 'function') {
      ensureReader(readerId).add(ANY_STATE_ID);
      if (!computedSeen.has(readerId)) {
        computedSeen.add(readerId);
        computedReaders.push(readerId);
      }
    } else if (
      kind === 'Transform' &&
      Array.isArray(obj['pipeline']) &&
      isPlainObject(obj['source'])
    ) {
      const source = obj['source'];
      const pipeline = obj['pipeline'] as readonly Transform[];
      const ordinal = transformOrdinals.get(readerId) ?? 0;
      transformOrdinals.set(readerId, ordinal + 1);
      const isLive = source['kind'] === 'Live';
      let namedSourceReads: readonly string[] | undefined = [];
      if (isLive) {
        namedSourceReads = liveSourceChannelReads(source['binding'], queryReads);
        if (namedSourceReads === undefined && !unnamedLiveSeen.has(readerId)) {
          unnamedLiveSeen.add(readerId);
          unnamedLiveReaders.push(readerId);
          ensureReader(readerId);
        }
      }
      transformFacts.push({
        reader: readerId,
        ordinal,
        isLive,
        namedSourceReads,
        hasParams: pipelineParams(pipeline).length > 0,
      });
    }

    const skipMember = skippedDataMemberOf(obj);
    for (const [k, member] of Object.entries(obj)) {
      if (k === skipMember) {
        // Phase 2811 — an option or marker in a `Static` list can carry a `Bound` `TextSource` label.
        if (kind === 'Static' && Array.isArray(member)) {
          for (const item of member) {
            if (isPlainObject(item) && isPlainObject(item['label'])) {
              visitPayload(readerId, item['label'], childNodes, seenObjects);
            }
          }
        }
        continue;
      }
      visitPayload(readerId, member, childNodes, seenObjects);
    }
  };

  const visitedNodes = new Set<unknown>();
  const visitNode = (node: Node<TMsg>): void => {
    if (visitedNodes.has(node)) return;
    visitedNodes.add(node);
    nodes.add(node.id);
    if (node.kind.kind === 'Custom' && !customSeen.has(node.id)) {
      customSeen.add(node.id);
      customReaders.push(node.id);
      ensureReader(node.id);
    }
    const kids = children(node, ChildReach.all);
    visitPayload(node.id, node, new Set<unknown>(kids), new Set<unknown>());
    for (const child of kids) visitNode(child);
  };

  visitNode(tree);

  const opaqueStateSet = new Set<string>([...computedReaders, ...customReaders]);
  const unnamedLiveSet = new Set<string>(unnamedLiveReaders);

  const readsOfReader = (readerId: string): ReadonlySet<string> => {
    const out = new Set<string>(readerReads.get(readerId) ?? []);
    if (opaqueStateSet.has(readerId)) out.add(ANY_STATE_ID);
    if (unnamedLiveSet.has(readerId)) out.add(ANY_WRITE_ID);
    return out;
  };

  const dependencies = new Map<string, ReadonlySet<string>>();
  for (const [qId, qDeps] of queryReads) {
    dependencies.set(qId, qDeps);
  }

  const sites = new Map<string, BindingSite>();
  let siteIndex = 0;

  for (const readerId of readerOrder) {
    const reads = readsOfReader(readerId);
    if (reads.size === 0) continue;
    const id = siteNodeId(siteIndex);
    siteIndex += 1;
    sites.set(id, { kind: 'Reader', nodeId: readerId });
    dependencies.set(id, reads);
  }

  for (const tf of transformFacts) {
    const reads = new Set<string>();
    if (tf.isLive) {
      if (tf.namedSourceReads === undefined) {
        reads.add(ANY_WRITE_ID);
      } else {
        for (const r of tf.namedSourceReads) reads.add(r);
      }
    }
    if (tf.hasParams) {
      for (const r of readsOfReader(tf.reader)) reads.add(r);
    }
    const id = siteNodeId(siteIndex);
    siteIndex += 1;
    sites.set(id, { kind: 'Transform', reader: tf.reader, ordinal: tf.ordinal });
    dependencies.set(id, reads);
  }

  const graph: BindingGraph = {
    dependencies,
    sites,
    computedReaders,
    customReaders,
    unnamedLiveReaders,
    nodes,
  };
  graphCache.set(tree, graph);
  return graph;
};

/**
 * Compute the stale sites and reader node ids for `changed` over `graph`
 * (`WIRE_FORMAT.md` §27.8.2). An empty write dirties nothing (`Exact`).
 */
export const dirtyBindings = (
  graph: BindingGraph,
  changed: Iterable<BindingInput>,
): DirtyVerdict => {
  const changedList = [...changed];
  const anyState = changedList.some((c) => c.kind === 'State');
  const anyWrite = changedList.length > 0;

  const seeds: string[] = changedList.map(bindingInputId);
  if (anyState) seeds.push(ANY_STATE_ID);
  if (anyWrite) seeds.push(ANY_WRITE_ID);

  const closed = dirtyFromChangedIds(graph.dependencies, seeds);
  const dirtySites: BindingSite[] = [];
  const readerSet = new Set<string>();

  for (const id of closed) {
    const site = graph.sites.get(id);
    if (site === undefined) continue;
    dirtySites.push(site);
    readerSet.add(site.kind === 'Reader' ? site.nodeId : site.reader);
  }

  const readers = [...readerSet].sort(ordinalCompare);
  const because: OpaqueRead[] = [];
  if (anyState) {
    for (const reader of graph.computedReaders) because.push({ kind: 'Computed', reader });
    for (const nodeId of graph.customReaders) because.push({ kind: 'Custom', nodeId });
  }
  if (anyWrite) {
    for (const reader of graph.unnamedLiveReaders) {
      because.push({ kind: 'LiveSourceUnnamed', reader });
    }
  }

  if (because.length === 0) {
    return { verdict: 'Exact', sites: dirtySites, readers, because: [] };
  }
  return { verdict: 'Conservative', sites: dirtySites, readers, because };
};
