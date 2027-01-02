// ============================================================================
//  @fuaran-ui/ops — tree-op apply engine.
//
//  Port of Fuaran.UI.Ops.Apply. Applies a `TreeOp` against a `Node` tree,
//  returning either the new tree (+ telemetry) or a structured `ApplyError`.
//  The engine never partially mutates: on any error path the input tree is
//  returned untouched (the caller's reference is unchanged, so "revert" is
//  implicit). Wrap an op list in `TreeOp.Batch` for all-or-nothing atomicity.
//
//  Per the F# original (§4g), apply is sequential within a turn; callers fold
//  across an op list themselves or use `Batch`. Structural child ops
//  (Insert / Remove / Move / Reorder) address `Layout` nodes only — every
//  layout spec carries an ordered `children` list; non-layout kinds surface a
//  `ChildlessKind` error with a hint enumerating what is addressable.
//
//  `ApplyResult` additionally carries `emittedTelemetry` (one record per
//  applied leaf op) per the Phase 76 contract; the apply-engine shape stays
//  alpha until Phase 78 validates it against a real sample app.
// ============================================================================

import type {
  Binding,
  DisplayKind,
  InputKind,
  LayoutKind,
  Node,
  NodeId,
  NodeKind,
  Result,
  SemanticStyle,
  StateBehaviour,
  VisKind,
  FieldRow,
  IdlType,
  KeptMember,
  KeptPathSegment,
} from '@fuaran-ui/schema';
import {
  BINDING_SLOTS,
  KIND_FIELDS,
  MAX_NODES,
  MAX_NODE_DEPTH,
  RECORD_FIELDS,
  UNION_CASES,
  idlKindName,
  kindSpec,
  wireRows,
} from '@fuaran-ui/schema';

import {
  children,
  findNode,
  mapChildren,
  orderedChildren,
  Reach,
  withOrderedChildren,
} from './children.js';
import { coerce, decodeNode, decodeOp, keptInValue, readBindingAt } from './decode.js';
import { encodeNode, encodeOp } from './encode.js';
import { keptEntries, mintKept, type KeptOp, type TreeOp } from './treeOp.js';

// ─── Error + result surface ──────────────────────────────────────────────────

export type ApplyErrorCode =
  | 'NodeNotFound'
  | 'ParentNotFound'
  | 'ChildlessKind'
  | 'PositionOutOfRange'
  | 'DuplicateNodeId'
  | 'FieldNotFound'
  | 'SlotNotFound'
  | 'KindMismatch'
  | 'PathInvalid'
  | 'PathNotSupportedYet'
  | 'OrderingMismatch'
  | 'BatchAborted'
  /**
   * The op's RESULT would breach a WIRE_FORMAT §21 tree limit (`MAX_NODE_DEPTH`
   * or `MAX_NODES`): a tree no host could decode, this one included. The same
   * token every op-applying host emits.
   */
  | 'LimitExceeded';

export interface ApplyError {
  readonly code: ApplyErrorCode;
  readonly message: string;
  /** Inner-op index when `code === 'BatchAborted'`. */
  readonly batchIndex?: number;
}

/** One record per applied leaf op (Phase 76 telemetry contract). */
export interface OpApplyTelemetryRecord {
  readonly op: TreeOp<unknown>['kind'];
  readonly targetId: string;
}

export type ApplyResult<TMsg> = Result<
  { readonly newTree: Node<TMsg>; readonly emittedTelemetry: readonly OpApplyTelemetryRecord[] },
  ApplyError
>;

type N = Node<unknown>;
type R = Result<N, ApplyError>;

const ok = (value: N): R => ({ ok: true, value });
const fail = (code: ApplyErrorCode, message: string, batchIndex?: number): R => ({
  ok: false,
  error: batchIndex === undefined ? { code, message } : { code, message, batchIndex },
});

const idOf = (n: N): string => n.id as string;

// ─── Tree walkers ────────────────────────────────────────────────────────────
//
// The walkers below fold over the one child enumeration in children.ts, at
// `Reach.all`: every position, slot arguments and the envelope `fallback`
// included, the reference's keyed walk (Phase 2704). They are exported for intra-package reuse (the placement
// helpers in placement.ts pre-check against the SAME traversal the apply
// engine runs, so helper verdicts and apply verdicts cannot drift). They are
// deliberately not re-exported from the package index.

const withLayoutChildren = (n: N, cs: readonly N[]): N =>
  n.kind.kind === 'Layout' ? { ...n, kind: withOrderedChildren(n.kind, cs) } : n;

/** The layout's ordered child list, or `undefined` for a kind that has none. */
export const layoutChildren = (n: N): readonly N[] | undefined => orderedChildren(n);

/** Rebuild the one node `target` through `f`, or `undefined` when absent. */
const mapNode = (target: string, f: (n: N) => N, n: N): N | undefined => {
  if (idOf(n) === target) return f(n);
  let hit = false;
  const rebuilt = mapChildren(n, Reach.all, (c) => {
    if (hit) return c;
    const r = mapNode(target, f, c);
    if (r === undefined) return c;
    hit = true;
    return r;
  });
  return hit ? rebuilt : undefined;
};

/**
 * Every NodeId in `n`'s subtree, DFS order. Exported for the elicitation
 * envelope's contract-vs-tree membership probe (WIRE_FORMAT.md §18,
 * `CONTRACT_UNKNOWN_NODE`) — the same traversal the structural-op duplicate
 * checks run, so "is a node in the tree" cannot drift between the two.
 */
export const allNodeIds = (n: N): string[] => [
  idOf(n),
  ...children(n, Reach.all).flatMap((c) => allNodeIds(c)),
];

export const findLayoutParent = (target: string, n: N): N | undefined => {
  if (children(n, Reach.structural).some((c) => idOf(c) === target)) return n;
  for (const c of children(n, Reach.all)) {
    const r = findLayoutParent(target, c);
    if (r !== undefined) return r;
  }
  return undefined;
};

export const isAncestor = (ancestorId: string, descendantId: string, root: N): boolean => {
  const a = findNode(root, ancestorId);
  if (a === undefined) return false;
  return children(a, Reach.all).some((c) => allNodeIds(c).includes(descendantId));
};

// ─── UpdateProp field dispatch ───────────────────────────────────────────────

type UpdateOutcome =
  | { readonly tag: 'updated'; readonly kind: NodeKind<unknown> }
  | { readonly tag: 'unknownField' }
  | { readonly tag: 'notSupported' }
  | { readonly tag: 'typeMismatch'; readonly detail: string }
  /** A value the slot can hold that a WIRE_FORMAT 21 bound refuses (Phase 1925). */
  | { readonly tag: 'overLimit'; readonly detail: string };

const updated = (kind: NodeKind<unknown>): UpdateOutcome => ({ tag: 'updated', kind });
const typeMismatch = (detail: string): UpdateOutcome => ({ tag: 'typeMismatch', detail });

/** Apply a coercer + spec patch, threading coercion failures into typeMismatch. */
const patch = <T>(r: Result<T, string>, build: (value: T) => NodeKind<unknown>): UpdateOutcome =>
  r.ok ? updated(build(r.value)) : typeMismatch(r.error);

