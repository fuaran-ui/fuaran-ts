// ============================================================================
//  @fuaran-ui/ops — TreeOp tagged union.
//
//  Port of the F# `Fuaran.UI.Ops.Types.TreeOp<'Msg>` DU — the atomic tree-edit
//  vocabulary the apply engine consumes and the canonical codec serialises.
//  Each case's in-memory `kind` literal is the F# case name verbatim and maps
//  1:1 to the wire `$type` discriminator (WIRE_FORMAT.md §3.4).
//
//  `ReplaceBinding` carries a `Binding<unknown>` — on the wire the binding's
//  typed payload is opaque (the encoder erases it to "<opaque>" / "<closure>"),
//  so the storage-shape decode yields `Binding<unknown>`; the apply engine
//  re-casts it against the target slot's expected type.
// ============================================================================

import type {
  Accessibility,
  Binding,
  Emphasis,
  FontVoice,
  Node,
  NodeId,
  NodeKind,
  SemanticStyle,
  StateBehaviour,
  StyleRole,
  StyleWeight,
  TextDirection,
  TextSource,
  ToneVariant,
  JsonValue,
  KeptMember,
  KeptMembers,
  KeptPathSegment,
} from '@fuaran-ui/schema';

/**
 * Phase 2291 — the field-level style edit's payload (WIRE_FORMAT.md §3.4,
 * `PatchStyle`). The six `SemanticStyle` members, each optional: an ABSENT
 * member leaves the node's field as it is, a PRESENT one sets it — a default
 * token included. So unlike `SemanticStyle` there is no omit-when-default
 * rule: `{ tone: 'Default' }` is a real edit. A delta naming no field is not
 * an edit and is refused at decode.
 */
export interface StyleDelta {
  readonly direction?: TextDirection;
  readonly emphasis?: Emphasis;
  readonly role?: StyleRole;
  readonly tone?: ToneVariant;
  readonly voice?: FontVoice;
  readonly weight?: StyleWeight;
}

export type TreeOp<TMsg> =
  | { readonly kind: 'EditNode'; readonly target: NodeId; readonly newKind: NodeKind<TMsg> }
  | {
      readonly kind: 'UpdateProp';
      readonly target: NodeId;
      readonly path: string;
      readonly value: JsonValue;
    }
  | {
      readonly kind: 'ReplaceBinding';
      readonly target: NodeId;
      readonly slot: string;
      readonly binding: Binding<unknown>;
    }
  | { readonly kind: 'UpdateStyle'; readonly target: NodeId; readonly style: SemanticStyle }
  | { readonly kind: 'PatchStyle'; readonly target: NodeId; readonly style: StyleDelta }
  | { readonly kind: 'UpdateState'; readonly target: NodeId; readonly state: StateBehaviour<TMsg> }
  // Phase 2527 — the trait edits. The whole record replaces the trait, and a
  // record setting no member removes it; an absent `tooltip` clears the tooltip.
  | {
      readonly kind: 'UpdateAccessibility';
      readonly target: NodeId;
      readonly accessibility: Accessibility;
    }
  | { readonly kind: 'UpdateTooltip'; readonly target: NodeId; readonly tooltip?: TextSource }
  | {
      readonly kind: 'InsertChild';
      readonly parentId: NodeId;
      readonly child: Node<TMsg>;
    }
  | { readonly kind: 'RemoveNode'; readonly target: NodeId }
  | {
      readonly kind: 'MoveNode';
      readonly target: NodeId;
      readonly newParentId: NodeId;
    }
  | {
      readonly kind: 'ReorderChildren';
      readonly parentId: NodeId;
      readonly newOrder: readonly NodeId[];
    }
  | { readonly kind: 'ReplaceRoot'; readonly node: Node<TMsg> }
  | { readonly kind: 'Batch'; readonly ops: readonly TreeOp<TMsg>[] };

// ─── The decoded op's kept members (WIRE_FORMAT.md §15.8; Phase 2881) ────────
//
// `TreeOp` keeps its shape (the reference's D46.2): a decoded op's own kept
// members — those of its own object, and of a value it carries that has no node
// around it (`EditNode`'s new kind, `UpdateAccessibility`'s record) — ride
// beside it in a `KeptOp`, filled only by `decodeOpKept`, written by
// `encodeOpKept`, applied by `applyKept`. A node the op carries holds its own in
// its own slot. The existing entry points carry an empty op slot.

/** A decoded `TreeOp` and its own kept members. */
export interface KeptOp<TMsg> {
  readonly op: TreeOp<TMsg>;
  readonly keptMembers: KeptMembers;
}

const compareSegment = (a: KeptPathSegment, b: KeptPathSegment): number => {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const x = String(a);
  const y = String(b);
  return x < y ? -1 : x > y ? 1 : 0;
};

const comparePath = (a: readonly KeptPathSegment[], b: readonly KeptPathSegment[]): number => {
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
    const c = compareSegment(a[i]!, b[i]!);
    if (c !== 0) return c;
  }
  return a.length - b.length;
};

/**
 * A slot over `entries`, in canonical path order. Package-internal: the decoder
 * and the apply engine are the only producers, and the index does not export it.
 */
export const mintKept = (entries: readonly KeptMember[]): KeptMembers =>
  Object.freeze({
    entries: Object.freeze([...entries].sort((a, b) => comparePath(a.path, b.path))),
  }) as unknown as KeptMembers;

/** The empty slot. */
export const EMPTY_KEPT: KeptMembers = mintKept([]);

/** The entries of a slot; an absent slot is the empty one. */
export const keptEntries = (k: KeptMembers | undefined): readonly KeptMember[] =>
  k === undefined ? [] : k.entries;

/** `op` with the empty slot: an authored op keeps nothing. */
export const keptOp = <TMsg>(op: TreeOp<TMsg>): KeptOp<TMsg> => ({ op, keptMembers: EMPTY_KEPT });
