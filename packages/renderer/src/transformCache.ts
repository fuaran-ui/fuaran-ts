// ============================================================================
//  @fuaran-ui/renderer/transformCache — bounded per-site Transform reuse
//  (Phase 1765; mirrors Phase 1761 effective-site key semantics).
//
//  A parameterised `Binding.Transform` over static (`Data`) or `Live` data
//  often binds several filter or state parameters of which its pipeline reads
//  only a subset. Closing the effective pipeline (bound list params already
//  substituted, unbound `filter` steps already pruned) over its bound scalar
//  params produces the exact pipeline the evaluator runs:
//
//    evalPipelineInEnv(env, pipeline, input)
//      ≡ evalPipeline(substituteScalarParams(env, pipeline), input)
//
//  Because only parameters referenced by `pipeline` appear in the closed
//  pipeline, an edit to an unreferenced parameter leaves the closed pipeline —
//  and its site key — unchanged, answering `ReusedPrior` with zero rows
//  evaluated. Entries are stored in a bounded LRU map that evicts the
//  least-recently-used site freely: eviction costs a recomputation and never
//  correctness.
// ============================================================================

import { columnLength, isPresentAt, liveValueToTable, pipelineParams } from '@fuaran-ui/ops';
import type {
  Binding,
  Cell,
  ColExpr,
  ColumnData,
  DataColumn,
  DataSource,
  SchemaEntry,
  Table,
  Transform,
} from '@fuaran-ui/schema';

/** Default maximum number of cached `(site, effectivePipeline)` entries per store. */
export const DEFAULT_TRANSFORM_CACHE_CAPACITY = 128;

/** Footprint record emitted for each cache-eligible `Binding.Transform` resolution. */
export interface TransformEvaluationRecord {
  readonly siteKey: string;
  readonly outcome: 'Primed' | 'ReusedPrior';
  readonly inputRows: number;
  readonly outputRows: number;
}

/** Cumulative statistics of a `TransformCache` instance. */
export interface TransformCacheStats {
  readonly hits: number;
  readonly misses: number;
  readonly evictions: number;
  readonly rowsEvaluated: number;
  readonly size: number;
  readonly capacity: number;
}

/** Configuration for {@link createTransformCache}. */
export interface TransformCacheOptions {
  /** Maximum entries retained before least-recently-used eviction (default 128; 0 disables retention). */
  readonly maxEntries?: number;
  /** Optional observer notified on every cache-eligible evaluation (`Primed` or `ReusedPrior`). */
  readonly onEvaluate?: (record: TransformEvaluationRecord) => void;
}

/** Bounded LRU store for per-site `Binding.Transform` reuse. */
export interface TransformCache {
  readonly capacity: number;
  readonly size: number;
  stats(): TransformCacheStats;
  clear(): void;
}

// ─── Effective pipeline closure over bound scalar parameters ─────────────────

const substituteScalarExpr = (env: Readonly<Record<string, Cell>>, e: ColExpr): ColExpr => {
  switch (e.kind) {
    case 'col':
    case 'lit':
    case 'inParam':
      return e;
    case 'param':
      return Object.hasOwn(env, e.name) ? { kind: 'lit', cell: env[e.name]! } : e;
    case 'binary':
      return {
        kind: 'binary',
        op: e.op,
        left: substituteScalarExpr(env, e.left),
        right: substituteScalarExpr(env, e.right),
      };
    case 'not':
      return { kind: 'not', expr: substituteScalarExpr(env, e.expr) };
    case 'coalesce':
      return {
        kind: 'coalesce',
        exprs: e.exprs.map((x) => substituteScalarExpr(env, x)),
      };
    case 'case':
      return {
        kind: 'case',
        cases: e.cases.map((br) => ({
          when: substituteScalarExpr(env, br.when),
          then: substituteScalarExpr(env, br.then),
        })),
        else: substituteScalarExpr(env, e.else),
      };
    case 'cast':
      return {
        kind: 'cast',
        type: e.type,
        expr: substituteScalarExpr(env, e.expr),
      };
    case 'apply':
      return {
        kind: 'apply',
        fn: e.fn,
        args: e.args.map((x) => substituteScalarExpr(env, x)),
      };
    case 'in':
      return {
        kind: 'in',
        expr: substituteScalarExpr(env, e.expr),
        items: e.items.map((x) => substituteScalarExpr(env, x)),
      };
    case 'isNull':
      return { kind: 'isNull', expr: substituteScalarExpr(env, e.expr) };
    case 'quotient':
      return {
        kind: 'quotient',
        dividend: substituteScalarExpr(env, e.dividend),
        divisor: substituteScalarExpr(env, e.divisor),
        rounding: e.rounding,
      };
    case 'rounded':
      return {
        kind: 'rounded',
        expr: substituteScalarExpr(env, e.expr),
        rounding: e.rounding,
      };
    case 'convert':
      return {
        kind: 'convert',
        expr: substituteScalarExpr(env, e.expr),
        unit: e.unit,
      };
  }
};