const updateField = (
  field: string,
  value: import('@fuaran-ui/schema').JsonValue,
  kind: NodeKind<unknown>,
): UpdateOutcome => {
  if (kind.kind === 'Display') {
    const d = kind.display;
    const disp = (display: import('@fuaran-ui/schema').DisplayKind): NodeKind<unknown> => ({
      kind: 'Display',
      display,
    });
    switch (d.kind) {
      case 'Metric': {
        const s = d.spec;
        switch (field) {
          case 'Label':
            return patch(coerce.textSource(value), (x) =>
              disp({ kind: 'Metric', spec: { ...s, label: x } }),
            );
          case 'Value':
            return patch(coerce.bindingNumber(value), (x) =>
              disp({ kind: 'Metric', spec: { ...s, value: x } }),
            );
          case 'Format':
            return patch(coerce.cellFormat(value), (x) =>
              disp({ kind: 'Metric', spec: { ...s, format: x } }),
            );
          case 'Trend':
            return patch(coerce.bindingNumber(value), (x) =>
              disp({ kind: 'Metric', spec: { ...s, trend: x } }),
            );
          case 'TrendFormat':
            return patch(coerce.cellFormat(value), (x) =>
              disp({ kind: 'Metric', spec: { ...s, trendFormat: x } }),
            );
          case 'TrendPolarity':
            return patch(coerce.trendPolarity(value), (x) =>
              disp({ kind: 'Metric', spec: { ...s, trendPolarity: x } }),
            );
          case 'Icon':
            return patch(coerce.iconSource(value), (x) =>
              disp({ kind: 'Metric', spec: { ...s, icon: x } }),
            );
          case 'Subtext':
            return patch(coerce.textSource(value), (x) =>
              disp({ kind: 'Metric', spec: { ...s, subtext: x } }),
            );
          default:
            return { tag: 'unknownField' };
        }
      }
      case 'Heading': {
        const s = d.spec;
        switch (field) {
          case 'Level':
            return patch(coerce.int(value), (x) =>
              disp({ kind: 'Heading', spec: { ...s, level: x } }),
            );
          case 'Text':
            return patch(coerce.textSource(value), (x) =>
              disp({ kind: 'Heading', spec: { ...s, text: x } }),
            );
          default:
            return { tag: 'unknownField' };
        }
      }
      case 'Markdown':
        return field === 'Text'
          ? patch(coerce.textSource(value), (x) =>
              disp({ kind: 'Markdown', spec: { ...d.spec, text: x } }),
            )
          : { tag: 'unknownField' };
      case 'Text':
        return field === 'Text'
          ? patch(coerce.textSource(value), (x) =>
              disp({ kind: 'Text', spec: { ...d.spec, text: x } }),
            )
          : { tag: 'unknownField' };
      case 'Badge': {
        const s = d.spec;
        switch (field) {
          case 'Label':
            return patch(coerce.textSource(value), (x) =>
              disp({ kind: 'Badge', spec: { ...s, label: x } }),
            );
          default:
            return { tag: 'unknownField' };
        }
      }
      case 'Skeleton': {
        // Phase 1925 — the decoder's 7.1-then-21.9 order: a value that is not
        // a 32-bit integer is a type mismatch, one past the row bound a limit.
        if (field !== 'Rows') return { tag: 'unknownField' };
        const rows = coerce.skeletonRows(value);
        if (rows.ok) return updated(disp({ kind: 'Skeleton', spec: { rows: rows.value } }));
        return rows.error.code === 'LIMIT_EXCEEDED'
          ? { tag: 'overLimit', detail: rows.error.message }
          : typeMismatch(rows.error.message);
      }
      case 'Icon': {
        // Phase 821 — the standalone Icon display kind's field surface.
        const s = d.spec;
        switch (field) {
          case 'Icon':
            return patch(coerce.string(value), (x) =>
              disp({ kind: 'Icon', spec: { ...s, icon: x } }),
            );
          case 'Size':
            return patch(coerce.iconSize(value), (x) =>
              disp({ kind: 'Icon', spec: { ...s, size: x } }),
            );
          case 'Label': {
            return patch(coerce.stringOption(value), (x) => {
              const { label: _label, ...rest } = s;
              return disp({
                kind: 'Icon',
                spec: { ...rest, ...(x !== undefined ? { label: x } : {}) },
              });
            });
          }
          default:
            return { tag: 'unknownField' };
        }
      }
      case 'Callout': {
        const s = d.spec;
        switch (field) {
          case 'Body':
            return patch(coerce.textSource(value), (x) =>
              disp({ kind: 'Callout', spec: { ...s, body: x } }),
            );
          case 'Dismissable':
            return patch(coerce.bool(value), (x) =>
              disp({ kind: 'Callout', spec: { ...s, dismissable: x } }),
            );
          case 'Heading':
            return patch(coerce.textSource(value), (x) =>
              disp({ kind: 'Callout', spec: { ...s, heading: x } }),
            );
          case 'Icon':
            return patch(coerce.iconSource(value), (x) =>
              disp({ kind: 'Callout', spec: { ...s, icon: x } }),
            );
          default:
            return { tag: 'unknownField' };
        }
      }
      case 'Progress': {
        const s = d.spec;
        switch (field) {
          case 'Fraction':
            return patch(coerce.bindingNumber(value), (x) =>
              disp({ kind: 'Progress', spec: { ...s, fraction: x } }),
            );
          case 'Indeterminate':
            return patch(coerce.bool(value), (x) =>
              disp({ kind: 'Progress', spec: { ...s, indeterminate: x } }),
            );
          case 'Label':
            return patch(coerce.textSource(value), (x) =>
              disp({ kind: 'Progress', spec: { ...s, label: x } }),
            );
          case 'Caveat':
            return patch(coerce.textSource(value), (x) =>
              disp({ kind: 'Progress', spec: { ...s, caveat: x } }),
            );
          default:
            return { tag: 'unknownField' };
        }
      }
      case 'Fact': {
        const s = d.spec;
        switch (field) {
          case 'Label':
            return patch(coerce.textSource(value), (x) =>
              disp({ kind: 'Fact', spec: { ...s, label: x } }),
            );
          case 'Value':
            return patch(coerce.textSource(value), (x) =>
              disp({ kind: 'Fact', spec: { ...s, value: x } }),
            );
          case 'Help':
            return patch(coerce.textSource(value), (x) =>
              disp({ kind: 'Fact', spec: { ...s, help: x } }),
            );
          case 'Icon':
            return patch(coerce.iconSource(value), (x) =>
              disp({ kind: 'Fact', spec: { ...s, icon: x } }),
            );
          case 'Reference':
            return patch(coerce.stringOption(value), (x) => {
              const { reference: _reference, ...rest } = s;
              return disp({
                kind: 'Fact',
                spec: { ...rest, ...(x !== undefined ? { reference: x } : {}) },
              });
            });
          default:
            return { tag: 'unknownField' };
        }
      }
      case 'LabelValueRow': {
        const s = d.spec;
        switch (field) {
          case 'Label':
            return patch(coerce.textSource(value), (x) =>
              disp({ kind: 'LabelValueRow', spec: { ...s, label: x } }),
            );
          case 'Value':
            return patch(coerce.bindingNumber(value), (x) =>
              disp({ kind: 'LabelValueRow', spec: { ...s, value: x } }),
            );
          case 'Format':
            return patch(coerce.cellFormat(value), (x) =>
              disp({ kind: 'LabelValueRow', spec: { ...s, format: x } }),
            );
          case 'Help':
            return patch(coerce.textSource(value), (x) =>
              disp({ kind: 'LabelValueRow', spec: { ...s, help: x } }),
            );
          default:
            return { tag: 'unknownField' };
        }
      }
      case 'Link': {
        const s = d.spec;
        switch (field) {
          case 'Href':
            return patch(coerce.bindingString(value), (x) =>
              disp({ kind: 'Link', spec: { ...s, href: x } }),
            );
          case 'Label':
            return patch(coerce.textSource(value), (x) =>
              disp({ kind: 'Link', spec: { ...s, label: x } }),
            );
          case 'Rel':
            return patch(coerce.string(value), (x) =>
              disp({ kind: 'Link', spec: { ...s, rel: x } }),
            );
          case 'Target':
            return patch(coerce.string(value), (x) =>
              disp({ kind: 'Link', spec: { ...s, target: x } }),
            );
          case 'Download':
            return patch(coerce.bool(value), (x) =>
              disp({ kind: 'Link', spec: { ...s, download: x } }),
            );
          default:
            return { tag: 'unknownField' };
        }
      }
      case 'Divider': {
        const s = d.spec;
        switch (field) {
          case 'Orientation':
            return patch(coerce.orientation(value), (x) =>
              disp({ kind: 'Divider', spec: { ...s, orientation: x } }),
            );
          case 'Label':
            return patch(coerce.textSource(value), (x) =>
              disp({ kind: 'Divider', spec: { ...s, label: x } }),
            );
          default:
            return { tag: 'unknownField' };
        }
      }
      case 'Sparkline':
        return { tag: 'notSupported' };
      default:
        return { tag: 'unknownField' };
    }
  }

  if (kind.kind === 'Layout') {
    const l = kind.layout;
    const lay = (layout: LayoutKind<unknown>): NodeKind<unknown> => ({ kind: 'Layout', layout });
    switch (l.kind) {
      // Phase 390 — the unified container. Field surface is layout-mode-
      // dependent, preserving the retired kinds' updatable fields: Flex →
      // Orientation/Wrap (Stack); Grid → Cols/TemplateColumns (GridLayout);
      // Heading applies to any layout (Card). Mirrors the F# `updateBox`.
      case 'Box': {
        const s = l.spec;
        const mode = s.layout;
        if (field === 'Orientation' && mode.kind === 'Flex') {
          return patch(coerce.orientation(value), (x) =>
            lay({ kind: 'Box', spec: { ...s, layout: { ...mode, direction: x } } }),
          );
        }
        if (field === 'Wrap' && mode.kind === 'Flex') {
          return patch(coerce.bool(value), (x) =>
            lay({ kind: 'Box', spec: { ...s, layout: { ...mode, wrap: x } } }),
          );
        }
        if (field === 'Cols' && mode.kind === 'Grid') {
          return patch(coerce.int(value), (x) =>
            lay({ kind: 'Box', spec: { ...s, layout: { ...mode, cols: x } } }),
          );
        }
        // Phase 1082 — `Masonry` carries the same column count under the same
        // field name. Without this arm the introspection surface would advertise
        // `Cols` on a masonry box and the apply engine would answer
        // `unknownField`. Mirror of F# `Apply.fs`.
        if (field === 'Cols' && mode.kind === 'Masonry') {
          return patch(coerce.int(value), (x) =>
            lay({ kind: 'Box', spec: { ...s, layout: { ...mode, cols: x } } }),
          );
        }
        if (field === 'TemplateColumns' && mode.kind === 'Grid') {
          return patch(coerce.string(value), (x) =>
            lay({ kind: 'Box', spec: { ...s, layout: { ...mode, templateColumns: x } } }),
          );
        }
        if (field === 'Heading') {
          return patch(coerce.textSource(value), (x) =>
            lay({ kind: 'Box', spec: { ...s, heading: x } }),
          );
        }
        if (field === 'Role') {
          return patch(coerce.boxRole(value), (x) => lay({ kind: 'Box', spec: { ...s, role: x } }));
        }
        if (field === 'KeyBindings') {
          return patch(coerce.keyBindings(value), (x) =>
            lay({ kind: 'Box', spec: { ...s, keyBindings: x } }),
          );
        }
        if (field === 'Children') return { tag: 'notSupported' };
        return { tag: 'unknownField' };
      }
      case 'SplitPanel': {
        const s = l.spec;
        switch (field) {
          case 'Weight':
            return patch(coerce.float(value), (x) =>
              lay({ kind: 'SplitPanel', spec: { ...s, weight: x } }),
            );
          case 'WeightStateKey': {
            const r = coerce.stringOption(value);
            if (!r.ok) return typeMismatch(r.error);
            const x = r.value;
            if (x !== undefined) {
              if (x.trim().length === 0) {
                return typeMismatch("SplitPanel 'weightStateKey' must be a non-empty string");
              }
              if (x.startsWith('host.')) {
                return typeMismatch("SplitPanel 'weightStateKey' must not start with 'host.'");
              }
            }
            const nextSpec = { ...s };
            if (x === undefined) delete (nextSpec as { weightStateKey?: string }).weightStateKey;
            else (nextSpec as { weightStateKey?: string }).weightStateKey = x;
            return updated(lay({ kind: 'SplitPanel', spec: nextSpec }));
          }
          case 'CollapsedStateKey': {
            const r = coerce.stringOption(value);
            if (!r.ok) return typeMismatch(r.error);
            const x = r.value;
            if (x !== undefined) {
              if (x.trim().length === 0) {
                return typeMismatch("SplitPanel 'collapsedStateKey' must be a non-empty string");
              }
              if (x.startsWith('host.')) {
                return typeMismatch("SplitPanel 'collapsedStateKey' must not start with 'host.'");
              }
            }
            const nextSpec = { ...s };
            if (x === undefined)
              delete (nextSpec as { collapsedStateKey?: string }).collapsedStateKey;
            else (nextSpec as { collapsedStateKey?: string }).collapsedStateKey = x;
            return updated(lay({ kind: 'SplitPanel', spec: nextSpec }));
          }
          case 'MinWeight': {
            let x: number | undefined;
            if (value !== null) {
              const r = coerce.float(value);
              if (!r.ok) return typeMismatch(r.error);
              x = r.value;
              if (!Number.isFinite(x) || x < 0.05 || x > 0.95) {
                return typeMismatch(
                  "SplitPanel 'minWeight' must be a finite number in [0.05, 0.95]",
                );
              }
              const effMax = s.maxWeight ?? 0.95;
              if (x > effMax) {
                return typeMismatch("SplitPanel 'minWeight' must not exceed 'maxWeight'");
              }
            }
            const nextSpec = { ...s };
            if (x === undefined) delete (nextSpec as { minWeight?: number }).minWeight;
            else (nextSpec as { minWeight?: number }).minWeight = x;
            return updated(lay({ kind: 'SplitPanel', spec: nextSpec }));
          }
          case 'MaxWeight': {
            let x: number | undefined;
            if (value !== null) {
              const r = coerce.float(value);
              if (!r.ok) return typeMismatch(r.error);
              x = r.value;
              if (!Number.isFinite(x) || x < 0.05 || x > 0.95) {
                return typeMismatch(
                  "SplitPanel 'maxWeight' must be a finite number in [0.05, 0.95]",
                );
              }
              const effMin = s.minWeight ?? 0.05;
              if (effMin > x) {
                return typeMismatch("SplitPanel 'maxWeight' must not be less than 'minWeight'");
              }
            }
            const nextSpec = { ...s };
            if (x === undefined) delete (nextSpec as { maxWeight?: number }).maxWeight;
            else (nextSpec as { maxWeight?: number }).maxWeight = x;
            return updated(lay({ kind: 'SplitPanel', spec: nextSpec }));
          }
          case 'Children':
            return { tag: 'notSupported' };
          default:
            return { tag: 'unknownField' };
        }
      }
      case 'Tabs': {
        const s = l.spec;
        switch (field) {
          case 'Orientation':
            return patch(coerce.orientation(value), (x) =>
              lay({ kind: 'Tabs', spec: { ...s, orientation: x } }),
            );
          case 'Children':
            return { tag: 'notSupported' };
          default:
            return { tag: 'unknownField' };
        }
      }
      case 'Stepper': {
        const s = l.spec;
        switch (field) {
          case 'ActiveStep':
            return patch(coerce.bindingInt(value), (x) =>
              lay({ kind: 'Stepper', spec: { ...s, activeStep: x } }),
            );
          case 'Children':
            return { tag: 'notSupported' };
          default:
            return { tag: 'unknownField' };
        }
      }
      case 'SummaryList': {
        const s = l.spec;
        switch (field) {
          case 'Heading':
            return patch(coerce.textSource(value), (x) =>
              lay({ kind: 'SummaryList', spec: { ...s, heading: x } }),
            );
          case 'Children':
            return { tag: 'notSupported' };
          default:
            return { tag: 'unknownField' };
        }
      }
      case 'Disclosure': {
        const s = l.spec;
        switch (field) {
          case 'Heading':
            return patch(coerce.textSource(value), (x) =>
              lay({ kind: 'Disclosure', spec: { ...s, heading: x } }),
            );
          case 'Open':
            return patch(coerce.bindingBool(value), (x) =>
              lay({ kind: 'Disclosure', spec: { ...s, open: x } }),
            );
          case 'DefaultOpen':
            return patch(coerce.bool(value), (x) =>
              lay({ kind: 'Disclosure', spec: { ...s, defaultOpen: x } }),
            );
          case 'Children':
            return { tag: 'notSupported' };
          default:
            return { tag: 'unknownField' };
        }
      }
      case 'ScrollArea': {
        const s = l.spec;
        switch (field) {
          case 'FollowEnd':
            return patch(coerce.bool(value), (x) =>
              lay({ kind: 'ScrollArea', spec: { ...s, followEnd: x } }),
            );
          case 'Children':
            return { tag: 'notSupported' };
          default:
            return { tag: 'unknownField' };
        }
      }
      default:
        return { tag: 'unknownField' };
    }
  }

  if (kind.kind === 'FragmentDecl') {
    return field === 'Name'
      ? patch(coerce.string(value), (x) => ({
          kind: 'FragmentDecl',
          spec: { ...kind.spec, name: x as import('@fuaran-ui/schema').FragmentId },
        }))
      : { tag: 'unknownField' };
  }
  if (kind.kind === 'FragmentRef') {
    return field === 'Name'
      ? patch(coerce.string(value), (x) => ({
          kind: 'FragmentRef',
          spec: { ...kind.spec, name: x as import('@fuaran-ui/schema').FragmentId },
        }))
      : { tag: 'unknownField' };
  }

  // Input / Visualisation / Custom / ErrorBoundary have no field-level surface.
  return { tag: 'notSupported' };
};

