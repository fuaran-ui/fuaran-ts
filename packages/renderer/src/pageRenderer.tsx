// ============================================================================
//  @fuaran-ui/renderer — stored page rendering (Phase 2553, WIRE_FORMAT §32).
//
//  Renders a decoded `PageDocument` through `<FuaranRenderer>` with host-
//  supplied resolvers filling query-bound sources (and language-tier projections
//  computed over their resolved rows). A refused or absent resolution renders
//  as a named refusal/unavailable block — never blank, never zero, never an
//  em-dash. When a `SignedPage` is provided, the page verifies by recomputation
//  before rendering and refuses with a named page-level block on any failure
//  (including an absent public key: `NoKey`).
// ============================================================================

import { type ReactElement, useEffect, useMemo, useRef, useState } from 'react';

import {
  defaults,
  nodeId as makeNodeId,
  type Binding,
  type Node,
  type TextSource,
} from '@fuaran-ui/schema';
import {
  defaultRowsReader,
  ecdsaP256ClaimVerifier,
  isSourceRefusal,
  mapChildren,
  PAGE_REQUEST_KIND,
  pageDocumentParameterDependents,
  pageVerifyRefusalName,
  projectPageDocument,
  ChildReach,
  sourceRefusal,
  verifySignedPage,
  type ClaimVerifier,
  type KeyDirectoryEntry,
  type PageDocument,
  type PageRequest,
  type PageVerifyRefusal,
  type RowsReader,
  type SignedPage,
  type SourceRefusal,
  type VerifiedPage,
} from '@fuaran-ui/ops';

import type { BindingSources } from './bindings.js';
import { FuaranRenderer, type FuaranRendererProps } from './Renderer.js';

// ─── Resolver seam ───────────────────────────────────────────────────────────

/** Live parameter context handed to a page request resolver. */
export interface PageResolveContext {
  readonly state: Readonly<Record<string, unknown>>;
  readonly filters: Readonly<Record<string, unknown>>;
}

/** What a host resolver returns for one non-projection request. */
export type PageResolverResult =
  | {
      readonly ok: true;
      readonly value: unknown;
      /** Optional column order declared by the source (used by derived-series projections). */
      readonly columns?: readonly string[];
    }
  | { readonly ok: false; readonly reason: string };

/** Synchronous page request resolver. */
export type SyncPageRequestResolver = (
  key: string,
  request: PageRequest,
  context: PageResolveContext,
) => PageResolverResult;

/** Sync or async page request resolver. */
export type PageRequestResolver = (
  key: string,
  request: PageRequest,
  context: PageResolveContext,
) => PageResolverResult | Promise<PageResolverResult>;

/** Host-supplied resolvers keyed by `request.kind`. */
export type PageRequestResolvers = Readonly<Record<string, PageRequestResolver>>;

/** Host-supplied resolvers: either keyed by `request.kind`, or one dispatch function. */
export type PageResolvers = PageRequestResolvers | PageRequestResolver;

export type SyncPageResolvers =
  | Readonly<Record<string, SyncPageRequestResolver>>
  | SyncPageRequestResolver;

/** Per-source resolution state for a stored page. */
export type PageSourceStatus =
  | { readonly status: 'resolved'; readonly value: unknown; readonly columns?: readonly string[] }
  | { readonly status: 'refused'; readonly refusal: SourceRefusal }
  | { readonly status: 'absent'; readonly source: string; readonly reason: string };

/** Resolved sources and per-key status map for a stored page. */
export interface ResolvedPageSources {
  readonly queryResults: Readonly<Record<string, unknown>>;
  readonly statuses: Readonly<Record<string, PageSourceStatus>>;
}

const compareOrdinal = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const isPromiseLike = <T,>(v: T | Promise<T>): v is Promise<T> =>
  v !== null && typeof v === 'object' && typeof (v as Promise<T>).then === 'function';