/**
 * Substitute every bound scalar `ColExpr.param` in `pipeline` with its literal
 * `Cell`, returning the closed pipeline and whether zero unbound parameters
 * remain (`closed`). An unreferenced `env` key never enters the result.
 */
export const closePipelineOverEnv = (
  env: Readonly<Record<string, Cell>>,
  pipeline: readonly Transform[],
): { readonly pipeline: readonly Transform[]; readonly closed: boolean } => {
  const closedPipeline = pipeline.map((step): Transform => {
    switch (step.kind) {
      case 'filter':
        return { kind: 'filter', pred: substituteScalarExpr(env, step.pred) };
      case 'derive':
        return { kind: 'derive', name: step.name, expr: substituteScalarExpr(env, step.expr) };
      default:
        return step;
    }
  });
  return {
    pipeline: closedPipeline,
    closed: pipelineParams(closedPipeline).length === 0,
  };
};

// ─── Canonical key encoding and structural table comparison ──────────────────

/** Stable channel discriminator of a `Live` source binding (mirrors `BindingWalk.siteChannelOf`). */
export const siteChannelOf = <T>(binding: Binding<T>): string => {
  switch (binding.kind) {
    case 'State':
      return `state:${binding.key}`;
    case 'Query':
      return `query:${binding.name}`;
    case 'Filter':
      return `filter:${binding.name}`;
    case 'Selection':
      return `selection:${binding.nodeId}/${binding.field ?? ''}`;
    case 'I18n':
      return `i18n:${binding.key}`;
    case 'Invoke':
      return `invoke:${binding.capabilityId}`;
    case 'Format':
      return `format(${siteChannelOf(binding.source)})`;
    case 'Local':
      return `local:${binding.local.commitTo ?? ''}(${siteChannelOf(binding.local.initialFrom)})`;
    case 'Transform':
      return `transform/${binding.pipeline.length}`;
    case 'Expr':
      return 'expr';
    case 'Now':
      return 'now';
    case 'Computed':
      return 'computed';
    case 'Static':
      return 'static';
  }
};

const encodeCell = (c: Cell): string => {
  switch (c.kind) {
    case 'Null':
      return 'N';
    case 'Bool':
      return c.value ? 'B1' : 'B0';
    case 'Int':
      return `I${c.value}`;
    case 'Float':
      return `F${Object.is(c.value, -0) ? '-0' : String(c.value)}`;
    case 'Str':
      return `S${JSON.stringify(c.value)}`;
    case 'Date':
      return `D${JSON.stringify(c.value)}`;
    case 'Timestamp':
      return `T${JSON.stringify(c.value)}`;
    case 'Decimal':
      return `M${JSON.stringify(c.value)}`;
  }
};