// ─── UpdateProp path parser (WIRE_FORMAT.md §3.4 grammar — Phase 364) ────────
//
//   path     := segment ( "." segment )*
//   segment  := field ( "[" index "]" )?
//   field    := [A-Za-z_][A-Za-z0-9_]*
//   index    := "0" | [1-9][0-9]*
//
// Hand-rolled (no regex) to mirror the F# reference parser byte-for-byte in
// behaviour. Character classes are strict ASCII per the grammar.

interface PathSeg {
  readonly field: string;
  readonly index?: number;
}

const isFieldStart = (c: string): boolean =>
  (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || c === '_';
const isFieldChar = (c: string): boolean => isFieldStart(c) || (c >= '0' && c <= '9');
const isAsciiDigit = (c: string): boolean => c >= '0' && c <= '9';

const parseSegment = (raw: string): Result<PathSeg, string> => {
  if (raw.length === 0) return { ok: false, error: 'empty segment' };
  const bracket = raw.indexOf('[');
  const fieldPart = bracket < 0 ? raw : raw.slice(0, bracket);
  if (fieldPart.length === 0 || !isFieldStart(fieldPart[0]!) || ![...fieldPart].every(isFieldChar))
    return { ok: false, error: `segment '${raw}' is not a field name` };
  if (bracket < 0) return { ok: true, value: { field: fieldPart } };
  const indexPart = raw.slice(bracket);
  if (indexPart.length < 3 || indexPart[indexPart.length - 1] !== ']')
    return { ok: false, error: `malformed index in segment '${raw}'` };
  const digits = indexPart.slice(1, -1);
  if (digits.length === 0 || ![...digits].every(isAsciiDigit))
    return {
      ok: false,
      error: `index in segment '${raw}' must be a non-negative decimal integer`,
    };
  if (digits.length > 1 && digits[0] === '0')
    return { ok: false, error: `index in segment '${raw}' has a leading zero` };
  const n = Number.parseInt(digits, 10);
  if (!Number.isSafeInteger(n))
    return { ok: false, error: `index in segment '${raw}' is out of range` };
  return { ok: true, value: { field: fieldPart, index: n } };
};

const parsePath = (path: string): Result<readonly PathSeg[], string> => {
  if (path.trim() === '') return { ok: false, error: 'empty path' };
  const segs: PathSeg[] = [];
  for (const raw of path.split('.')) {
    const r = parseSegment(raw);
    if (!r.ok) return r;
    segs.push(r.value);
  }
  return { ok: true, value: segs };
};

// ─── UpdateProp nested dispatch — per-kind typed traversal (Phase 364) ───────
//
// Mirrors the F# `dispatchNestedUpdate` legs: DataGrid Columns[i].{Label,
// Field,Format,Width}, Chart YFields[i], Tabs TabHeaders[i].{Label,Icon,Disabled},
// Form Fields[i].{Label,Required,Help}. Closure-bearing sub-fields are never
// addressable.

type NestedOutcome =
  | { readonly tag: 'updated'; readonly kind: NodeKind<unknown> }
  | {
      readonly tag: 'fieldNotFound';
      readonly segment: string;
      readonly available: readonly string[];
    }
  | { readonly tag: 'missingIndex'; readonly listField: string; readonly count: number }
  | {
      readonly tag: 'indexOutOfRange';
      readonly listField: string;
      readonly count: number;
      readonly requested: number;
    }
  | { readonly tag: 'notSupported' }
  | { readonly tag: 'typeMismatch'; readonly detail: string };

const nestedPatch = <T>(
  r: Result<T, string>,
  build: (value: T) => NodeKind<unknown>,
): NestedOutcome =>
  r.ok ? { tag: 'updated', kind: build(r.value) } : { tag: 'typeMismatch', detail: r.error };

const replaceAt = <T>(xs: readonly T[], i: number, item: T): T[] =>
  xs.map((x, j) => (j === i ? item : x));

const updateNested = (
  segs: readonly PathSeg[],
  value: import('@fuaran-ui/schema').JsonValue,
  kind: NodeKind<unknown>,
): NestedOutcome => {
  const [head, ...rest] = segs;
  if (head === undefined) return { tag: 'notSupported' };

  if (kind.kind === 'Visualisation') {
    const v = kind.visualisation;
    if (v.kind === 'Grid') {
      const s = v.spec;
      if (head.field === 'Columns') {
        if (head.index === undefined)
          return { tag: 'missingIndex', listField: 'Columns', count: s.columns.length };
        if (head.index >= s.columns.length)
          return {
            tag: 'indexOutOfRange',
            listField: 'Columns',
            count: s.columns.length,
            requested: head.index,
          };
        const i = head.index;
        const col = s.columns[i]!;
        const rebuild = (c: (typeof s.columns)[number]): NodeKind<unknown> => ({
          kind: 'Visualisation',
          visualisation: { kind: 'Grid', spec: { ...s, columns: replaceAt(s.columns, i, c) } },
        });
        const leaf = rest.length === 1 && rest[0]!.index === undefined ? rest[0]!.field : undefined;
        if (leaf === undefined) return { tag: 'notSupported' };
        switch (leaf) {
          case 'Label':
            return nestedPatch(coerce.string(value), (x) => rebuild({ ...col, label: x }));
          case 'Format':
            return nestedPatch(coerce.cellFormat(value), (x) => rebuild({ ...col, format: x }));
          case 'Width':
            return nestedPatch(coerce.columnWidth(value), (x) => rebuild({ ...col, width: x }));
          case 'Field':
            return nestedPatch(coerce.string(value), (x) => rebuild({ ...col, field: x }));
          case 'Value':
          case 'Kind':
            // Closure-bearing — never addressable.
            return { tag: 'notSupported' };
          default:
            return {
              tag: 'fieldNotFound',
              segment: leaf,
              available: ['Label', 'Field', 'Format', 'Width'],
            };
        }
      }
      return { tag: 'fieldNotFound', segment: head.field, available: ['Columns'] };
    }
    if (v.kind === 'Chart') {
      const s = v.spec;
      if (head.field === 'YFields') {
        if (head.index === undefined)
          return { tag: 'missingIndex', listField: 'YFields', count: s.yFields.length };
        if (head.index >= s.yFields.length)
          return {
            tag: 'indexOutOfRange',
            listField: 'YFields',
            count: s.yFields.length,
            requested: head.index,
          };
        if (rest.length > 0) return { tag: 'notSupported' };
        const i = head.index;
        return nestedPatch(coerce.string(value), (x) => ({
          kind: 'Visualisation',
          visualisation: { kind: 'Chart', spec: { ...s, yFields: replaceAt(s.yFields, i, x) } },
        }));
      }
      return { tag: 'fieldNotFound', segment: head.field, available: ['YFields'] };
    }
    return { tag: 'notSupported' };
  }

  if (kind.kind === 'Layout' && kind.layout.kind === 'Tabs') {
    const s = kind.layout.spec;
    // An absent header list addresses like an empty one.
    const headers = s.tabHeaders ?? [];
    if (head.field === 'TabHeaders') {
      if (head.index === undefined)
        return { tag: 'missingIndex', listField: 'TabHeaders', count: headers.length };
      if (head.index >= headers.length)
        return {
          tag: 'indexOutOfRange',
          listField: 'TabHeaders',
          count: headers.length,
          requested: head.index,
        };
      const i = head.index;
      const hdr = headers[i]!;
      const rebuild = (h: (typeof headers)[number]): NodeKind<unknown> => ({
        kind: 'Layout',
        layout: { kind: 'Tabs', spec: { ...s, tabHeaders: replaceAt(headers, i, h) } },
      });
      const leaf = rest.length === 1 && rest[0]!.index === undefined ? rest[0]!.field : undefined;
      if (leaf === undefined) return { tag: 'notSupported' };
      switch (leaf) {
        case 'Label':
          return nestedPatch(coerce.textSource(value), (x) => rebuild({ ...hdr, label: x }));
        case 'Icon':
          return nestedPatch(coerce.iconSource(value), (x) => rebuild({ ...hdr, icon: x }));
        case 'Disabled':
          // Optional typed binding; replacing it installs the value.
          return nestedPatch(coerce.bindingBool(value), (x) => rebuild({ ...hdr, disabled: x }));
        default:
          return { tag: 'fieldNotFound', segment: leaf, available: ['Label', 'Icon', 'Disabled'] };
      }
    }
    return { tag: 'fieldNotFound', segment: head.field, available: ['TabHeaders'] };
  }

  if (kind.kind === 'Input' && kind.input.kind === 'Form') {
    const s = kind.input.spec;
    if (head.field === 'Fields') {
      if (head.index === undefined)
        return { tag: 'missingIndex', listField: 'Fields', count: s.fields.length };
      if (head.index >= s.fields.length)
        return {
          tag: 'indexOutOfRange',
          listField: 'Fields',
          count: s.fields.length,
          requested: head.index,
        };
      const i = head.index;
      const fld = s.fields[i]!;
      const rebuild = (f: (typeof s.fields)[number]): NodeKind<unknown> => ({
        kind: 'Input',
        input: { kind: 'Form', spec: { ...s, fields: replaceAt(s.fields, i, f) } },
      });
      const leaf = rest.length === 1 && rest[0]!.index === undefined ? rest[0]!.field : undefined;
      if (leaf === undefined) return { tag: 'notSupported' };
      switch (leaf) {
        case 'Label':
          return nestedPatch(coerce.textSource(value), (x) => rebuild({ ...fld, label: x }));
        case 'Required':
          return nestedPatch(coerce.bool(value), (x) => rebuild({ ...fld, required: x }));
        case 'Help':
          return nestedPatch(coerce.textSource(value), (x) => rebuild({ ...fld, help: x }));
        case 'Id':
        case 'Kind':
          // Id is the form-store key; Kind is closure-bearing. Not addressable.
          return { tag: 'notSupported' };
        default:
          return { tag: 'fieldNotFound', segment: leaf, available: ['Label', 'Required', 'Help'] };
      }
    }
    return { tag: 'fieldNotFound', segment: head.field, available: ['Fields'] };
  }

  return { tag: 'notSupported' };
};

// ─── ReplaceBinding slot dispatch ────────────────────────────────────────────

/**
 * The kind with one member of its spec record replaced. The four primitive
 * families wrap the spec one level down; the structural kinds carry it
 * directly. `Custom` and `Filters` carry no spec record, and declare no slot.
 */
const withSpecMember = (
  kind: NodeKind<unknown>,
  field: string,
  value: unknown,
): NodeKind<unknown> => {
  const set = <S extends object>(spec: S): S => ({ ...spec, [field]: value });
  switch (kind.kind) {
    case 'Layout':
      return {
        kind: 'Layout',
        layout: { ...kind.layout, spec: set(kind.layout.spec) } as LayoutKind<unknown>,
      };
    case 'Display':
      return {
        kind: 'Display',
        display: { ...kind.display, spec: set(kind.display.spec) } as DisplayKind,
      };
    case 'Input':
      return kind.input.kind === 'Filters'
        ? kind
        : {
            kind: 'Input',
            input: { ...kind.input, spec: set(kind.input.spec) } as InputKind<unknown>,
          };
    case 'Visualisation':
      return {
        kind: 'Visualisation',
        visualisation: {
          ...kind.visualisation,
          spec: set(kind.visualisation.spec),
        } as VisKind<unknown>,
      };
    case 'Custom':
      return kind;
    default:
      return { ...kind, spec: set(kind.spec) } as NodeKind<unknown>;
  }
};

/**
 * Replace the binding a slot names. The slot set is the IDL's (`BINDING_SLOTS`,
 * Phase 2329): every `Binding<…>` member of the kind, under its PascalCase slot
 * name — the one table introspection and the renderer's declared slots read,
 * so a binding member the IDL gains is replaceable on regeneration. A slot the
 * kind does not declare is `undefined` (the op's `SlotNotFound`). A multi-select
 * carries `values` and no `value` (§3.2), so it has no `Value` slot, whatever the
 * binding (§3.4, ruled 2026-12-03, Phase 2954).
 */
const replaceBinding = (
  slot: string,
  b: Binding<unknown>,
  kind: NodeKind<unknown>,
): NodeKind<unknown> | undefined => {
  if (
    slot === 'Value' &&
    kind.kind === 'Input' &&
    kind.input.kind === 'Select' &&
    kind.input.spec.multiple === true
  )
    return undefined;
  const entry = BINDING_SLOTS[idlKindName(kind)].find((s) => s.slot === slot);
  if (entry === undefined) return undefined;
  const updated = withSpecMember(kind, entry.field, b);
  if (slot === 'Src' && updated.kind === 'Display' && updated.display.kind === 'Embed') {
    const { srcDoc: _dropped, ...rest } = updated.display.spec;
    return { kind: 'Display', display: { kind: 'Embed', spec: rest } };
  }
  return updated;
};

/**
 * A `ReplaceBinding`'s `Static` value read by the slot's own decode rule (§3.4): the
 * target, holding the op's binding at that member, is decoded by this host's node
 * decoder. A refusal AT that member is the slot's (Phase 2943, `refused`); a value the
 * slot reads is written as the typed value the decoder makes of it (Phase 2955, `read`),
 * since the op carries its binding untyped (§5). `undefined` when nothing is re-read:
 * a binding other than `Static` (a default the slot cannot read is carried), or a
 * target that does not decode for a reason elsewhere.
 */
const readStatic = (
  op: Extract<TreeOp<unknown>, { kind: 'ReplaceBinding' }>,
  target: N,
  member: string,
  field: string,
): { readonly refused: string } | { readonly read: Binding<unknown> } | undefined => {
  if (op.binding.kind !== 'Static') return undefined;
  try {
    const wireOp = JSON.parse(encodeOp(op)) as { readonly binding: unknown };
    const wireNode = JSON.parse(encodeNode(target)) as { kind: Record<string, unknown> };
    wireNode.kind[member] = wireOp.binding;
    if (member === 'on') delete wireNode.kind['stateKey'];
    if (idlKindName(target.kind) === 'Embed' && member === 'src') delete wireNode.kind['srcDoc'];
    const r = decodeNode(JSON.stringify(wireNode));
    if (r.ok) {
      const read = kindSpec(r.value.kind)?.[field] as Binding<unknown> | undefined;
      return read === undefined ? undefined : { read };
    }
    const at = `$.kind.${member}`;
    const p = r.error.path;
    return p === at || p.startsWith(`${at}.`) || p.startsWith(`${at}[`)
      ? { refused: r.error.message }
      : undefined;
  } catch (e) {
    return { refused: String(e) };
  }
};

// ─── Kept members under an op (WIRE_FORMAT.md §15.8; Phase 2881, D45 q4) ─────
//
// A node's kept members are keyed by their path inside the node. An op that
// writes a declared member replaces its whole value, so the entries under it go,
// and the op's own value brings the entries its bytes carried: the op's slot
// (`KeptOp`) for a record or a kind it carries, the value itself for an
// `UpdateProp`. `EditNode` replaces the kind's entries with the new kind's.
// `PatchStyle` writes members inside the style and replaces none, so it touches
// no entry. The structural ops touch no entry of a parent: a child node holds
// its own, and no structural op rebuilds a list that holds no nodes, so no entry
// is ever re-keyed. No op names a kept member: `UpdateProp` resolves only
// declared fields. An op an author built carries the empty slot.

type Kept = readonly KeptMember[];

const startsWith = (
  path: readonly KeptPathSegment[],
  prefix: readonly KeptPathSegment[],
): boolean => path.length >= prefix.length && prefix.every((s, i) => path[i] === s);

/** The op slot's entries under `prefix`, re-rooted at it. */
const keptBelow = (prefix: readonly KeptPathSegment[], kept: Kept): Kept =>
  kept.flatMap((e) =>
    e.path.length > prefix.length && startsWith(e.path, prefix)
      ? [{ path: e.path.slice(prefix.length), value: e.value }]
      : [],
  );

/** `n` with its entries under `prefix` replaced by `brought` (re-rooted at `prefix`). */
const rekeep = (prefix: readonly KeptPathSegment[], brought: Kept, n: N): N => {
  const own = keptEntries(n.keptMembers);
  if (own.length === 0 && brought.length === 0) return n;
  const next = [
    ...own.filter((e) => !startsWith(e.path, prefix)),
    ...brought.map((e) => ({ path: [...prefix, ...e.path], value: e.value })),
  ];
  const { keptMembers: _replaced, ...rest } = n;
  return next.length === 0 ? rest : { ...rest, keptMembers: mintKept(next) };
};

const wireRow = (rows: readonly FieldRow[], field: string): FieldRow | undefined => {
  const lower = field.toLowerCase();
  return rows.find((r) => r.name.toLowerCase() === lower);
};

/**
 * The wire path inside the node of the member an `UpdateProp` path (or a
 * `ReplaceBinding` slot) writes, and that member's declared type, through the
 * declared-member table from the target's kind: `idl.json`'s own spelling, so
 * the entries under it are found exactly. `undefined` when a segment is not
 * declared there.
 */
const writtenMember = (
  kind: NodeKind<unknown>,
  segs: readonly PathSeg[],
): { readonly at: readonly KeptPathSegment[]; readonly type: IdlType } | undefined => {
  let rows: readonly FieldRow[] | undefined = (KIND_FIELDS as Record<string, readonly FieldRow[]>)[
    idlKindName(kind)
  ];
  const at: KeptPathSegment[] = ['kind'];
  for (let i = 0; i < segs.length; i += 1) {
    const seg = segs[i]!;
    const row = rows === undefined ? undefined : wireRow(rows, seg.field);
    if (row === undefined) return undefined;
    at.push(row.name);
    let type: IdlType = row.type;
    if (seg.index !== undefined) {
      if (type.$type !== 'list') return undefined;
      at.push(seg.index);
      type = type.of;
    }
    if (i === segs.length - 1) return { at, type };
    if (type.$type !== 'record') return undefined;
    rows = (RECORD_FIELDS as Record<string, readonly FieldRow[]>)[type.name];
  }
  return undefined;
};

/** `n` with its kind replaced and the written member's entries replaced by `brought`. */
const writeKind = (
  n: N,
  kind: NodeKind<unknown>,
  written: { readonly at: readonly KeptPathSegment[] } | undefined,
  brought: Kept,
): N => {
  const next = { ...n, kind };
  return written === undefined ? next : rekeep(written.at, brought, next);
};

// ─── UpdateProp reach (WIRE_FORMAT.md §3.4, Phase 2948) ──────────────────────

/** Whether a value of the type can carry a node: a node, or a list, map, record
 * field, union case field or type argument that does. */
const holdsNode = (t: IdlType, seen: Set<string>): boolean => {
  switch (t.$type) {
    case 'node':
      return true;
    case 'list':
      return holdsNode(t.of, seen);
    case 'map':
      return holdsNode(t.values, seen);
    case 'record': {
      if (seen.has(t.name)) return false;
      seen.add(t.name);
      const rows = (RECORD_FIELDS as Record<string, readonly FieldRow[]>)[t.name] ?? [];
      return wireRows(rows).some((f) => holdsNode(f.type, seen));
    }
    case 'union': {
      if (t.args.some((a) => holdsNode(a, seen))) return true;
      if (seen.has(t.name)) return false;
      seen.add(t.name);
      const cases = (UNION_CASES as Record<string, Record<string, readonly FieldRow[]>>)[t.name];
      return Object.values(cases ?? {}).some((rows) =>
        wireRows(rows).some((f) => holdsNode(f.type, seen)),
      );
    }
    default:
      return false;
  }
};

/**
 * The row of the member a top-level `UpdateProp` path names by its PascalCase
 * field name, reached or not. A refusal at a declared member is
 * `PathNotSupportedYet`, and at any other name `FieldNotFound` (ruled Phase 2950).
 */
const declaredMember = (kind: NodeKind<unknown>, path: string): FieldRow | undefined =>
  ((KIND_FIELDS as Record<string, readonly FieldRow[]>)[idlKindName(kind)] ?? []).find(
    (r) => r.name.charAt(0).toUpperCase() + r.name.slice(1) === path,
  );

/**
 * The row of the member a top-level `UpdateProp` path names, when §3.4's rule
 * reaches it: every member the kind declares, named by its PascalCase field
 * name, except a closure-typed member and one that holds a node. Derived from
 * the generated table, never listed, so a member a later revision declares is
 * reached as soon as it is declared.
 */
const reachedMember = (kind: NodeKind<unknown>, path: string): FieldRow | undefined => {
  const row = declaredMember(kind, path);
  return row !== undefined &&
    row.opt !== 'hostOnly' &&
    row.type.$type !== 'fn' &&
    !holdsNode(row.type, new Set())
    ? row
    : undefined;
};

const isBindingType = (t: IdlType): boolean => t.$type === 'union' && t.name === 'Binding';

/**
 * Write a reached member the per-kind dispatch does not name. The node, holding
 * the op's value at the member (`null` clears it), is encoded and decoded by this
 * host's node decoder, and the decoded kind is the result: the value is read by
 * the member's own decode rule and an omitted default dropped, so the tree holds
 * only what a decode could have produced.
 */
const writeReached = (row: FieldRow, value: unknown, target: N): UpdateOutcome => {
  try {
    const wireNode = JSON.parse(encodeNode(target)) as { kind: Record<string, unknown> };
    if (value === null) delete wireNode.kind[row.name];
    else {
      wireNode.kind[row.name] = value;
      if (idlKindName(target.kind) === 'Embed' && row.name === 'srcDoc')
        delete wireNode.kind['src'];
    }
    const r = decodeNode(JSON.stringify(wireNode));
    if (r.ok) {
      // Phase 3341 (D118) — preserve untouched in-process typed actions on Button
      // (`onClick` when writing `menu`/other fields, `menu` when writing `onClick`/other fields).
      if (
        target.kind.kind === 'Input' &&
        target.kind.input.kind === 'Button' &&
        r.value.kind.kind === 'Input' &&
        r.value.kind.input.kind === 'Button'
      ) {
        const prev = target.kind.input.spec;
        const next = r.value.kind.input.spec;
        const merged = {
          ...next,
          ...(row.name !== 'onClick' && prev.onClick !== undefined
            ? { onClick: prev.onClick }
            : {}),
          ...(row.name !== 'menu' && prev.menu !== undefined && prev.menu.length > 0
            ? { menu: prev.menu }
            : {}),
        };
        return updated({ kind: 'Input', input: { kind: 'Button', spec: merged } });
      }
      return updated(r.value.kind);
    }
    return r.error.code === 'LIMIT_EXCEEDED'
      ? { tag: 'overLimit', detail: r.error.message }
      : typeMismatch(r.error.message);
  } catch (e) {
    return typeMismatch(String(e));
  }
};

/**
 * `UpdateProp` at a binding-typed member, as the `ReplaceBinding` naming the
 * member as its slot (§3.4): the value is read as the decoder reads that member,
 * a binding object as itself and any other value as a `Static`.
 */
const asReplaceBinding = (
  target: NodeId,
  slot: string,
  value: unknown,
): Result<TreeOp<unknown>, string> => {
  const tag =
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)['$type']
      : undefined;
  const binding =
    typeof tag === 'string' && tag in (UNION_CASES as Record<string, object>)['Binding']!
      ? value
      : { $type: 'Static', value };
  const r = decodeOp(JSON.stringify({ $type: 'ReplaceBinding', binding, slot, target }));
  return r.ok ? r : { ok: false, error: r.error.message };
};