const errorMessage = (ex: unknown): string => (ex instanceof Error ? ex.message : String(ex));

const lookupResolver = (
  resolvers: PageResolvers | undefined,
  kind: string,
): PageRequestResolver | undefined => {
  if (resolvers === undefined) return undefined;
  if (typeof resolvers === 'function') return resolvers;
  return Object.hasOwn(resolvers, kind) ? resolvers[kind] : undefined;
};

const emptyContext: PageResolveContext = { state: {}, filters: {} };

const contextOfSources = (sources?: BindingSources): PageResolveContext => ({
  state: sources?.state ?? {},
  filters: sources?.filters ?? {},
});

const applyProjections = <TMsg,>(
  doc: PageDocument<TMsg>,
  queryResults: Record<string, unknown>,
  statuses: Record<string, PageSourceStatus>,
  columnsByKey: ReadonlyMap<string, readonly string[]>,
): void => {
  const projectionInputs: Record<string, unknown> = {};
  for (const key of Object.keys(doc.requests).sort(compareOrdinal)) {
    const req = doc.requests[key]!;
    if (req.kind === PAGE_REQUEST_KIND.Projection) continue;
    const st = statuses[key];
    if (st === undefined || st.status === 'absent') {
      projectionInputs[key] = sourceRefusal(key, st?.reason ?? `source '${key}' is unavailable`);
    } else if (st.status === 'refused') {
      projectionInputs[key] = st.refusal;
    } else {
      const cols = columnsByKey.get(key);
      projectionInputs[key] =
        cols !== undefined && Array.isArray(st.value)
          ? { rows: st.value, columns: cols }
          : st.value;
    }
  }

  const rowsReader: RowsReader = (raw) => defaultRowsReader(raw);
  const outcomes = projectPageDocument(doc, projectionInputs, rowsReader);
  for (const outcome of outcomes) {
    if (outcome.ok) {
      queryResults[outcome.key] = outcome.value;
      statuses[outcome.key] = { status: 'resolved', value: outcome.value };
    } else {
      queryResults[outcome.refusal.source] = outcome.refusal;
      statuses[outcome.refusal.source] = { status: 'refused', refusal: outcome.refusal };
    }
  }
};

const recordResolverOutcome = (
  key: string,
  result: PageResolverResult,
  queryResults: Record<string, unknown>,
  statuses: Record<string, PageSourceStatus>,
  columnsByKey: Map<string, readonly string[]>,
): void => {
  if (!result.ok) {
    const ref = sourceRefusal(key, result.reason);
    queryResults[key] = ref;
    statuses[key] = { status: 'refused', refusal: ref };
    return;
  }
  if (result.value === undefined) {
    statuses[key] = {
      status: 'absent',
      source: key,
      reason: `resolver returned no value for source '${key}'`,
    };
    return;
  }
  if (isSourceRefusal(result.value)) {
    queryResults[key] = result.value;
    statuses[key] = { status: 'refused', refusal: result.value };
    return;
  }
  queryResults[key] = result.value;
  statuses[key] =
    result.columns !== undefined
      ? { status: 'resolved', value: result.value, columns: result.columns }
      : { status: 'resolved', value: result.value };
  if (result.columns !== undefined) {
    columnsByKey.set(key, result.columns);
  }
};

/**
 * Resolve every request in `doc` synchronously using host-supplied sync
 * resolvers, then compute every `projection` request over the resolved rows.
 * Missing resolvers record an `'absent'` status; refused or throwing resolvers
 * record a `'refused'` status (`SourceRefusal`).
 */
export const resolvePageSourcesSync = <TMsg,>(
  doc: PageDocument<TMsg>,
  resolvers: SyncPageResolvers | undefined,
  context: PageResolveContext = emptyContext,
): ResolvedPageSources => {
  const { sync } = tryResolveSyncInitial(doc, resolvers, context);
  if (sync === undefined) {
    throw new Error(
      'resolvePageSourcesSync: a resolver returned a Promise; use resolvePageSources',
    );
  }
  return sync;
};