const encodeExpr = (e: ColExpr): string => {
  switch (e.kind) {
    case 'col':
      return `c(${JSON.stringify(e.name)})`;
    case 'lit':
      return `l(${encodeCell(e.cell)})`;
    case 'param':
      return `p(${JSON.stringify(e.name)})`;
    case 'inParam':
      return `ip(${encodeExpr(e.expr)},${JSON.stringify(e.param)})`;
    case 'binary':
      return `b(${e.op},${encodeExpr(e.left)},${encodeExpr(e.right)})`;
    case 'not':
      return `!(${encodeExpr(e.expr)})`;
    case 'coalesce':
      return `co(${e.exprs.map(encodeExpr).join(',')})`;
    case 'case':
      return `ca([${e.cases.map((br) => `${encodeExpr(br.when)}:${encodeExpr(br.then)}`).join(',')}],${encodeExpr(e.else)})`;
    case 'cast':
      return `as(${e.type},${encodeExpr(e.expr)})`;
    case 'apply':
      return `ap(${e.fn},${e.args.map(encodeExpr).join(',')})`;
    case 'in':
      return `in(${encodeExpr(e.expr)},[${e.items.map(encodeExpr).join(',')}])`;
    case 'isNull':
      return `nu(${encodeExpr(e.expr)})`;
    case 'quotient':
      return `qu(${encodeExpr(e.dividend)},${encodeExpr(e.divisor)},${e.rounding.mode}:${e.rounding.scale})`;
    case 'rounded':
      return `ro(${encodeExpr(e.expr)},${e.rounding.mode}:${e.rounding.scale})`;
    case 'convert':
      return `cv(${encodeExpr(e.expr)},${JSON.stringify(e.unit)})`;
  }
};

const tableRowCount = (t: Table): number =>
  t.columns.length > 0 ? columnLength(t.columns[0]!) : 0;

const mapsEqual = (
  a: ReadonlyMap<string, string> | undefined,
  b: ReadonlyMap<string, string> | undefined,
): boolean => {
  const aSize = a?.size ?? 0;
  const bSize = b?.size ?? 0;
  if (aSize !== bSize) return false;
  if (aSize === 0 || a === undefined || b === undefined) return true;
  for (const [k, v] of a) {
    if (!b.has(k) || b.get(k) !== v) return false;
  }
  return true;
};

const schemaEntriesEqual = (a: SchemaEntry, b: SchemaEntry): boolean =>
  a.name === b.name &&
  a.type === b.type &&
  a.unit === b.unit &&
  a.label === b.label &&
  a.description === b.description &&
  mapsEqual(a.ext, b.ext);

const columnDataEqual = (a: ColumnData, b: ColumnData, n: number): boolean => {
  if (a === b) return true;
  if (a.kind !== b.kind) return false;
  for (let i = 0; i < n; i += 1) {
    const pa = isPresentAt(a, i);
    const pb = isPresentAt(b, i);
    if (pa !== pb) return false;
    if (!pa) continue;
    switch (a.kind) {
      case 'Ints':
      case 'Bools':
      case 'Strs':
      case 'Dates':
      case 'Decimals': {
        const bv = (b as typeof a).values;
        if (a.values[i] !== bv[i]) return false;
        break;
      }
      case 'Floats': {
        const bv = (b as typeof a).values;
        if (!Object.is(a.values[i], bv[i])) return false;
        break;
      }
      case 'Timestamps': {
        const bt = b as typeof a;
        if (!Object.is(a.seconds[i], bt.seconds[i])) return false;
        if ((a.fraction?.[i] ?? 0) !== (bt.fraction?.[i] ?? 0)) return false;
        break;
      }
    }
  }
  return true;
};

const columnsEqual = (a: DataColumn, b: DataColumn): boolean => {
  if (a === b) return true;
  if (a.name !== b.name || a.type !== b.type) return false;
  const n = columnLength(a);
  if (n !== columnLength(b)) return false;
  return columnDataEqual(a.data, b.data, n);
};