// ─── Single-op apply ─────────────────────────────────────────────────────────

const applyOne = (
  op: TreeOp<unknown>,
  root: N,
  telem: OpApplyTelemetryRecord[],
  kept: Kept = [],
): R => {
  switch (op.kind) {
    case 'EditNode': {
      const brought = keptBelow(['newKind'], kept);
      const updatedTree = mapNode(
        op.target,
        (n) => rekeep(['kind'], brought, { ...n, kind: op.newKind }),
        root,
      );
      if (updatedTree === undefined)
        return fail('NodeNotFound', `Node '${op.target}' not found in tree.`);
      telem.push({ op: 'EditNode', targetId: op.target });
      return ok(updatedTree);
    }
    case 'UpdateProp': {
      const parsed = parsePath(op.path);
      if (!parsed.ok)
        return fail('PathInvalid', `Path '${op.path}' is structurally invalid: ${parsed.error}.`);
      const targetNode = findNode(root, op.target);
      if (targetNode === undefined)
        return fail('NodeNotFound', `Node '${op.target}' not found in tree.`);
      const segs = parsed.value;
      // The written member's entries go, and the value brings its own (§15.8).
      const written = writtenMember(targetNode.kind, segs);
      const brought = written === undefined ? [] : keptInValue(written.type, op.value);
      const finish = (kind: NodeKind<unknown>): R => {
        const newTree = mapNode(op.target, (n) => writeKind(n, kind, written, brought), root);
        if (newTree === undefined)
          return fail('NodeNotFound', `Node '${op.target}' not found in tree.`);
        telem.push({ op: 'UpdateProp', targetId: op.target });
        return ok(newTree);
      };
      if (segs.length === 1 && segs[0]!.index === undefined) {
        // Top-level path — the per-kind field dispatch answers first; a member
        // it does not name is reached by §3.4's derived rule.
        let outcome = updateField(op.path, op.value, targetNode.kind);
        const row =
          outcome.tag === 'unknownField' || outcome.tag === 'notSupported'
            ? reachedMember(targetNode.kind, op.path)
            : undefined;
        if (row !== undefined && isBindingType(row.type) && op.value !== null) {
          const rb = asReplaceBinding(op.target, op.path, op.value);
          if (!rb.ok)
            return fail(
              'KindMismatch',
              `UpdateProp value for '${op.path}' on node '${op.target}' does not match the field's expected type: ${rb.error}`,
            );
          const applied = applyOne(rb.value, root, []);
          if (applied.ok) telem.push({ op: 'UpdateProp', targetId: op.target });
          else if (applied.error.code === 'SlotNotFound')
            return fail(
              'FieldNotFound',
              `Field '${op.path}' not found on node '${op.target}': ${applied.error.message}`,
            );
          return applied;
        }
        if (row !== undefined) outcome = writeReached(row, op.value, targetNode);
        else if (outcome.tag === 'unknownField' || outcome.tag === 'notSupported')
          // Refused: a declared member the rule does not reach (a closure, or one
          // that holds a node) is PathNotSupportedYet, an undeclared name FieldNotFound.
          outcome = {
            tag:
              declaredMember(targetNode.kind, op.path) === undefined
                ? 'unknownField'
                : 'notSupported',
          };
        switch (outcome.tag) {
          case 'updated':
            return finish(outcome.kind);
          case 'unknownField':
            return fail('FieldNotFound', `Field '${op.path}' not found on node '${op.target}'.`);
          case 'notSupported':
            return fail(
              'PathNotSupportedYet',
              `Path '${op.path}' on node '${op.target}' is not yet supported by the apply engine.`,
            );
          case 'typeMismatch':
            return fail(
              'KindMismatch',
              `UpdateProp value for '${op.path}' on node '${op.target}' does not match the field's expected type: ${outcome.detail}`,
            );
          case 'overLimit':
            return fail(
              'LimitExceeded',
              `UpdateProp value for '${op.path}' on node '${op.target}' is past a wire limit: ${outcome.detail}`,
            );
        }
        break;
      }
      // Nested path (Phase 364) — the per-kind typed traversal.
      const outcome = updateNested(segs, op.value, targetNode.kind);
      switch (outcome.tag) {
        case 'updated':
          return finish(outcome.kind);
        case 'missingIndex':
          return fail(
            'PathInvalid',
            `Field '${outcome.listField}' on node '${op.target}' is a list — address an element with a 0-based index (the list has ${outcome.count} element(s)).`,
          );
        case 'indexOutOfRange':
          return fail(
            'PositionOutOfRange',
            `Index ${outcome.requested} is out of range for '${outcome.listField}' on node '${op.target}' (${
              outcome.count === 0 ? 'the list is empty' : `valid: 0..${outcome.count - 1}`
            }).`,
          );
        case 'fieldNotFound':
          return fail(
            'FieldNotFound',
            `Field '${outcome.segment}' (in path '${op.path}') not found on node '${op.target}'. Available at this segment: ${outcome.available.join(', ')}.`,
          );
        case 'notSupported':
          return fail(
            'PathNotSupportedYet',
            `Path '${op.path}' on node '${op.target}' is not yet supported by the apply engine.`,
          );
        case 'typeMismatch':
          return fail(
            'KindMismatch',
            `UpdateProp value for '${op.path}' on node '${op.target}' does not match the field's expected type: ${outcome.detail}`,
          );
      }
      break;
    }
    case 'ReplaceBinding': {
      const targetNode = findNode(root, op.target);
      if (targetNode === undefined)
        return fail('NodeNotFound', `Node '${op.target}' not found in tree.`);
      // The slot reads the binding's default by its own decode rule (§3.4, Phase 2926).
      const written = writtenMember(targetNode.kind, [{ field: op.slot }]);
      const read = written === undefined ? op.binding : readBindingAt(written.type, op.binding);
      const replaced = replaceBinding(op.slot, read, targetNode.kind);
      if (replaced === undefined)
        return fail('SlotNotFound', `Binding slot '${op.slot}' not found on node '${op.target}'.`);
      // A `Static` value is read by the slot's own decode rule too (Phase 2955).
      const field = BINDING_SLOTS[idlKindName(targetNode.kind)].find((s) => s.slot === op.slot);
      const reread =
        written === undefined || field === undefined
          ? undefined
          : readStatic(op, targetNode, written.at[1] as string, field.field);
      if (reread !== undefined && 'refused' in reread)
        return fail(
          'KindMismatch',
          `Binding inner value does not match ${idlKindName(targetNode.kind)}.${op.slot} expected type: ${reread.refused}`,
        );
      const newKind =
        reread === undefined
          ? replaced
          : (replaceBinding(op.slot, reread.read, targetNode.kind) ?? replaced);
      const brought = keptBelow(['binding'], kept);
      const newTree = mapNode(op.target, (n) => writeKind(n, newKind, written, brought), root);
      if (newTree === undefined)
        return fail('NodeNotFound', `Node '${op.target}' not found in tree.`);
      telem.push({ op: 'ReplaceBinding', targetId: op.target });
      return ok(newTree);
    }
    case 'UpdateStyle': {
      const brought = keptBelow(['style'], kept);
      const newTree = mapNode(
        op.target,
        (n) => rekeep(['style'], brought, { ...n, style: op.style as SemanticStyle }),
        root,
      );
      if (newTree === undefined)
        return fail('NodeNotFound', `Node '${op.target}' not found in tree.`);
      telem.push({ op: 'UpdateStyle', targetId: op.target });
      return ok(newTree);
    }
    case 'PatchStyle': {
      // Phase 2291 — a patch over the node's CURRENT style: every field the
      // delta sets replaces the node's, every other field is carried through.
      // No normalisation beyond UpdateStyle's: the style slot is always present
      // in this model, and an all-default result encodes as the absent slot.
      const newTree = mapNode(
        op.target,
        (n) => ({ ...n, style: { ...n.style, ...op.style } }),
        root,
      );
      if (newTree === undefined)
        return fail('NodeNotFound', `Node '${op.target}' not found in tree.`);
      telem.push({ op: 'PatchStyle', targetId: op.target });
      return ok(newTree);
    }
    case 'UpdateState': {
      const newTree = mapNode(
        op.target,
        (n) =>
          rekeep(['state'], keptBelow(['state'], kept), {
            ...n,
            state: op.state as StateBehaviour<unknown>,
          }),
        root,
      );
      if (newTree === undefined)
        return fail('NodeNotFound', `Node '${op.target}' not found in tree.`);
      telem.push({ op: 'UpdateState', targetId: op.target });
      return ok(newTree);
    }
    case 'UpdateAccessibility': {
      // Phase 2527 — the whole record replaces the trait, and a record setting
      // no member is the absent slot, which is how the trait is removed.
      const empty = Object.values(op.accessibility).every((member) => member === undefined);
      const newTree = mapNode(
        op.target,
        (n) => {
          const { accessibility: _replaced, ...rest } = n;
          return empty
            ? rekeep(['accessibility'], [], rest)
            : rekeep(['accessibility'], keptBelow(['accessibility'], kept), {
                ...rest,
                accessibility: op.accessibility,
              });
        },
        root,
      );
      if (newTree === undefined)
        return fail('NodeNotFound', `Node '${op.target}' not found in tree.`);
      telem.push({ op: 'UpdateAccessibility', targetId: op.target });
      return ok(newTree);
    }
    case 'UpdateTooltip': {
      // Phase 2527 — an absent `tooltip` clears the trait.
      const newTree = mapNode(
        op.target,
        (n) => {
          const { tooltip: _replaced, ...rest } = n;
          return op.tooltip === undefined
            ? rekeep(['tooltip'], [], rest)
            : rekeep(['tooltip'], keptBelow(['tooltip'], kept), { ...rest, tooltip: op.tooltip });
        },
        root,
      );
      if (newTree === undefined)
        return fail('NodeNotFound', `Node '${op.target}' not found in tree.`);
      telem.push({ op: 'UpdateTooltip', targetId: op.target });
      return ok(newTree);
    }
    case 'AppendText': {
      // Phase 2537 — append delta to a literal Text or Markdown node; every other
      // kind or non-literal text source is refused with KindMismatch.
      const targetNode = findNode(root, op.target);
      if (targetNode === undefined)
        return fail('NodeNotFound', `Node '${op.target}' not found in tree.`);
      if (targetNode.kind.kind === 'Display' && targetNode.kind.display.kind === 'Text') {
        const spec = targetNode.kind.display.spec;
        if (spec.text.kind !== 'Literal')
          return fail(
            'KindMismatch',
            `AppendText on node '${op.target}' (Text): target Text node does not carry a Literal text source.`,
          );
        const nextText = { kind: 'Literal' as const, value: spec.text.value + op.delta };
        const newTree = mapNode(
          op.target,
          (n) => ({
            ...n,
            kind: { kind: 'Display', display: { kind: 'Text', spec: { ...spec, text: nextText } } },
          }),
          root,
        )!;
        telem.push({ op: 'AppendText', targetId: op.target });
        return ok(newTree);
      }
      if (targetNode.kind.kind === 'Display' && targetNode.kind.display.kind === 'Markdown') {
        const spec = targetNode.kind.display.spec;
        if (spec.text.kind !== 'Literal')
          return fail(
            'KindMismatch',
            `AppendText on node '${op.target}' (Markdown): target Markdown node does not carry a Literal text source.`,
          );
        const nextText = { kind: 'Literal' as const, value: spec.text.value + op.delta };
        const newTree = mapNode(
          op.target,
          (n) => ({
            ...n,
            kind: {
              kind: 'Display',
              display: { kind: 'Markdown', spec: { ...spec, text: nextText } },
            },
          }),
          root,
        )!;
        telem.push({ op: 'AppendText', targetId: op.target });
        return ok(newTree);
      }
      return fail(
        'KindMismatch',
        `AppendText on node '${op.target}' (${targetNode.kind.kind}): AppendText targets only Text and Markdown nodes.`,
      );
    }
    case 'InsertChild': {
      const parent = findNode(root, op.parentId);
      if (parent === undefined)
        return fail('ParentNotFound', `Parent node '${op.parentId}' not found in tree.`);
      const children = layoutChildren(parent);
      if (children === undefined)
        return fail(
          'ChildlessKind',
          `Node '${op.parentId}' (kind=${parent.kind.kind}) has no children field — only Layout kinds accept structural child ops.`,
        );
      const existing = new Set(allNodeIds(root));
      const duplicate = allNodeIds(op.child).find((id) => existing.has(id));
      if (duplicate !== undefined)
        return fail(
          'DuplicateNodeId',
          `NodeId '${duplicate}' is already present in the tree; ids must be unique.`,
        );
      // 0.4.0: InsertChild APPENDS. Placing a node anywhere else is
      // Batch [InsertChild, ReorderChildren] — order is stated by naming ids.
      const newChildren = [...children, op.child];
      const newTree = mapNode(op.parentId, (n) => withLayoutChildren(n, newChildren), root);
      if (newTree === undefined)
        return fail('ParentNotFound', `Parent node '${op.parentId}' not found in tree.`);
      telem.push({ op: 'InsertChild', targetId: op.parentId });
      return ok(newTree);
    }
    case 'RemoveNode': {
      if (idOf(root) === op.target) return fail('KindMismatch', 'Cannot RemoveNode the root.');
      const parent = findLayoutParent(op.target, root);
      if (parent === undefined)
        return fail('NodeNotFound', `Node '${op.target}' not found in tree.`);
      const children = layoutChildren(parent)!;
      const newTree = mapNode(
        idOf(parent),
        (n) =>
          withLayoutChildren(
            n,
            children.filter((c) => idOf(c) !== op.target),
          ),
        root,
      );
      if (newTree === undefined)
        return fail('ParentNotFound', `Parent node '${idOf(parent)}' not found in tree.`);
      telem.push({ op: 'RemoveNode', targetId: op.target });
      return ok(newTree);
    }
    case 'MoveNode': {
      if (op.target === op.newParentId)
        return fail('KindMismatch', 'Cannot move a node into itself.');
      if (isAncestor(op.target, op.newParentId, root))
        return fail(
          'KindMismatch',
          'Cannot move a node into its own descendant (would create a cycle).',
        );
      const moving = findNode(root, op.target);
      if (moving === undefined)
        return fail('NodeNotFound', `Node '${op.target}' not found in tree.`);
      const newParent = findNode(root, op.newParentId);
      if (newParent === undefined)
        return fail('ParentNotFound', `Parent node '${op.newParentId}' not found in tree.`);
      if (layoutChildren(newParent) === undefined)
        return fail(
          'ChildlessKind',
          `Node '${op.newParentId}' (kind=${newParent.kind.kind}) has no children field.`,
        );
      const afterRemove = applyOne({ kind: 'RemoveNode', target: op.target }, root, []);
      if (!afterRemove.ok) return afterRemove;
      const inserted = applyOne(
        { kind: 'InsertChild', parentId: op.newParentId, child: moving },
        afterRemove.value,
        [],
      );
      if (!inserted.ok) return inserted;
      telem.push({ op: 'MoveNode', targetId: op.target });
      return ok(inserted.value);
    }
    case 'ReorderChildren': {
      const parent = findNode(root, op.parentId);
      if (parent === undefined)
        return fail('ParentNotFound', `Parent node '${op.parentId}' not found in tree.`);
      const children = layoutChildren(parent);
      if (children === undefined)
        return fail(
          'ChildlessKind',
          `Node '${op.parentId}' (kind=${parent.kind.kind}) has no children field.`,
        );
      const currentIds = children.map(idOf);
      const sortedCurrent = [...currentIds].sort();
      const sortedNew = [...op.newOrder].map((x) => x as string).sort();
      if (
        sortedCurrent.length !== sortedNew.length ||
        sortedCurrent.some((id, i) => id !== sortedNew[i])
      )
        return fail(
          'OrderingMismatch',
          `ReorderChildren for '${op.parentId}' did not list exactly the current child ids.`,
        );
      const byId = new Map(children.map((c) => [idOf(c), c]));
      const reordered = op.newOrder
        .map((id) => byId.get(id as string)!)
        .filter((c): c is N => c !== undefined);
      const newTree = mapNode(op.parentId, (n) => withLayoutChildren(n, reordered), root);
      if (newTree === undefined)
        return fail('ParentNotFound', `Parent node '${op.parentId}' not found in tree.`);
      telem.push({ op: 'ReorderChildren', targetId: op.parentId });
      return ok(newTree);
    }
    case 'ReplaceRoot':
      // The whole-tree swap: the only op that legally changes the root node id.
      return ok(op.node);
    case 'Batch': {
      let state = root;
      for (let i = 0; i < op.ops.length; i += 1) {
        const r = applyOne(op.ops[i]!, state, telem, keptBelow(['ops', i], kept));
        if (!r.ok) {
          // All-or-nothing: discard partial state + telemetry, surface the failure.
          return {
            ok: false,
            error: {
              code: 'BatchAborted',
              message: `Batch aborted at inner op #${i}: ${r.error.message}`,
              batchIndex: i,
            },
          };
        }
        state = r.value;
      }
      return ok(state);
    }
  }
  // Unreachable — every TreeOp case returns above.
  return fail('KindMismatch', 'unreachable apply branch');
};