/**
 * Resolve every request in `doc` (supporting sync or async resolvers in
 * parallel), then compute every `projection` request over the resolved rows.
 */
export const resolvePageSources = async <TMsg,>(
  doc: PageDocument<TMsg>,
  resolvers: PageResolvers | undefined,
  context: PageResolveContext = emptyContext,
  keysFilter?: ReadonlySet<string>,
  prior?: ResolvedPageSources,
): Promise<ResolvedPageSources> => {
  const queryResults: Record<string, unknown> = prior ? { ...prior.queryResults } : {};
  const statuses: Record<string, PageSourceStatus> = prior ? { ...prior.statuses } : {};
  const columnsByKey = new Map<string, readonly string[]>();

  if (prior !== undefined) {
    for (const [k, st] of Object.entries(prior.statuses)) {
      if (st.status === 'resolved' && st.columns !== undefined) {
        columnsByKey.set(k, st.columns);
      }
    }
  }

  const keys = Object.keys(doc.requests)
    .sort(compareOrdinal)
    .filter((k) => {
      const req = doc.requests[k]!;
      if (req.kind === PAGE_REQUEST_KIND.Projection) return false;
      return keysFilter === undefined || keysFilter.has(k);
    });

  await Promise.all(
    keys.map(async (key) => {
      const req = doc.requests[key]!;
      const resolver = lookupResolver(resolvers, req.kind);
      if (resolver === undefined) {
        delete queryResults[key];
        columnsByKey.delete(key);
        statuses[key] = {
          status: 'absent',
          source: key,
          reason: `no resolver supplied for request '${key}' (kind '${req.kind}')`,
        };
        return;
      }
      try {
        const outcome = await resolver(key, req, context);
        delete queryResults[key];
        columnsByKey.delete(key);
        recordResolverOutcome(key, outcome, queryResults, statuses, columnsByKey);
      } catch (ex) {
        columnsByKey.delete(key);
        const ref = sourceRefusal(key, errorMessage(ex));
        queryResults[key] = ref;
        statuses[key] = { status: 'refused', refusal: ref };
      }
    }),
  );

  applyProjections(doc, queryResults, statuses, columnsByKey);
  return { queryResults, statuses };
};

// ─── Named refusal / absent block construction ───────────────────────────────

const literalText = (value: string): TextSource => ({ kind: 'Literal', value });

const makeNamedSourceBlock = <TMsg,>(
  nodeId: string,
  sourceKey: string,
  state: 'refused' | 'absent',
  reason: string,
): Node<TMsg> => ({
  id: makeNodeId(`${nodeId}--source-${state}`),
  kind: {
    kind: 'Display',
    display: {
      kind: 'Callout',
      spec: {
        heading: literalText(
          state === 'refused'
            ? `Source '${sourceKey}' refused`
            : `Source '${sourceKey}' unavailable`,
        ),
        body: literalText(reason),
        dismissable: false,
      },
    },
  },
  state: {},
  style: {
    ...defaults.style,
    tone: state === 'refused' ? 'Critical' : 'Warning',
  },
  accessibility: {
    role: 'alert',
    label: {
      kind: 'Static',
      value:
        state === 'refused'
          ? `Source ${sourceKey} refused: ${reason}`
          : `Source ${sourceKey} unavailable: ${reason}`,
    },
  },
});

const primaryQueryOf = <TMsg,>(node: Node<TMsg>): string | undefined => {
  const extract = <T,>(b: Binding<T>): string | undefined =>
    b.kind === 'Query' ? b.name : undefined;

  if (node.kind.kind === 'Visualisation') {
    if (node.kind.visualisation.kind === 'Chart') {
      return extract(node.kind.visualisation.spec.source);
    }
    if (node.kind.visualisation.kind === 'Grid') {
      return extract(node.kind.visualisation.spec.source);
    }
  } else if (node.kind.kind === 'Display') {
    if (node.kind.display.kind === 'Metric') {
      return extract(node.kind.display.spec.value);
    }
    if (node.kind.display.kind === 'Sparkline') {
      return extract(node.kind.display.spec.source);
    }
  }
  return undefined;
};