/** Exact structural equality of two columnar `Table` values (`O(1)` on reference identity). */
export const tablesEqual = (a: Table, b: Table): boolean => {
  if (a === b) return true;
  if (a.schema.length !== b.schema.length || a.columns.length !== b.columns.length) return false;
  if (tableRowCount(a) !== tableRowCount(b)) return false;
  for (let i = 0; i < a.schema.length; i += 1) {
    if (!schemaEntriesEqual(a.schema[i]!, b.schema[i]!)) return false;
  }
  for (let i = 0; i < a.columns.length; i += 1) {
    if (!columnsEqual(a.columns[i]!, b.columns[i]!)) return false;
  }
  return true;
};

// ─── Internal store implementation ───────────────────────────────────────────

export type TransformCacheSource =
  | { readonly kind: 'Embedded'; readonly table: Table }
  | { readonly kind: 'Ref'; readonly name: string; readonly table: Table }
  | { readonly kind: 'Live'; readonly channel: string; readonly table: Table };

interface CacheEntry {
  readonly inputTable: Table;
  readonly secondaryTables: readonly Table[];
  readonly resultTable: Table;
}

type EvalOutcome =
  | { readonly ok: true; readonly value: Table }
  | { readonly ok: false; readonly error: string };

interface InternalCache {
  evaluate(
    source: TransformCacheSource,
    env: Readonly<Record<string, Cell>>,
    effectivePipeline: readonly Transform[],
    refs: Readonly<Record<string, Table>>,
    runUncached: () => EvalOutcome,
  ): EvalOutcome;
  toLiveTable(raw: unknown): ReturnType<typeof liveValueToTable>;
  toRows(table: Table, build: (t: Table) => Record<string, unknown>[]): Record<string, unknown>[];
}

const internalCaches = new WeakMap<TransformCache, InternalCache>();