// ─── Apply-time §21 limits ───────────────────────────────────────────────────
//
// The decoder bounds what ARRIVES; nothing bounded what an apply PRODUCES. A
// tree assembled op by op (a progressive stream of small frames, a replay, an
// in-page debug `apply`) can grow past `MAX_NODE_DEPTH` or `MAX_NODES` without
// any single op looking unusual, and the result is a tree this host holds
// happily and no host can decode, this one included on the next round trip.
// Checking here makes the refusal attributable: it names the op that crossed
// the line, at the moment it crossed it, as an ordinary `ApplyError`.
//
// The rule is the one every op-applying host enforces (Phase 2141), with the
// decoder's own limits: depth counts the root as 1 and a tree may be exactly
// `MAX_NODE_DEPTH` deep; a tree may hold exactly `MAX_NODES` nodes.

/**
 * The subtree roots `op` puts INTO the tree, in the order it names them: an
 * inserted child, a replacement root, the nodes a new kind holds (an
 * `EditNode`), a new `state` block's `onLoading` / `onEmpty` alternatives (an
 * `UpdateState`), and a `Batch`'s members' insertions.
 *
 * NODES, not ids: a payload whose ids repeat has fewer ids than nodes, so an id
 * set cannot say whether the op adds to the tree.
 */