/**
 * Annotate a page tree so every node backed by a refused or absent query source
 * renders a named refusal/unavailable block — never blank, never zero, never an
 * em-dash.
 */
export const preparePageTree = <TMsg,>(
  tree: Node<TMsg>,
  statuses: Readonly<Record<string, PageSourceStatus>>,
): Node<TMsg> => {
  const visit = (node: Node<TMsg>): Node<TMsg> => {
    const mapped = mapChildren(node, ChildReach.all, visit);
    const key = primaryQueryOf(mapped);
    if (key === undefined) return mapped;

    const st = Object.hasOwn(statuses, key) ? statuses[key] : undefined;
    if (st !== undefined && st.status === 'resolved') return mapped;

    if (st !== undefined && st.status === 'refused') {
      const refusalNode = makeNamedSourceBlock<TMsg>(mapped.id, key, 'refused', st.refusal.reason);
      return {
        ...mapped,
        state: {
          ...mapped.state,
          onError: () => refusalNode,
        },
      };
    }

    const absentReason = st?.reason ?? `source '${key}' was not resolved`;
    const absentNode = makeNamedSourceBlock<TMsg>(mapped.id, key, 'absent', absentReason);
    return {
      ...mapped,
      state: {
        ...mapped.state,
        onLoading: absentNode,
      },
    };
  };

  return visit(tree);
};

// ─── Verification refusal description ────────────────────────────────────────

const describeVerifyRefusal = (refusal: PageVerifyRefusal): string => {
  switch (refusal.refusal) {
    case 'NoKey':
      return 'No public verification key was offered; page verification is refused.';
    case 'ForeignKey':
      return `Signed under key '${refusal.signedBy}', but key '${refusal.offered}' was offered.`;
    case 'InvalidDocument':
      return refusal.reason.refusal === 'Malformed'
        ? `Document is malformed: ${refusal.reason.error.message}`
        : `Document binding rule failed (${String(refusal.reason.defects.length)} defect(s)).`;
    case 'PageRulesBroken':
      return `Page rules broken (${refusal.defects.map((d) => d.code).join(', ')}).`;
    case 'Drift':
      return 'Recomputed demanded document drifted from the signed read-set.';
    case 'BadSignature':
      return 'Signature failed verification over the recomputed page preimage.';
  }
};

// ─── <FuaranPageRenderer> component ──────────────────────────────────────────

export interface FuaranPageRendererProps<TMsg = unknown, TKey = KeyDirectoryEntry> extends Omit<
  FuaranRendererProps<TMsg>,
  'tree'
> {
  /** The decoded `PageDocument` to render. */
  readonly page: PageDocument<TMsg>;
  /**
   * Host-supplied resolvers filling the page's query-bound requests. May be
   * keyed by `request.kind` or a single dispatch function. Omitted resolvers
   * produce named unavailable blocks (never blank or zero).
   */
  readonly resolvers?: PageResolvers | undefined;
  /**
   * Optional pre-resolved page sources (for synchronous / SSR rendering without
   * invoking `resolvers` during render). When omitted and `resolvers` returns
   * synchronously, resolution happens immediately on first render.
   */
  readonly resolvedSources?: ResolvedPageSources | undefined;
  /**
   * Optional signed read-set record. When provided, the page verifies by
   * recomputation before rendering; omitting `publicKey` refuses as `NoKey`.
   */
  readonly signed?: SignedPage | undefined;
  /** Public key offered to verify `signed`. Required whenever `signed` is set. */
  readonly publicKey?: TKey | undefined;
  /** Claim verifier used with `signed` and `publicKey` (defaults to `ecdsaP256ClaimVerifier`). */
  readonly verifier?: ClaimVerifier<TKey> | undefined;
  /** Optional callback invoked once verification settles. */
  readonly onVerified?:
    | ((
        result: { ok: true; value: VerifiedPage } | { ok: false; error: PageVerifyRefusal },
      ) => void)
    | undefined;
}

