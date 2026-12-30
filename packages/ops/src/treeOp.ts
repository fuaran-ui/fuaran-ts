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

import {
  KIND_FIELDS,
  NODE_FIELDS,
  OP_FIELDS,
  RECORD_FIELDS,
  UNION_CASES,
  type FieldRow,
  type IdlType,
} from '@fuaran-ui/schema';
import type {
  Accessibility,
  Appearance,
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
  SurfaceRole,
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
 * `PatchStyle`). The eight `SemanticStyle` members (six prior + `appearance`
 * and `surface` from Phase 3158), each optional: an ABSENT member leaves the
 * node's field as it is, a PRESENT one sets it — a default token included. So
 * unlike `SemanticStyle` there is no omit-when-default rule: `{ tone: 'Default' }`
 * is a real edit. A delta naming no field is not an edit and is refused at decode.
 */
export interface StyleDelta {
  readonly appearance?: Appearance;
  readonly direction?: TextDirection;
  readonly emphasis?: Emphasis;
  readonly role?: StyleRole;
  readonly surface?: SurfaceRole;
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
  // Phase 2537 — streamed text delta appended to a literal `Text` or `Markdown` node.
  | { readonly kind: 'AppendText'; readonly target: NodeId; readonly delta: string }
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

/** The node envelope's declared shape: its two structural members, then the generated rows. */
export const ENVELOPE_ROWS: readonly FieldRow[] = [
  { name: 'id', opt: 'required', type: { $type: 'str' } },
  { name: 'kind', opt: 'required', type: { $type: 'kind' } },
  ...NODE_FIELDS,
];

const caseOf = (
  table: Readonly<Record<string, readonly FieldRow[]>>,
  tag: string | undefined,
): readonly FieldRow[] | undefined =>
  tag !== undefined && Object.prototype.hasOwnProperty.call(table, tag) ? table[tag] : undefined;

/**
 * The declared shape of an object of IDL type `t` whose `$type` is `tag`, from
 * the tables `@fuaran-ui/schema` generates from `idl.json`: a record's members,
 * or the members of the kind, op or union case `tag` names. `undefined` for a
 * tag the table does not name, and for a type that is no shaped object (a node,
 * a hosted slot, a rule-12 payload, a scalar). Package-internal: the decoder's
 * kept-member walk and the encoder's write-back read the same shapes.
 */
export const declaredShape = (
  t: IdlType,
  tag: string | undefined,
): readonly FieldRow[] | undefined => {
  switch (t.$type) {
    case 'record':
      return (RECORD_FIELDS as Record<string, readonly FieldRow[]>)[t.name];
    case 'kind':
      return caseOf(KIND_FIELDS, tag);
    case 'op':
      return caseOf(OP_FIELDS, tag);
    case 'union': {
      const cases = (UNION_CASES as Record<string, Record<string, readonly FieldRow[]>>)[t.name];
      return cases === undefined ? undefined : caseOf(cases, tag);
    }
    default:
      return undefined;
  }
};

/** Is `t` the type of an object a declared shape describes? */
export const isShaped = (t: IdlType): boolean =>
  t.$type === 'record' || t.$type === 'kind' || t.$type === 'op' || t.$type === 'union';

/** `op` with the empty slot: an authored op keeps nothing. */
export const keptOp = <TMsg>(op: TreeOp<TMsg>): KeptOp<TMsg> => ({ op, keptMembers: EMPTY_KEPT });