export const insertedNodes = (op: TreeOp<unknown>): readonly N[] => {
  switch (op.kind) {
    case 'InsertChild':
      return [op.child];
    case 'ReplaceRoot':
      return [op.node];
    case 'EditNode':
      // Every node the new kind holds, through every position a kind can hold
      // one in. The carrier has no `state` or `fallback`: those are not the
      // op's to put in, the edited node keeps its own.
      return children({ id: op.target, kind: op.newKind, state: {} } as N, Reach.all);
    case 'UpdateState':
      return [op.state.onLoading, op.state.onEmpty].filter((n): n is N => n !== undefined);
    case 'Batch':
      return op.ops.flatMap(insertedNodes);
    case 'UpdateProp':
    case 'ReplaceBinding':
    case 'UpdateStyle':
    case 'PatchStyle':
    case 'UpdateAccessibility':
    case 'UpdateTooltip':
    case 'AppendText':
    case 'RemoveNode':
    case 'MoveNode':
    case 'ReorderChildren':
      return [];
  }
};

/**
 * True when `op` can increase the tree's depth or node count, and therefore
 * when its result is checked.
 *
 * DERIVED FROM WHAT THE OP PUTS IN (`insertedNodes`), not from a hand list:
 * `InsertChild`, `ReplaceRoot`, an `EditNode` whose new kind holds nodes and an
 * `UpdateState` attaching `onLoading` / `onEmpty` all carry subtrees in.
 *
 * `MoveNode` puts nothing in, so the count cannot change, but it IS checked,
 * for depth: relocating a subtree under a deep leaf stacks two depths that each
 * passed. A root over two branches each half the limit deep is legal, and
 * moving one branch under the other's leaf nests past `MAX_NODE_DEPTH`.
 *
 * Everything else cannot grow the tree: `UpdateProp`, `ReplaceBinding`,
 * `UpdateStyle`, `PatchStyle`, `UpdateAccessibility` and `UpdateTooltip` carry no
 * node (`UpdateProp` refuses every
 * node-valued field), `RemoveNode` shrinks, and `ReorderChildren` permutes
 * children in place.
 */