type VerifyState =
  | { readonly phase: 'unrequired' }
  | { readonly phase: 'checking' }
  | { readonly phase: 'verified'; readonly verified: VerifiedPage }
  | { readonly phase: 'refused'; readonly refusal: PageVerifyRefusal };

const tryResolveSyncInitial = <TMsg,>(
  page: PageDocument<TMsg>,
  resolvers: PageResolvers | undefined,
  context: PageResolveContext,
): { readonly sync?: ResolvedPageSources; readonly pending: boolean } => {
  const queryResults: Record<string, unknown> = {};
  const statuses: Record<string, PageSourceStatus> = {};
  const columnsByKey = new Map<string, readonly string[]>();

  for (const key of Object.keys(page.requests).sort(compareOrdinal)) {
    const req = page.requests[key]!;
    if (req.kind === PAGE_REQUEST_KIND.Projection) continue;
    const resolver = lookupResolver(resolvers, req.kind);
    if (resolver === undefined) {
      statuses[key] = {
        status: 'absent',
        source: key,
        reason: `no resolver supplied for request '${key}' (kind '${req.kind}')`,
      };
      continue;
    }
    try {
      const outcome = resolver(key, req, context);
      if (isPromiseLike(outcome)) {
        return { pending: true };
      }
      recordResolverOutcome(key, outcome, queryResults, statuses, columnsByKey);
    } catch (ex) {
      const ref = sourceRefusal(key, errorMessage(ex));
      queryResults[key] = ref;
      statuses[key] = { status: 'refused', refusal: ref };
    }
  }

  applyProjections(page, queryResults, statuses, columnsByKey);
  return { sync: { queryResults, statuses }, pending: false };
};

const changedParameterKeys = (
  prev: PageResolveContext,
  next: PageResolveContext,
): readonly string[] => {
  const changed = new Set<string>();
  const allState = new Set([...Object.keys(prev.state), ...Object.keys(next.state)]);
  for (const k of allState) {
    if (prev.state[k] !== next.state[k]) changed.add(k);
  }
  const allFilters = new Set([...Object.keys(prev.filters), ...Object.keys(next.filters)]);
  for (const k of allFilters) {
    if (prev.filters[k] !== next.filters[k]) changed.add(k);
  }
  return [...changed];
};

/**
 * Render a stored `PageDocument` with host-supplied resolvers, projection
 * evaluation, optional signature verification by recomputation, and named
 * refusal/unavailable blocks for any refused or absent resolution.
 */