/** Create a bounded LRU `TransformCache` instance. */
export const createTransformCache = (options?: TransformCacheOptions): TransformCache => {
  const capacity = Math.max(0, Math.floor(options?.maxEntries ?? DEFAULT_TRANSFORM_CACHE_CAPACITY));
  const onEvaluate = options?.onEvaluate;

  const entries = new Map<string, CacheEntry>();
  const tableContentKeys = new WeakMap<Table, string>();
  const liveTables = new WeakMap<object, ReturnType<typeof liveValueToTable>>();
  const rowCache = new WeakMap<Table, readonly Record<string, unknown>[]>();

  let hits = 0;
  let misses = 0;
  let evictions = 0;
  let rowsEvaluated = 0;

  const getTableContentKey = (t: Table): string => {
    const cached = tableContentKeys.get(t);
    if (cached !== undefined) return cached;
    let h1 = 0x811c9dc5;
    let h2 = 0x9e3779b9;
    const mixInt = (v: number): void => {
      h1 = Math.imul(h1 ^ (v & 0xffff), 0x01000193);
      h1 = Math.imul(h1 ^ ((v >>> 16) & 0xffff), 0x01000193);
      h2 = Math.imul(h2 ^ v, 0x85ebca6b);
    };
    const mixStr = (s: string): void => {
      mixInt(s.length);
      for (let i = 0; i < s.length; i += 1) {
        const code = s.charCodeAt(i);
        h1 = Math.imul(h1 ^ code, 0x01000193);
        h2 = Math.imul(h2 ^ (code + i), 0x85ebca6b);
      }
    };
    const n = tableRowCount(t);
    mixInt(t.schema.length);
    mixInt(n);
    for (const se of t.schema) {
      mixStr(se.name);
      mixStr(se.type);
      if (se.unit !== undefined) mixStr(se.unit);
      if (se.label !== undefined) mixStr(se.label);
      if (se.description !== undefined) mixStr(se.description);
    }
    for (const col of t.columns) {
      const d = col.data;
      for (let i = 0; i < n; i += 1) {
        if (!isPresentAt(d, i)) {
          mixInt(0x7f7f7f7f);
          continue;
        }
        switch (d.kind) {
          case 'Ints':
          case 'Bools':
          case 'Dates':
            mixInt(d.values[i]!);
            break;
          case 'Floats':
            mixStr(Object.is(d.values[i], -0) ? '-0' : String(d.values[i]));
            break;
          case 'Strs':
          case 'Decimals':
            mixStr(d.values[i]!);
            break;
          case 'Timestamps':
            mixStr(`${d.seconds[i]}:${d.fraction?.[i] ?? 0}`);
            break;
        }
      }
    }
    const key = `${n}:${(h1 >>> 0).toString(16)}_${(h2 >>> 0).toString(16)}`;
    tableContentKeys.set(t, key);
    return key;
  };

  const encodeSecondarySource = (
    ds: DataSource,
    refs: Readonly<Record<string, Table>>,
    secondaryTables: Table[],
  ): string | undefined => {
    if (ds.kind === 'Embedded') {
      secondaryTables.push(ds.table);
      return `emb#${getTableContentKey(ds.table)}`;
    }
    if (!Object.hasOwn(refs, ds.name)) return undefined;
    secondaryTables.push(refs[ds.name]!);
    return `ref:${JSON.stringify(ds.name)}`;
  };

  const encodeStep = (
    step: Transform,
    refs: Readonly<Record<string, Table>>,
    secondaryTables: Table[],
  ): string | undefined => {
    switch (step.kind) {
      case 'filter':
        return `filter(${encodeExpr(step.pred)})`;
      case 'derive':
        return `derive(${JSON.stringify(step.name)},${encodeExpr(step.expr)})`;
      case 'project':
        return `project(${step.cols.map((c) => `${JSON.stringify(c.a)}>${JSON.stringify(c.b)}`).join(',')})`;
      case 'groupBy':
        return `groupBy([${step.keys.map((k) => JSON.stringify(k)).join(',')}],[${step.aggs.map((a) => `${JSON.stringify(a.name)}:${a.fn}(${JSON.stringify(a.of)})`).join(',')}])`;
      case 'sort':
        return `sort(${step.by.map((b) => `${JSON.stringify(b.col)}:${b.dir}`).join(',')})`;
      case 'distinct':
        return 'distinct';
      case 'limit':
        return `limit(${step.n},${step.offset})`;
      case 'window':
        return `window([${step.spec.partitionBy.map((k) => JSON.stringify(k)).join(',')}],[${step.spec.orderBy.map((b) => `${JSON.stringify(b.col)}:${b.dir}`).join(',')}],${step.spec.fn},${JSON.stringify(step.spec.of)},${JSON.stringify(step.spec.as)})`;
      case 'pivot':
        return `pivot([${step.spec.index.map((k) => JSON.stringify(k)).join(',')}],${JSON.stringify(step.spec.on)},${JSON.stringify(step.spec.values)},${step.spec.agg})`;
      case 'unpivot':
        return `unpivot([${step.idVars.map((k) => JSON.stringify(k)).join(',')}],[${step.valueVars.map((k) => JSON.stringify(k)).join(',')}])`;
      case 'join': {
        const src = encodeSecondarySource(step.source, refs, secondaryTables);
        if (src === undefined) return undefined;
        return `join(${step.how},${src},[${step.on.map((p) => `${JSON.stringify(p.a)}=${JSON.stringify(p.b)}`).join(',')}])`;
      }
      case 'union':
      case 'intersect':
      case 'except': {
        const src = encodeSecondarySource(step.source, refs, secondaryTables);
        if (src === undefined) return undefined;
        return `${step.kind}(${src})`;
      }
    }
  };

  const buildSiteKey = (
    source: TransformCacheSource,
    closedPipeline: readonly Transform[],
    refs: Readonly<Record<string, Table>>,
  ): { readonly siteKey: string; readonly secondaryTables: readonly Table[] } | undefined => {
    const secondaryTables: Table[] = [];
    const encodedSteps: string[] = [];
    for (const step of closedPipeline) {
      const enc = encodeStep(step, refs, secondaryTables);
      if (enc === undefined) return undefined;
      encodedSteps.push(enc);
    }
    const pipelinePart = `${encodedSteps.length}#${encodedSteps.join(';')}`;
    switch (source.kind) {
      case 'Embedded':
        return {
          siteKey: `data:emb#${getTableContentKey(source.table)}\n--\n${pipelinePart}`,
          secondaryTables,
        };
      case 'Ref':
        return {
          siteKey: `data:ref:${JSON.stringify(source.name)}\n--\n${pipelinePart}`,
          secondaryTables,
        };
      case 'Live':
        return {
          siteKey: `live:${source.channel}\n--\n${pipelinePart}`,
          secondaryTables,
        };
    }
  };

  const internal: InternalCache = {
    evaluate(source, env, effectivePipeline, refs, runUncached) {
      const { pipeline: closedPipeline, closed } = closePipelineOverEnv(env, effectivePipeline);
      if (!closed) return runUncached();

      const built = buildSiteKey(source, closedPipeline, refs);
      if (built === undefined) return runUncached();

      const { siteKey, secondaryTables } = built;
      const inputTable = source.table;
      const inputRows = closedPipeline.length === 0 ? 0 : tableRowCount(inputTable);

      if (capacity > 0) {
        const existing = entries.get(siteKey);
        if (
          existing !== undefined &&
          tablesEqual(existing.inputTable, inputTable) &&
          existing.secondaryTables.length === secondaryTables.length &&
          existing.secondaryTables.every((t, i) => tablesEqual(t, secondaryTables[i]!))
        ) {
          entries.delete(siteKey);
          entries.set(siteKey, existing);
          hits += 1;
          const outputRows = tableRowCount(existing.resultTable);
          onEvaluate?.({ siteKey, outcome: 'ReusedPrior', inputRows, outputRows });
          return { ok: true, value: existing.resultTable };
        }
      }

      const out = runUncached();
      if (!out.ok) return out;

      misses += 1;
      rowsEvaluated += inputRows;
      const outputRows = tableRowCount(out.value);

      if (capacity > 0) {
        if (entries.has(siteKey)) {
          entries.delete(siteKey);
        } else if (entries.size >= capacity) {
          const oldest = entries.keys().next().value;
          if (oldest !== undefined) {
            entries.delete(oldest);
            evictions += 1;
          }
        }
        entries.set(siteKey, {
          inputTable,
          secondaryTables,
          resultTable: out.value,
        });
      }

      onEvaluate?.({ siteKey, outcome: 'Primed', inputRows, outputRows });
      return out;
    },

    toLiveTable(raw) {
      if (raw !== null && typeof raw === 'object') {
        const cached = liveTables.get(raw);
        if (cached !== undefined) return cached;
        const converted = liveValueToTable(raw as Parameters<typeof liveValueToTable>[0]);
        liveTables.set(raw, converted);
        return converted;
      }
      return liveValueToTable(raw as Parameters<typeof liveValueToTable>[0]);
    },

    toRows(table, build) {
      const cached = rowCache.get(table);
      if (cached !== undefined) return cached.slice();
      const built = build(table);
      rowCache.set(table, built);
      return built.slice();
    },
  };

  const handle: TransformCache = {
    get capacity() {
      return capacity;
    },
    get size() {
      return entries.size;
    },
    stats(): TransformCacheStats {
      return {
        hits,
        misses,
        evictions,
        rowsEvaluated,
        size: entries.size,
        capacity,
      };
    },
    clear(): void {
      entries.clear();
      hits = 0;
      misses = 0;
      evictions = 0;
      rowsEvaluated = 0;
    },
  };

  internalCaches.set(handle, internal);
  return handle;
};

/** Package-internal hook used by `bindings.ts` when `sources.transformCache` is present. */
export const getInternalTransformCache = (cache: TransformCache): InternalCache | undefined =>
  internalCaches.get(cache);