const opCanGrow = (op: TreeOp<unknown>): boolean => {
  switch (op.kind) {
    case 'MoveNode':
      return true;
    case 'Batch':
      return op.ops.some(opCanGrow);
    default:
      return insertedNodes(op).length > 0;
  }
};

/**
 * The first §21 tree limit `tree` breaches, or `undefined` when it is within
 * both.
 *
 * Walks EVERY position a node holds another in (`Reach.all`): a node in a
 * `Switch` case, an `ErrorBoundary` arm, a `state` alternative, an envelope
 * `fallback` or a slot argument is a node the decoder counts, so this bound
 * counts it too. Iterative, so a hand-built tree of any depth cannot overflow
 * the call stack, and it stops at the first breach, so a hostile tree costs no
 * more than the limit to refuse.
 */
const treeLimitBreach = (tree: N): string | undefined => {
  const stack: [N, number][] = [[tree, 1]];
  let count = 0;
  while (stack.length > 0) {
    const [node, depth] = stack.pop()!;
    if (depth > MAX_NODE_DEPTH)
      return `Applying this op would nest nodes more than ${MAX_NODE_DEPTH} levels deep, past the wire limit MAX_NODE_DEPTH = ${MAX_NODE_DEPTH} (WIRE_FORMAT §21). Flatten the nesting, or split the emission across trees.`;
    count += 1;
    if (count > MAX_NODES)
      return `Applying this op would produce a tree of more than ${MAX_NODES} nodes, past the wire limit MAX_NODES = ${MAX_NODES} (WIRE_FORMAT §21). Split the emission across trees.`;
    for (const c of children(node, Reach.all)) stack.push([c, depth + 1]);
  }
  return undefined;
};