export function FuaranPageRenderer<TMsg = unknown, TKey = KeyDirectoryEntry>(
  props: FuaranPageRendererProps<TMsg, TKey>,
): ReactElement {
  const {
    page,
    resolvers,
    resolvedSources,
    signed,
    publicKey,
    verifier,
    onVerified,
    sources,
    ...rest
  } = props;

  const ctx = useMemo(() => contextOfSources(sources), [sources]);

  // 1. Verification state (when `signed` is supplied).
  const [verifyState, setVerifyState] = useState<VerifyState>(() =>
    signed === undefined ? { phase: 'unrequired' } : { phase: 'checking' },
  );

  useEffect(() => {
    if (signed === undefined) {
      setVerifyState({ phase: 'unrequired' });
      return;
    }
    let cancelled = false;
    setVerifyState({ phase: 'checking' });
    const activeVerifier = verifier ?? (ecdsaP256ClaimVerifier as unknown as ClaimVerifier<TKey>);
    void verifySignedPage(activeVerifier, publicKey, page, signed).then((res) => {
      if (cancelled) return;
      onVerified?.(res);
      if (res.ok) {
        setVerifyState({ phase: 'verified', verified: res.value });
      } else {
        setVerifyState({ phase: 'refused', refusal: res.error });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [page, signed, publicKey, verifier, onVerified]);

  // 2. Source resolution state (sync fast-path + async resolution + parameter re-resolution).
  const initialResolution = useMemo(
    () =>
      resolvedSources !== undefined
        ? { sync: resolvedSources, pending: false }
        : tryResolveSyncInitial(page, resolvers, ctx),
    // Only seed initial state on mount / page+resolvers identity change; parameter updates re-resolve below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [page, resolvers, resolvedSources],
  );

  const [resolved, setResolved] = useState<ResolvedPageSources | undefined>(
    () => initialResolution.sync,
  );
  const resolvedRef = useRef<ResolvedPageSources | undefined>(initialResolution.sync);
  const prevCtxRef = useRef<PageResolveContext>(ctx);
  const prevPageRef = useRef<PageDocument<TMsg>>(page);
  const prevResolversRef = useRef<PageResolvers | undefined>(resolvers);
  const initialAsyncStartedRef = useRef<boolean>(false);

  useEffect(() => {
    if (resolvedSources !== undefined) {
      resolvedRef.current = resolvedSources;
      setResolved(resolvedSources);
      prevCtxRef.current = ctx;
      prevPageRef.current = page;
      prevResolversRef.current = resolvers;
      initialAsyncStartedRef.current = true;
      return;
    }

    const pageOrResolversChanged =
      prevPageRef.current !== page || prevResolversRef.current !== resolvers;
    const paramDiff = changedParameterKeys(prevCtxRef.current, ctx);
    prevCtxRef.current = ctx;
    prevPageRef.current = page;
    prevResolversRef.current = resolvers;

    const needsInitialAsync = initialResolution.pending && !initialAsyncStartedRef.current;
    if (!pageOrResolversChanged && paramDiff.length === 0 && !needsInitialAsync) {
      return;
    }
    initialAsyncStartedRef.current = true;

    let keysFilter: ReadonlySet<string> | undefined;
    const currentResolved = resolvedRef.current;
    if (!pageOrResolversChanged && paramDiff.length > 0 && currentResolved !== undefined) {
      const deps = pageDocumentParameterDependents(page);
      const affected = new Set<string>();
      for (const p of paramDiff) {
        for (const k of deps[p] ?? []) affected.add(k);
      }
      if (affected.size === 0) return;
      keysFilter = affected;
    }

    let cancelled = false;
    void resolvePageSources(
      page,
      resolvers,
      ctx,
      keysFilter,
      keysFilter !== undefined ? currentResolved : undefined,
    ).then((next) => {
      if (!cancelled) {
        resolvedRef.current = next;
        setResolved(next);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [page, resolvers, resolvedSources, ctx, initialResolution.pending]);

  if (verifyState.phase === 'refused') {
    const name = pageVerifyRefusalName(verifyState.refusal);
    return (
      <div
        className="fuaran-page-refusal fuaran-callout fuaran-callout-critical"
        role="alert"
        data-fuaran-page-refusal={name}
      >
        <div className="fuaran-callout-heading">{`Page verification refused: ${name}`}</div>
        <div className="fuaran-callout-body">{describeVerifyRefusal(verifyState.refusal)}</div>
      </div>
    );
  }

  if (verifyState.phase === 'checking' || resolved === undefined) {
    return (
      <div className="fuaran-page-loading" role="status" data-fuaran-page-state="loading">
        Loading page…
      </div>
    );
  }

  const preparedTree = preparePageTree(page.tree, resolved.statuses);
  const mergedSources: BindingSources = {
    ...sources,
    queryResults: {
      ...(sources?.queryResults ?? {}),
      ...resolved.queryResults,
    },
  };

  return <FuaranRenderer {...rest} tree={preparedTree} sources={mergedSources} />;
}