// ─── Apply-time id uniqueness (WIRE_FORMAT §8.1) ─────────────────────────────
//
// Every op addresses its target by id alone, so a tree that holds one id twice
// makes every later id-addressed op ambiguous. The decoder accepts a repeated
// id, and an apply could BUILD one from parts that each decoded cleanly: a
// `ReplaceRoot` whose payload repeats an id, an `EditNode` or `UpdateState`
// whose new nodes collide with the rest of the tree, an `InsertChild` whose
// subtree repeats one (Phase 2172).
//
// The check reads the RESULT and charges the op only for the ids it installed
// (`insertedNodes`), over the same `Reach.all` surface every other id check
// here walks. That is what lets an `EditNode` restate the children it replaces
// and an `UpdateState` replace an alternative with one of the same id: the old
// node leaves as the new one arrives. A duplicate already present before the
// op is not the op's to refuse - the decoder admits such a tree, and refusing
// every later edit to it would strand a document the op did not break, the
// posture the limits guard takes toward a tree already over a limit.
//
// Cost: one walk of the result to count ids and one of the installed subtrees,
// paid only by an op that installs nodes. This host keeps no id index, so the
// rest of the tree must be walked to know what an installed id could collide
// with.

/** The first id `op` installed that `tree` holds more than once, or `undefined`. */
const installedDuplicate = (op: TreeOp<unknown>, tree: N): string | undefined => {
  const installed = insertedNodes(op);
  if (installed.length === 0) return undefined;
  const counts = new Map<string, number>();
  for (const id of allNodeIds(tree)) counts.set(id, (counts.get(id) ?? 0) + 1);
  for (const n of installed) {
    const repeated = allNodeIds(n).find((id) => (counts.get(id) ?? 0) > 1);
    if (repeated !== undefined) return repeated;
  }
  return undefined;
};

// ─── Public entry ────────────────────────────────────────────────────────────

/**
 * Apply a single tree-op against `tree`, returning either the updated tree plus
 * emitted telemetry, or a structured `ApplyError`. Fold this across an op list
 * to apply many; wrap in `TreeOp.Batch` for atomic all-or-nothing application.
 *
 * An op that can grow the tree is checked on its RESULT against the §21 tree
 * limits and refused with `LimitExceeded` past either; the input tree is
 * returned untouched, as on every other refusal. An op that installs nodes is
 * then checked on its RESULT for an installed id held twice and refused with
 * `DuplicateNodeId` (WIRE_FORMAT §8.1). A `Batch` is checked once, on the
 * result of the whole batch.
 */
export const apply = <TMsg>(tree: Node<TMsg>, op: TreeOp<TMsg>): ApplyResult<TMsg> =>
  applyWith(tree, op, []);

const applyWith = <TMsg>(tree: Node<TMsg>, op: TreeOp<TMsg>, kept: Kept): ApplyResult<TMsg> => {
  const telem: OpApplyTelemetryRecord[] = [];
  const r = applyOne(op as TreeOp<unknown>, tree as N, telem, kept);
  if (!r.ok) return r;
  if (opCanGrow(op as TreeOp<unknown>)) {
    const breach = treeLimitBreach(r.value);
    if (breach !== undefined)
      return { ok: false, error: { code: 'LimitExceeded', message: breach } };
  }
  // After the limits: an op breaching both reports `LimitExceeded` (the
  // limitsApply corpus pins that order).
  const duplicate = installedDuplicate(op as TreeOp<unknown>, r.value);
  if (duplicate !== undefined)
    return {
      ok: false,
      error: {
        code: 'DuplicateNodeId',
        message: `NodeId '${duplicate}' is already present in the tree; ids must be unique.`,
      },
    };
  return { ok: true, value: { newTree: r.value as Node<TMsg>, emittedTelemetry: telem } };
};

/**
 * `apply` for a decoded op carried with its own kept members (WIRE_FORMAT.md
 * §15.8, Phase 2881): the members an op's value brings (a new kind's, a record's
 * it writes) land in the node's slot, under the member the op writes. `apply`
 * is this with the empty op slot.
 */
export const applyKept = <TMsg>(tree: Node<TMsg>, k: KeptOp<TMsg>): ApplyResult<TMsg> =>
  applyWith(tree, k.op, keptEntries(k.keptMembers));
