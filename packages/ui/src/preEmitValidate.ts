// ============================================================================
//  @fuaran-ui/ui — pre-emit tree-invariant checks (port of
//  Fuaran.UI/PreEmitValidate.fs).
//
//  The type system enforces node-level invariants (every Node has required
//  state + style; every spec's fields are typed). Two invariants live above
//  the type level — tree-wide NodeId uniqueness + non-emptiness of identifier
//  strings — and must be checked by walking the tree. This is the canonical
//  walker.
//
//  `validate` returns a `Result`: `ok` carries the input branded as a
//  `ValidatedNode<TMsg>` (proof it passed); `error` carries EVERY defect found
//  (NOT short-circuited on the first) so an AI author can repair the whole tree
//  in one turn. Defect `code` values are SCREAMING_SNAKE strings that match the
//  F# defect identities byte-for-byte (`EMPTY_NODE_ID`, …) so a future
//  cross-implementation eval suite scores uniformly.
// ============================================================================

import type {
  Accessibility,
  AriaRole,
  Binding,
  BoxKey,
  ButtonSpec,
  FormFieldKind,
  InputKind,
  Node,
  SplitPanelSpec,
  TextSource,
} from '@fuaran-ui/schema';
import type {
  ChartSpec,
  ColumnErased,
  ColumnType,
  DrawingAxisBinding,
  DrawingHandle,
  DrawingScale,
  DrawingSpec,
  GridSpec,
  Result,
} from '@fuaran-ui/schema';
import {
  MAX_BUTTON_MENU_ITEMS,
  MAX_DRAWING_HANDLES,
  chartDrawsMarks,
  chartEndsOnTime,
  chartHandleProblem,
  chartMarkFieldProblem,
  chartPromotedSpecProblem,
  chartMarkRows,
  chartRegionProblem,
  defaults,
  findSrcDocUnsafeReason,
  isFuaranCustomPropertyName,
  isSafeThemeScopeValue,
  isTimestampType,
  normalizeButtonGroupItem,
  scaleHasPlaceFor,
  scaleIsInvertible,
} from '@fuaran-ui/schema';

import {
  ofPipeline,
  schemaHas,
  schemaNames,
  schemaTypeOf,
  type SchemaKnowledge,
} from './schemaWalk.js';

/** A pre-emit defect surfaced by `validate`. Discriminated by `code`. */
export type PreEmitDefect =
  /** An `id` is the empty string. The wire form requires a non-empty identifier. */
  | { readonly code: 'EMPTY_NODE_ID' }
  /**
   * `id` appears as the NodeId of multiple nodes (`count` ≥ 2). Breaks op addressing.
   * Raised once per occurrence after the first, each carrying the total `count`.
   */
  | { readonly code: 'DUPLICATE_NODE_ID'; readonly id: string; readonly count: number }
  /** A `Custom` node has an empty `moduleId` or `componentId`. */
  | {
      readonly code: 'EMPTY_CUSTOM_KIND_IDENTIFIER';
      readonly moduleId: string;
      readonly componentId: string;
    }
  /** FUARAN047 — `tabHeaders` length ≠ `children` length. */
  | {
      readonly code: 'TAB_HEADER_COUNT_MISMATCH';
      readonly nodeId: string;
      readonly headerCount: number;
      readonly childrenCount: number;
    }
  /** FUARAN048 — `tabTags` length ≠ `children` length. */
  | {
      readonly code: 'TAB_TAG_COUNT_MISMATCH';
      readonly nodeId: string;
      readonly tagCount: number;
      readonly childrenCount: number;
    }
  /** FUARAN049 (warning) — `activeTag` set but `tabTags` absent. */
  | { readonly code: 'TAB_ACTIVE_TAG_WITHOUT_TAGS'; readonly nodeId: string }
  /**
   * FUARAN069 (warning) — an interactive control's event handler is omitted
   * (the Phase 426 write-back shape) but its value binding is NOT a writable
   * store binding (directly `State` / `Filter`), so the control is inert.
   * `control` is a short descriptor (`FormField(<id>)`, `Select`, `Tabs`,
   * `Modal`, `Disclosure`).
   */
  | { readonly code: 'INERT_CONTROL'; readonly nodeId: string; readonly control: string }
  /**
   * FUARAN082 (error) — a `Switch` has two or more cases with the same `match`
   * value (Phase 392). First-match-wins makes the later case dead; give each
   * case a distinct match value. One finding per case after the first that
   * repeats a value (Phase 2381).
   */
  | { readonly code: 'DUPLICATE_SWITCH_MATCH'; readonly nodeId: string; readonly match: string }
  /**
   * FUARAN147 (error) — a `SwitchCase` carries BOTH a string `match` and a
   * predicate `when`, or NEITHER (Phase 1535). Exactly one is meaningful:
   * `match` compares the switch's `on` selector against a literal, `when`
   * evaluates a `Binding<boolean>` and needs no selector at all.
   *
   * The PRE-EMIT twin of the decoder's own refusal, and it exists for the reason
   * every pre-emit shape rule does: a tree AUTHORED in TypeScript never passes
   * through the decoder, so without it the one shape the wire refuses is
   * reachable by construction.
   */
  | {
      readonly code: 'SWITCH_CASE_SELECTOR_SHAPE';
      readonly nodeId: string;
      readonly caseIndex: number;
      readonly bothPresent: boolean;
    }
  /**
   * FUARAN083 (warning) — a `Switch` has an empty `stateKey` (Phase 392): it can
   * never resolve a case and is stuck on its default; name the state key it
   * selects on.
   */
  | { readonly code: 'UNGROUNDED_SWITCH_STATE_KEY'; readonly nodeId: string }
  /**
   * FUARAN090 (warning) — a `Grid` carries `editable: true` but no edit has
   * anywhere to go: it declares no `editStateKey`, and its `source` is not
   * directly a `State` binding. The FUARAN069 inert-control condition replayed
   * for the grid — a `Transform` pipeline is not invertible, `Static` / `Query`
   * rows are host data, and `staticRows` are immutable by definition — so every
   * cell renders read-only and the flag is dead intent.
   *
   * The condition is the renderer's own, not a second statement of it: the
   * grid's `editDestination` (`render/Visualisation.tsx`) resolves a declared
   * `editStateKey` first and falls back to a `State` source, drawing no input
   * when neither is present. This rule fires on exactly the trees that
   * resolution leaves without a destination, so the two cannot disagree about
   * what an emission means.
   */
  | { readonly code: 'INERT_EDITABLE_GRID'; readonly nodeId: string }
  /**
   * FUARAN109 (warning) — an INTERACTIVE node that reaches a screen reader with
   * no name: its structural naming slot is an empty literal and the node
   * declares neither `accessibility.label` nor `accessibility.labelledBy`, so
   * its accessible name would have to come from its own text content and there
   * is none.
   *
   * Which kinds are interactive is READ from `defaults.accessibility.*` — the
   * per-kind trait the smart constructors pass — rather than tabled here: give
   * a kind a non-interactive default and it stops being audited in the same
   * edit. The lock is one-directional, so a newly interactive kind whose naming
   * slot is not wired below goes un-audited rather than falsely flagged.
   */
  | {
      readonly code: 'INTERACTIVE_WITHOUT_ACCESSIBLE_NAME';
      readonly nodeId: string;
      readonly kind: string;
      readonly slot: string;
    }
  /**
   * FUARAN110 (warning) — an `accessibility.labelledBy` / `describedBy` naming
   * a node id this tree does not carry. The renderer emits the reference
   * unconditionally, so the DOM gets an `aria-labelledby` pointing at nothing
   * and the browser ignores it: the element is announced as though the
   * reference had never been written.
   */
  | {
      readonly code: 'DANGLING_ACCESSIBILITY_REFERENCE';
      readonly nodeId: string;
      readonly slot: string;
      readonly target: string;
    }
  /**
   * FUARAN111 (warning) — an accessibility slot the node DECLARES and leaves
   * empty. Worse than an absent one in both directions: the renderer drops an
   * empty `aria-label`, so the declared name reaches nobody; and a declared
   * `label` is what tells FUARAN109 the node is named, so an empty one silences
   * the rule that would otherwise have caught it — the defect suppresses its
   * own detection. That is why the two ship together.
   */
  | {
      readonly code: 'EMPTY_ACCESSIBILITY_DECLARATION';
      readonly nodeId: string;
      readonly slot: string;
    }
  /**
   * FUARAN075 (error) — a node DECLARES a filter edge on a name no `Filters`
   * chip in the tree declares. Two shapes carry such an edge: a `Query`'s
   * `dependsOn` entry, and a `Transform` / `Expr` param whose `from` is a
   * `Filter` binding.
   *
   * It is an ERROR, and the reason is that nothing downstream of the tree can
   * notice. An undeclared chip resolves to nothing exactly as an UNSET chip
   * does, and the lenient "unset filter ⇒ no constraint" prune then drops the
   * dependent pipeline step — so a resolver silently returns the UNFILTERED set
   * for a document whose author asked for a filter. On the `dependsOn` arm it
   * is sharper still: that list is an invalidation SUBSCRIPTION, so an
   * undeclared name subscribes a consumer to a slot nothing can ever write.
   * Neither shape is a codec defect — both documents are perfectly legal wire
   * and round-trip byte-identically — so this rule is the whole of the guard.
   *
   * `wire-format-fixtures/nodes/filters-param-source-{declared,undeclared}.json`
   * (Phase 1784, the param-source arm) and `filters-dependson-*.json` (Phase
   * 1800, the `dependsOn` arm) are the corpus twins: each pair differs in
   * exactly one thing, whether the `Filters` node declares the second chip.
   */
  | {
      readonly code: 'DANGLING_FILTER_REFERENCE';
      readonly nodeId: string;
      readonly name: string;
    }
  /**
   * FUARAN086 (error) — a chart's `xField` or a `yFields` entry names a column
   * its own `Transform` source cannot PRODUCE (Phase 1889, porting the
   * reference's Phase 640/1486 rule). The produced schema is the one the static
   * walk (`schemaWalk.ts`) derives over the whole pipeline, and only a CLOSED
   * walk supports the verdict: a `Ref` source, a `pivot`, a live source, or any
   * non-Transform source passes ungrounded. `schemaColumns` is what the source
   * does produce — under a pipeline it is no longer readable off the tree.
   */
  | {
      readonly code: 'CHART_FIELD_UNGROUNDED';
      readonly nodeId: string;
      readonly field: string;
      readonly schemaColumns: readonly string[];
    }
  /**
   * FUARAN087 (error) — a grounded chart VALUE field (a `yFields` entry, or the
   * `xField` of a non-temporal `Scatter`) has a column type the lowering cannot
   * plot numerically; anything outside int/float/bool reads as 0, a silently
   * flat series. Only where the column's type is decidable — a `derive`d column
   * of data-dependent type says nothing here.
   */
  | {
      readonly code: 'CHART_FIELD_TYPE_MISMATCH';
      readonly nodeId: string;
      readonly field: string;
      readonly columnType: string;
    }
  /**
   * FUARAN097 (error) — a chart declaring a time scale (`Temporal` or `Instant`) whose grounded
   * `xField` is neither a `date` nor a `timestamp` column: every row's x would
   * read as the epoch.
   */
  | {
      readonly code: 'CHART_TEMPORAL_X_NOT_DATE';
      readonly nodeId: string;
      readonly field: string;
      readonly columnType: string;
    }
  /**
   * FUARAN114 (error) — a grid column's `field`, or the grid's `rowKeyField`,
   * names a column its own `Transform` source cannot produce: whatever reads the
   * name (a cell that displays the field, sort, export) reads nothing, or every
   * row keys off one empty string. The read-side twin of FUARAN086, over the
   * same walk and by the same restraint. Phase 1909: an action column's field is
   * never grounded (FUARAN163 below).
   */
  | {
      readonly code: 'GRID_FIELD_UNGROUNDED';
      readonly nodeId: string;
      readonly field: string;
      readonly schemaColumns: readonly string[];
    }
  /**
   * FUARAN114 (error), the `TonedPill` sub-case (Phase 1909) — a column's
   * `TonedPill` cell names, in its OWN `field`, a column the grid's source
   * cannot produce. The field is the pill's label and its tone key, so every row
   * draws an empty pill in the default tone. Same window, same repair as
   * FUARAN114, so the same code; the column label locates the cell.
   */
  | {
      readonly code: 'GRID_PILL_FIELD_UNGROUNDED';
      readonly nodeId: string;
      readonly columnLabel: string;
      readonly field: string;
      readonly schemaColumns: readonly string[];
    }
  /**
   * FUARAN163 (warning, Phase 1909) — an ACTION column (cell kind `Button` /
   * `ButtonGroup`) declares a `field`. The cell draws its own label and hands
   * the whole row to its handler, so the field is never displayed, and sort
   * and export ignore it: drop it. An action column carries no field.
   */
  | {
      readonly code: 'ACTION_COLUMN_FIELD';
      readonly nodeId: string;
      readonly columnLabel: string;
      readonly field: string;
    }
  /**
   * FUARAN175 (warning, Phase 2881) — the node carries a member its shape does
   * not declare (WIRE_FORMAT.md §15.8): the decoder kept it, so it re-encodes,
   * and nothing here reads it. One finding per kept member, naming the node and
   * the member's `$`-rooted path inside it. A misspelt member (the Phase 2536
   * `Text` field written like the `Text` node) would otherwise round-trip
   * unremarked; drop it, or check its spelling against the declared members.
   */
  | { readonly code: 'KEPT_MEMBER'; readonly nodeId: string; readonly path: string }
  /**
   * FUARAN184 (error, Phase 3076) — `DrawingSpec.manipulation` is present with
   * all five channels (`x`, `y`, `panX`, `panY`, `zoom`) absent (even if
   * `reset: true`).
   */
  | { readonly code: 'DRAWING_MANIPULATION_EMPTY'; readonly nodeId: string }
  /**
   * FUARAN185 (error, Phase 3076) — a manipulation channel's `stateKey` is
   * empty/whitespace or starts with the host-reserved `'host.'` prefix.
   */
  | {
      readonly code: 'DRAWING_MANIPULATION_STATE_KEY_INVALID';
      readonly nodeId: string;
      readonly channel: string;
      readonly stateKey: string;
      readonly detail: string;
    }
  /**
   * FUARAN186 (error, Phase 3076) — a manipulation channel carries non-finite
   * `min`/`max`/`initial`, `min > max`, `initial` outside effective `[min, max]`,
   * or invalid `zoom` bounds (`<= 0` or inverted against defaults `[0.25, 4.0]`).
   */
  | {
      readonly code: 'DRAWING_MANIPULATION_BOUNDS_INVALID';
      readonly nodeId: string;
      readonly channel: string;
      readonly detail: string;
    }
  /**
   * FUARAN187 (error, Phase 3076) — a manipulation channel carries a non-finite
   * or `0` `sensitivity`, or a non-finite or `<= 0` `step`.
   */
  | {
      readonly code: 'DRAWING_MANIPULATION_PARAM_INVALID';
      readonly nodeId: string;
      readonly channel: string;
      readonly detail: string;
    }
  /**
   * FUARAN188 (error, Phase 3076) — two or more channels in
   * `DrawingSpec.manipulation` bind the same `stateKey`.
   */
  | {
      readonly code: 'DRAWING_MANIPULATION_DUPLICATE_STATE_KEY';
      readonly nodeId: string;
      readonly stateKey: string;
      readonly channels: readonly string[];
    }
  /**
   * FUARAN189 (error, Phase 3076) — `DrawingSpec.manipulation` is present on a
   * drawing whose `viewBox` has non-finite components or `width <= 0` /
   * `height <= 0`.
   */
  | {
      readonly code: 'DRAWING_MANIPULATION_VIEWBOX_DEGENERATE';
      readonly nodeId: string;
      readonly width: number;
      readonly height: number;
    }
  /**
   * FUARAN190 (error, Phase 3077) — `DrawingSpec.handles` declares more than
   * `MAX_DRAWING_HANDLES` (64) handles (charter R9).
   */
  | {
      readonly code: 'DRAWING_HANDLES_LIMIT_EXCEEDED';
      readonly nodeId: string;
      readonly count: number;
      readonly maxHandles: number;
    }
  /**
   * FUARAN191 (error, Phase 3077) — a handle in `DrawingSpec.handles` has an
   * empty/whitespace `id` or duplicates another handle's `id` on the same
   * drawing (charter R7).
   */
  | {
      readonly code: 'DRAWING_HANDLE_ID_INVALID';
      readonly nodeId: string;
      readonly handleIndex: number;
      readonly handleId: string;
      readonly detail: string;
    }
  /**
   * FUARAN192 (error, Phase 3077) — a handle in `DrawingSpec.handles` carries
   * an empty or whitespace `TextSource.Literal` accessible `label` (charter §3.2).
   */
  | {
      readonly code: 'DRAWING_HANDLE_LABEL_EMPTY';
      readonly nodeId: string;
      readonly handleIndex: number;
      readonly handleId: string;
    }
  /**
   * FUARAN193 (error, Phase 3077) — a handle in `DrawingSpec.handles` omits
   * both `xStateKey` and `yStateKey`, leaving no bound coordinate axis (charter R8).
   */
  | {
      readonly code: 'DRAWING_HANDLE_NO_BOUND_AXIS';
      readonly nodeId: string;
      readonly handleIndex: number;
      readonly handleId: string;
    }
  /**
   * FUARAN194 (error, Phase 3077) — a handle's `xStateKey` or `yStateKey` is
   * empty/whitespace or starts with the host-reserved `'host.'` prefix (charter R8).
   */
  | {
      readonly code: 'DRAWING_HANDLE_STATE_KEY_INVALID';
      readonly nodeId: string;
      readonly handleIndex: number;
      readonly handleId: string;
      readonly axis: string;
      readonly stateKey: string;
      readonly detail: string;
    }
  /**
   * FUARAN195 (error, Phase 3077) — a handle carries non-finite `x`/`y`/bounds,
   * `min > max`, or explicit `x`/`y` outside `xBounds`/`yBounds` (charter R3/R4).
   */
  | {
      readonly code: 'DRAWING_HANDLE_BOUNDS_INVALID';
      readonly nodeId: string;
      readonly handleIndex: number;
      readonly handleId: string;
      readonly axis: string;
      readonly detail: string;
    }
  /**
   * FUARAN196 (error, Phase 3077) — a handle carries a non-finite or `<= 0`
   * `step` or `hitRadius` (charter R3/R6).
   */
  | {
      readonly code: 'DRAWING_HANDLE_PARAM_INVALID';
      readonly nodeId: string;
      readonly handleIndex: number;
      readonly handleId: string;
      readonly detail: string;
    }
  /**
   * FUARAN197 (error, Phase 3077) — duplicate `stateKey` within `handles`
   * (incl. `xStateKey === yStateKey`) or cross-slot collision between
   * `manipulation` and `handles` on the same `DrawingSpec` (charter R10/§3.2).
   */
  | {
      readonly code: 'DRAWING_HANDLE_DUPLICATE_STATE_KEY';
      readonly nodeId: string;
      readonly stateKey: string;
      readonly owners: readonly string[];
    }
  /**
   * FUARAN198 (error, Phase 3077) — non-empty `DrawingSpec.handles` on a
   * drawing whose `viewBox` has non-finite components or `width <= 0` /
   * `height <= 0` (charter §3.2).
   */
  | {
      readonly code: 'DRAWING_HANDLES_VIEWBOX_DEGENERATE';
      readonly nodeId: string;
      readonly width: number;
      readonly height: number;
    }
  /**
   * FUARAN199 (error, Phase 3159, D78) — duplicate or nested non-hidden
   * `BoxRole.Main` landmark within the same document or `Mount` scope.
   */
  | {
      readonly code: 'MAIN_LANDMARK_DUPLICATE_OR_NESTED';
      readonly nodeId: string;
      readonly conflictKind: 'nested' | 'duplicate';
      readonly conflictingLandmarkId: string;
    }
  /** FUARAN200 (error, Phase 3179, D80) — Embed carries both `src` and `srcDoc`, or neither. */
  | {
      readonly code: 'EMBED_SOURCE_SHAPE';
      readonly nodeId: string;
      readonly sourceKind: 'both-set' | 'neither-set';
    }
  /** FUARAN201 (error, Phase 3179, D80) — inline `srcDoc` Embed carries non-empty `permissions`. */
  | {
      readonly code: 'EMBED_INLINE_PERMISSIONS_DISALLOWED';
      readonly nodeId: string;
    }
  /** FUARAN202 (error, Phase 3179, D80) — inline `srcDoc` Embed contains disallowed active HTML. */
  | {
      readonly code: 'EMBED_UNSAFE_SRCDOC';
      readonly nodeId: string;
      readonly construct: 'script-element' | 'inline-event-handler' | 'script-protocol';
    }
  /** FUARAN203 (error, Phase 3179, D80) — Box `themeScope` carries invalid key or unsafe CSS token value. */
  | {
      readonly code: 'UNSAFE_BOX_THEME_SCOPE';
      readonly nodeId: string;
      readonly property: string;
      readonly problem: 'invalid-property-name' | 'unsafe-css-value';
    }
  /** FUARAN204 (error, Phase 3180, D81) — Box `keyBindings` binds the same key more than once. */
  | {
      readonly code: 'DUPLICATE_BOX_KEY_BINDING';
      readonly nodeId: string;
      readonly key: BoxKey;
    }
  /** FUARAN205 (error, Phase 3180, D81) — Slider `min`/`max`/`step` bounds are invalid. */
  | {
      readonly code: 'SLIDER_INVALID_BOUNDS';
      readonly nodeId: string;
      readonly fieldId: string;
      readonly reason: string;
    }
  /** FUARAN206 (warning, Phase 3180, D81) — Slider static value lies outside `[min, max]`. */
  | {
      readonly code: 'SLIDER_VALUE_OUT_OF_RANGE';
      readonly nodeId: string;
      readonly fieldId: string;
      readonly value: number;
      readonly min: number;
      readonly max: number;
    }
  /**
   * FUARAN216 (error, Phase 3129, D94) — a drawing handle's `xScale` or `yScale` cannot be
   * turned back into a value: its two values or its two places are one, or it has no place
   * for one of them or for a bound.
   */
  | {
      readonly code: 'DRAWING_HANDLE_SCALE_INVALID';
      readonly nodeId: string;
      readonly handleIndex: number;
      readonly handleId: string;
      readonly axis: 'x' | 'y';
      readonly detail: string;
    }
  /**
   * FUARAN217 (error, Phase 3129, D94) — a `Chart` declares a handle a reader could not
   * drag, or whose value could not be held (`chartHandleProblem`).
   */
  | {
      readonly code: 'CHART_HANDLE_INVALID';
      readonly nodeId: string;
      readonly problem: string;
    }
  /**
   * FUARAN218 (error, Phase 3130, D95) — a `BoxPlot`, a `RangeBar`, a `Treemap`, a
   * `Sankey` or a `Choropleth` (Phase 3131, D96) whose columns, regions or static rows are
   * not what the kind draws. The lowering refuses the same rows in the same words.
   */
  | {
      readonly code: 'CHART_MARK_SHAPE';
      readonly nodeId: string;
      readonly problem: string;
    }
  /**
   * FUARAN219 (error, Phase 3363, D107) — a `DataGrid` action cell (`Button` or
   * `ButtonGroup` item) declares an empty/whitespace row-field predicate name
   * (`whenField`, `disabledField`, `labelField`) or declares `whenEquals` without
   * `whenField`.
   */
  | {
      readonly code: 'ROW_BUTTON_PREDICATE';
      readonly nodeId: string;
      readonly columnLabel: string;
      readonly problem: string;
    }
  /**
   * FUARAN226 (error, Phase 3340, D117) — a `DataGrid` declares an invalid
   * hierarchical treegrid field (`parentKeyField` or `expandedStateKey`).
   */
  | {
      readonly code: 'TREE_GRID_FIELD_INVALID';
      readonly nodeId: string;
      readonly field: 'parentKeyField' | 'expandedStateKey';
      readonly problem: string;
    }
  /**
   * FUARAN227 (error, Phase 3341, D118) — a `Button` declares an invalid
   * action configuration (`onClick` / `menu`).
   */
  | {
      readonly code: 'BUTTON_MENU_INVALID';
      readonly nodeId: string;
      readonly problem: string;
    }
  /**
   * FUARAN228 (error, Phase 3342, D119) — a `SplitPanel` declares an invalid
   * interactive field (`weightStateKey`, `collapsedStateKey`, `minWeight`, or
   * `maxWeight`).
   */
  | {
      readonly code: 'SPLIT_PANEL_FIELD_INVALID';
      readonly nodeId: string;
      readonly field: 'weightStateKey' | 'collapsedStateKey' | 'minWeight' | 'maxWeight';
      readonly problem: string;
    };

/**
 * Phase 2418 — the canonical pre-emit defect code each finding carries, as a
 * VALUE. A finding's `code` is this host's discriminant (what an exhaustive
 * `switch` reads); the FUARAN code is the cross-host identity the
 * specification's defect vocabulary enumerates. The table is typed over every
 * discriminant, so a defect added without its code does not compile, and
 * `validator-coverage.json`'s `implemented` list is checked against these
 * values by this package's suite. Two discriminants share FUARAN114 (the grid
 * field and the TonedPill field), exactly as the vocabulary lists both cases
 * under it.
 */
export const PRE_EMIT_FUARAN_CODES = {
  EMPTY_NODE_ID: 'FUARAN-EMPTY-ID',
  DUPLICATE_NODE_ID: 'FUARAN-DUP-ID',
  EMPTY_CUSTOM_KIND_IDENTIFIER: 'FUARAN-EMPTY-CUSTOM',
  TAB_HEADER_COUNT_MISMATCH: 'FUARAN047',
  TAB_TAG_COUNT_MISMATCH: 'FUARAN048',
  TAB_ACTIVE_TAG_WITHOUT_TAGS: 'FUARAN049',
  INERT_CONTROL: 'FUARAN069',
  DUPLICATE_SWITCH_MATCH: 'FUARAN082',
  SWITCH_CASE_SELECTOR_SHAPE: 'FUARAN147',
  UNGROUNDED_SWITCH_STATE_KEY: 'FUARAN083',
  INERT_EDITABLE_GRID: 'FUARAN090',
  INTERACTIVE_WITHOUT_ACCESSIBLE_NAME: 'FUARAN109',
  DANGLING_ACCESSIBILITY_REFERENCE: 'FUARAN110',
  EMPTY_ACCESSIBILITY_DECLARATION: 'FUARAN111',
  DANGLING_FILTER_REFERENCE: 'FUARAN075',
  CHART_FIELD_UNGROUNDED: 'FUARAN086',
  CHART_FIELD_TYPE_MISMATCH: 'FUARAN087',
  CHART_TEMPORAL_X_NOT_DATE: 'FUARAN097',
  GRID_FIELD_UNGROUNDED: 'FUARAN114',
  GRID_PILL_FIELD_UNGROUNDED: 'FUARAN114',
  ACTION_COLUMN_FIELD: 'FUARAN163',
  KEPT_MEMBER: 'FUARAN175',
  DRAWING_MANIPULATION_EMPTY: 'FUARAN184',
  DRAWING_MANIPULATION_STATE_KEY_INVALID: 'FUARAN185',
  DRAWING_MANIPULATION_BOUNDS_INVALID: 'FUARAN186',
  DRAWING_MANIPULATION_PARAM_INVALID: 'FUARAN187',
  DRAWING_MANIPULATION_DUPLICATE_STATE_KEY: 'FUARAN188',
  DRAWING_MANIPULATION_VIEWBOX_DEGENERATE: 'FUARAN189',
  DRAWING_HANDLES_LIMIT_EXCEEDED: 'FUARAN190',
  DRAWING_HANDLE_ID_INVALID: 'FUARAN191',
  DRAWING_HANDLE_LABEL_EMPTY: 'FUARAN192',
  DRAWING_HANDLE_NO_BOUND_AXIS: 'FUARAN193',
  DRAWING_HANDLE_STATE_KEY_INVALID: 'FUARAN194',
  DRAWING_HANDLE_BOUNDS_INVALID: 'FUARAN195',
  DRAWING_HANDLE_PARAM_INVALID: 'FUARAN196',
  DRAWING_HANDLE_DUPLICATE_STATE_KEY: 'FUARAN197',
  DRAWING_HANDLES_VIEWBOX_DEGENERATE: 'FUARAN198',
  MAIN_LANDMARK_DUPLICATE_OR_NESTED: 'FUARAN199',
  EMBED_SOURCE_SHAPE: 'FUARAN200',
  EMBED_INLINE_PERMISSIONS_DISALLOWED: 'FUARAN201',
  EMBED_UNSAFE_SRCDOC: 'FUARAN202',
  UNSAFE_BOX_THEME_SCOPE: 'FUARAN203',
  DUPLICATE_BOX_KEY_BINDING: 'FUARAN204',
  SLIDER_INVALID_BOUNDS: 'FUARAN205',
  SLIDER_VALUE_OUT_OF_RANGE: 'FUARAN206',
  DRAWING_HANDLE_SCALE_INVALID: 'FUARAN216',
  CHART_HANDLE_INVALID: 'FUARAN217',
  CHART_MARK_SHAPE: 'FUARAN218',
  ROW_BUTTON_PREDICATE: 'FUARAN219',
  TREE_GRID_FIELD_INVALID: 'FUARAN226',
  BUTTON_MENU_INVALID: 'FUARAN227',
  SPLIT_PANEL_FIELD_INVALID: 'FUARAN228',
} as const satisfies { readonly [K in PreEmitDefect['code']]: `FUARAN${string}` };

/** A canonical pre-emit defect code this host raises (Phase 2418). */
export type PreEmitFuaranCode = (typeof PRE_EMIT_FUARAN_CODES)[PreEmitDefect['code']];

/** The canonical FUARAN code of a pre-emit finding (Phase 2418). */
export const fuaranCodeOf = (defect: PreEmitDefect): PreEmitFuaranCode =>
  PRE_EMIT_FUARAN_CODES[defect.code];

const says = (code: PreEmitFuaranCode, text: string): string => `${code}: ${text}`;

/**
 * Render a pre-emit finding as one English sentence led by its FUARAN code,
 * naming the defect and, where there is one, the fix. A finding stays a
 * structured record; this is its default human-readable form.
 *
 * The specification's message-parity check reads these templates from this
 * source file, one `says('<code>', ...)` per arm, so keep that shape.
 */
export function describePreEmitDefect(d: PreEmitDefect): string {
  switch (d.code) {
    case 'EMPTY_NODE_ID':
      return says('FUARAN-EMPTY-ID', 'a node carries an empty id');
    case 'DUPLICATE_NODE_ID':
      return says('FUARAN-DUP-ID', `node id '${d.id}' appears ${d.count} times`);
    case 'EMPTY_CUSTOM_KIND_IDENTIFIER':
      return says(
        'FUARAN-EMPTY-CUSTOM',
        `Custom node has empty moduleId='${d.moduleId}' / componentId='${d.componentId}'`,
      );
    case 'TAB_HEADER_COUNT_MISMATCH':
      return says(
        'FUARAN047',
        `tabs '${d.nodeId}' declares ${d.headerCount} headers but ${d.childrenCount} children — the renderer aligns headers 1:1 with children by index`,
      );
    case 'TAB_TAG_COUNT_MISMATCH':
      return says(
        'FUARAN048',
        `tabs '${d.nodeId}' declares ${d.tagCount} tags but ${d.childrenCount} children — the tag to index round-trip needs one tag per child`,
      );
    case 'TAB_ACTIVE_TAG_WITHOUT_TAGS':
      return says(
        'FUARAN049',
        `tabs '${d.nodeId}' sets activeTag but no tabTags — the tag binding has nothing to resolve against`,
      );
    case 'INERT_CONTROL':
      return says(
        'FUARAN069',
        `${d.control} on '${d.nodeId}' has no event handler and no writable value binding — bind its value to $state.<key> / $filters.<name>, or supply the handler`,
      );
    case 'DUPLICATE_SWITCH_MATCH':
      return says(
        'FUARAN082',
        `Switch '${d.nodeId}' has two or more cases matching '${d.match}' — first-match-wins makes the later case dead; give each case a distinct match value`,
      );
    case 'SWITCH_CASE_SELECTOR_SHAPE':
      return says(
        'FUARAN147',
        `Switch '${d.nodeId}' case ${d.caseIndex} carries ${d.bothPresent ? "both 'match' and 'when'" : "neither 'match' nor 'when'"} — give each case exactly one of them`,
      );
    case 'UNGROUNDED_SWITCH_STATE_KEY':
      return says(
        'FUARAN083',
        `Switch '${d.nodeId}' has an empty stateKey — it can never resolve a case and is stuck on its default; name the state key the switch selects on`,
      );
    case 'INERT_EDITABLE_GRID':
      return says(
        'FUARAN090',
        `grid '${d.nodeId}' sets editable=true but declares no editStateKey and its source is not a direct $state binding — edits have nowhere to go`,
      );
    case 'INTERACTIVE_WITHOUT_ACCESSIBLE_NAME':
      return says(
        'FUARAN109',
        `${d.kind} '${d.nodeId}' reaches a screen reader with no name — '${d.slot}' is empty; give it text, or name the element with accessibility.label`,
      );
    case 'DANGLING_ACCESSIBILITY_REFERENCE':
      return says(
        'FUARAN110',
        `node '${d.nodeId}' declares accessibility.${d.slot} = '${d.target}', which is not a node in this tree — point it at a node that exists, or drop it and use accessibility.label`,
      );
    case 'EMPTY_ACCESSIBILITY_DECLARATION':
      return says(
        'FUARAN111',
        `node '${d.nodeId}' declares accessibility.${d.slot} and leaves it empty — give it real text, or remove it`,
      );
    case 'DANGLING_FILTER_REFERENCE':
      return says(
        'FUARAN075',
        `'${d.nodeId}' declares a filter edge on '${d.name}' but no Filters chip declares that name`,
      );
    case 'CHART_FIELD_UNGROUNDED':
      return says(
        'FUARAN086',
        `chart '${d.nodeId}' references field '${d.field}' absent from the schema its own source produces [${d.schemaColumns.join(', ')}] — fix the name, or change the pipeline so it produces the column`,
      );
    case 'CHART_FIELD_TYPE_MISMATCH':
      return says(
        'FUARAN087',
        `chart '${d.nodeId}' plots field '${d.field}' of non-numeric type '${d.columnType}' — the lowering draws such a cell as a gap, so the series silently draws nothing`,
      );
    case 'CHART_TEMPORAL_X_NOT_DATE':
      return says(
        'FUARAN097',
        `chart '${d.nodeId}' declares a temporal x-axis over field '${d.field}' of type '${d.columnType}' — give the column type 'date', or drop xScale`,
      );
    case 'GRID_FIELD_UNGROUNDED':
      return says(
        'FUARAN114',
        `grid '${d.nodeId}' names field '${d.field}', absent from the schema its own source produces [${d.schemaColumns.join(', ')}] — fix the name, or change the pipeline so it produces the column`,
      );
    case 'GRID_PILL_FIELD_UNGROUNDED':
      return says(
        'FUARAN114',
        `grid '${d.nodeId}' column '${d.columnLabel}' tones its pill by field '${d.field}', absent from the schema its own source produces [${d.schemaColumns.join(', ')}] — fix the name`,
      );
    case 'ACTION_COLUMN_FIELD':
      return says(
        'FUARAN163',
        `grid '${d.nodeId}' action column '${d.columnLabel}' declares field '${d.field}', which is never displayed, sorted or exported — drop the field`,
      );
    case 'KEPT_MEMBER':
      return says(
        'FUARAN175',
        `node '${d.nodeId}' carries '${d.path}', a member its shape does not declare — drop it, or check the spelling`,
      );
    case 'DRAWING_MANIPULATION_EMPTY':
      return says(
        'FUARAN184',
        `drawing '${d.nodeId}' declares manipulation with no active channels — declare at least one channel or omit manipulation`,
      );
    case 'DRAWING_MANIPULATION_STATE_KEY_INVALID':
      return says(
        'FUARAN185',
        `drawing '${d.nodeId}' manipulation.${d.channel} has invalid stateKey '${d.stateKey}': ${d.detail}`,
      );
    case 'DRAWING_MANIPULATION_BOUNDS_INVALID':
      return says(
        'FUARAN186',
        `drawing '${d.nodeId}' manipulation.${d.channel} has invalid bounds: ${d.detail}`,
      );
    case 'DRAWING_MANIPULATION_PARAM_INVALID':
      return says(
        'FUARAN187',
        `drawing '${d.nodeId}' manipulation.${d.channel} has an invalid parameter: ${d.detail}`,
      );
    case 'DRAWING_MANIPULATION_DUPLICATE_STATE_KEY':
      return says(
        'FUARAN188',
        `drawing '${d.nodeId}' manipulation binds stateKey '${d.stateKey}' on several channels (${d.channels.join(', ')}) — give each channel its own state key`,
      );
    case 'DRAWING_MANIPULATION_VIEWBOX_DEGENERATE':
      return says(
        'FUARAN189',
        `drawing '${d.nodeId}' declares manipulation over a degenerate viewBox (width=${d.width}, height=${d.height}) — give it a finite, strictly positive size`,
      );
    case 'DRAWING_HANDLES_LIMIT_EXCEEDED':
      return says(
        'FUARAN190',
        `drawing '${d.nodeId}' declares ${d.count} handles, exceeding the ceiling of ${d.maxHandles}`,
      );
    case 'DRAWING_HANDLE_ID_INVALID':
      return says(
        'FUARAN191',
        `drawing '${d.nodeId}' handles[${d.handleIndex}] has invalid id '${d.handleId}': ${d.detail}`,
      );
    case 'DRAWING_HANDLE_LABEL_EMPTY':
      return says(
        'FUARAN192',
        `drawing '${d.nodeId}' handles[${d.handleIndex}] ('${d.handleId}') has an empty literal label — supply a non-empty accessible label`,
      );
    case 'DRAWING_HANDLE_NO_BOUND_AXIS':
      return says(
        'FUARAN193',
        `drawing '${d.nodeId}' handles[${d.handleIndex}] ('${d.handleId}') binds neither xStateKey nor yStateKey — bind at least one axis`,
      );
    case 'DRAWING_HANDLE_STATE_KEY_INVALID':
      return says(
        'FUARAN194',
        `drawing '${d.nodeId}' handles[${d.handleIndex}] ('${d.handleId}') axis ${d.axis} has invalid stateKey '${d.stateKey}': ${d.detail}`,
      );
    case 'DRAWING_HANDLE_BOUNDS_INVALID':
      return says(
        'FUARAN195',
        `drawing '${d.nodeId}' handles[${d.handleIndex}] ('${d.handleId}') axis ${d.axis} has invalid bounds: ${d.detail}`,
      );
    case 'DRAWING_HANDLE_PARAM_INVALID':
      return says(
        'FUARAN196',
        `drawing '${d.nodeId}' handles[${d.handleIndex}] ('${d.handleId}') has an invalid parameter: ${d.detail}`,
      );
    case 'DRAWING_HANDLE_DUPLICATE_STATE_KEY':
      return says(
        'FUARAN197',
        `drawing '${d.nodeId}' binds stateKey '${d.stateKey}' more than once (${d.owners.join(', ')}) — give each bound axis its own state key`,
      );
    case 'DRAWING_HANDLES_VIEWBOX_DEGENERATE':
      return says(
        'FUARAN198',
        `drawing '${d.nodeId}' declares handles over a degenerate viewBox (width=${d.width}, height=${d.height}) — give it a finite, strictly positive size`,
      );
    case 'MAIN_LANDMARK_DUPLICATE_OR_NESTED':
      return says(
        'FUARAN199',
        `node '${d.nodeId}' declares a ${d.conflictKind} main landmark (with '${d.conflictingLandmarkId}') — a document or mount scope may contain at most one, and it must not nest`,
      );
    case 'EMBED_SOURCE_SHAPE':
      return says(
        'FUARAN200',
        `embed '${d.nodeId}' has an invalid source shape (${d.sourceKind}) — declare exactly one of 'src' or 'srcDoc'`,
      );
    case 'EMBED_INLINE_PERMISSIONS_DISALLOWED':
      return says(
        'FUARAN201',
        `embed '${d.nodeId}' declares inline 'srcDoc' with sandbox permissions — an inline document cannot relax permissions; remove them`,
      );
    case 'EMBED_UNSAFE_SRCDOC':
      return says(
        'FUARAN202',
        `embed '${d.nodeId}' has unsafe inline 'srcDoc' HTML (${d.construct}) — remove script elements, inline event handlers and scriptable URI schemes`,
      );
    case 'UNSAFE_BOX_THEME_SCOPE':
      return says(
        'FUARAN203',
        `box '${d.nodeId}' declares an unsafe themeScope entry '${d.property}' (${d.problem})`,
      );
    case 'DUPLICATE_BOX_KEY_BINDING':
      return says(
        'FUARAN204',
        `box '${d.nodeId}' declares duplicate keyBindings entries for key '${d.key}'`,
      );
    case 'SLIDER_INVALID_BOUNDS':
      return says(
        'FUARAN205',
        `slider field '${d.fieldId}' on node '${d.nodeId}' has invalid bounds (${d.reason})`,
      );
    case 'SLIDER_VALUE_OUT_OF_RANGE':
      return says(
        'FUARAN206',
        `slider field '${d.fieldId}' on node '${d.nodeId}' has static value ${d.value} outside [${d.min}, ${d.max}]`,
      );
    case 'DRAWING_HANDLE_SCALE_INVALID':
      return says(
        'FUARAN216',
        `drawing '${d.nodeId}' handles[${d.handleIndex}] ('${d.handleId}') ${d.axis}Scale cannot be turned back into a value: ${d.detail}`,
      );
    case 'CHART_HANDLE_INVALID':
      return says('FUARAN217', `chart '${d.nodeId}' ${d.problem}`);
    case 'CHART_MARK_SHAPE':
      return says('FUARAN218', `chart '${d.nodeId}' ${d.problem}`);
    case 'ROW_BUTTON_PREDICATE':
      return says('FUARAN219', `grid '${d.nodeId}' column '${d.columnLabel}' ${d.problem}`);
    case 'TREE_GRID_FIELD_INVALID':
      return says(
        'FUARAN226',
        `grid '${d.nodeId}' declares invalid treegrid ${d.field}: ${d.problem}`,
      );
    case 'BUTTON_MENU_INVALID':
      return says(
        'FUARAN227',
        `button '${d.nodeId}' declares invalid action menu: ${d.problem} (Phase 3341, D118)`,
      );
    case 'SPLIT_PANEL_FIELD_INVALID':
      return says(
        'FUARAN228',
        `splitPanel '${d.nodeId}' declares invalid ${d.field}: ${d.problem} (Phase 3342, D119)`,
      );
  }
}

/**
 * Phase 1909 — an ACTION column: cell kind `Button` or `ButtonGroup`. Its cell
 * never displays the column's `field`, so no rule grounds that field, and sort
 * and export ignore it (the renderer's `Visualisation.tsx` reads the same kind
 * test). Parity with the reference's `GridColumn.isAction`.
 */
const isActionColumn = <TMsg>(col: ColumnErased<TMsg>): boolean =>
  col.kind.kind === 'Button' || col.kind.kind === 'ButtonGroup';

/**
 * The schema a reader's `source` slot PRODUCES, when that slot is a non-live
 * `Transform` — the only shape the grounding rules judge. `undefined` for a
 * live Transform (its table is a decode-time snapshot, not a statement about
 * later rows) and for every other binding.
 */
const producedSchemaOf = (source: { readonly kind: string }): SchemaKnowledge | undefined => {
  const b = source as Binding<unknown>;
  return b.kind === 'Transform' && b.source.kind === 'Data'
    ? ofPipeline(b.source.source, b.pipeline)
    : undefined;
};

/**
 * A `Node` proven to have passed `validate`. The phantom brand makes "I have
 * validated this tree" a fact downstream code can require in a type signature
 * rather than re-checking.
 */
export type ValidatedNode<TMsg> = Node<TMsg> & { readonly __validated: 'PreEmitValidate' };

/**
 * Walk `node` (depth-first, pre-order) and surface every pre-emit defect.
 * `ok` on a clean tree (carrying the branded node); `error` carries every
 * defect found.
 */
export function preEmitValidate<TMsg>(
  node: Node<TMsg>,
): Result<ValidatedNode<TMsg>, readonly PreEmitDefect[]> {
  return runPreEmit(node, undefined, false);
}

/**
 * Page-document validator mode (WIRE_FORMAT §32.6, Phase 3014 / Phase 2553):
 * runs the ordinary pre-emit walk with `Query.dependsOn` read as page
 * parameters (state keys and filter names alike), so FUARAN075 is not raised
 * for a `Query`'s `dependsOn`, while a `Transform`/`Expr` filter parameter edge
 * keeps the rule. Combine with `pageDocumentRuleDefects` from `@fuaran-ui/ops`
 * for the full page + projection rules.
 */
export function preEmitValidatePageTree<TMsg>(
  node: Node<TMsg>,
): Result<ValidatedNode<TMsg>, readonly PreEmitDefect[]> {
  return runPreEmit(node, undefined, true);
}

/** A chart or grid the walk reached: its wire kind name and its row source. */
interface ReachedReader {
  readonly reader: 'Chart' | 'DataGrid';
  readonly source: Binding<unknown>;
}

/**
 * The one walk behind `preEmitValidate`, `preEmitValidatePageTree` and
 * `bindingChecks`. `onReader` sees every chart and grid the walk reaches, so
 * the report grades exactly the readers the rules judged — one walk, so the
 * two cannot drift.
 */
function runPreEmit<TMsg>(
  node: Node<TMsg>,
  onReader: ((id: string, r: ReachedReader) => void) | undefined,
  pageMode = false,
): Result<ValidatedNode<TMsg>, readonly PreEmitDefect[]> {
  const defects: PreEmitDefect[] = [];
  const nodeIdCounts = new Map<string, number>();

  const recordNodeId = (raw: string): void => {
    if (raw === '') {
      defects.push({ code: 'EMPTY_NODE_ID' });
    } else {
      nodeIdCounts.set(raw, (nodeIdCounts.get(raw) ?? 0) + 1);
    }
  };

  // A binding the Phase 426 control write-back default can write to: directly
  // `State` or `Filter`. A `Local` binding also counts as live — its Phase 62
  // commit pipeline carries the change independently of the handler.
  const isWriteBackTarget = (binding: { readonly kind: string }): boolean =>
    binding.kind === 'State' || binding.kind === 'Filter' || binding.kind === 'Local';

  // ── FUARAN086 / 087 / 097 / 114 — references grounded in the produced schema ──
  //
  // Phase 1889. The reference's rules, in the reference's order, over the same
  // walk: a CLOSED produced schema refuses an absent name; an open one — or no
  // Transform at all — stands down. Nothing here guesses: a column present with
  // a data-dependent type grounds FUARAN086 and says nothing typed.
  const checkChartGrounding = (nodeId: string, spec: ChartSpec<TMsg>): void => {
    const produced = producedSchemaOf(spec.source);
    if (produced === undefined || produced.kind !== 'Closed') return;
    const schemaColumns = schemaNames(produced);
    const numeric = (t: ColumnType): boolean => t === 'int' || t === 'float' || t === 'bool';
    const temporalX = spec.xScale === 'Temporal' || spec.xScale === 'Instant';
    // A bin starts at a number, whatever the chart declares its x to mean (Phase 3127),
    // and a correspondence map plots numeric Dimension 1 on xField (Phase 2656).
    const numericX =
      spec.kind === 'Histogram' ||
      spec.kind === 'CorrespondenceMap' ||
      (spec.kind === 'Scatter' && !temporalX);

    if (!schemaHas(spec.xField, produced)) {
      defects.push({ code: 'CHART_FIELD_UNGROUNDED', nodeId, field: spec.xField, schemaColumns });
    } else {
      const t = schemaTypeOf(spec.xField, produced);
      if (t !== undefined) {
        if (temporalX && t !== 'date' && !isTimestampType(t))
          defects.push({
            code: 'CHART_TEMPORAL_X_NOT_DATE',
            nodeId,
            field: spec.xField,
            columnType: t,
          });
        // The x arm is narrowed by a temporal declaration: a temporal Scatter
        // reads its x as dates, which FUARAN097 governs.
        if (numericX && !numeric(t))
          defects.push({
            code: 'CHART_FIELD_TYPE_MISMATCH',
            nodeId,
            field: spec.xField,
            columnType: t,
          });
      }
    }

    // Phase 3126 — the series a chart states one by one are its series columns.
    const series = spec.series?.map((s) => s.field) ?? spec.yFields;
    for (let i = 0; i < series.length; i++) {
      const yf = series[i]!;
      const t = schemaTypeOf(yf, produced);
      if (!schemaHas(yf, produced)) {
        defects.push({ code: 'CHART_FIELD_UNGROUNDED', nodeId, field: yf, schemaColumns });
      } else if (chartEndsOnTime(spec)) {
        // A range bar's ends on an axis of dates are dates (Phase 3130, D95).
        if (t !== undefined && t !== 'date' && !isTimestampType(t))
          defects.push({
            code: 'CHART_MARK_SHAPE',
            nodeId,
            problem: `reads '${yf}' as dates, and that column holds ${t}; name a date column, or drop yScale`,
          });
      } else if (!((spec.kind === 'Heatmap' || spec.kind === 'Sankey') && i === 0)) {
        // yFields[0] is a Heatmap's categorical row field, and the node a Sankey's flow
        // goes to: a name, on both.
        if (t !== undefined && !numeric(t))
          defects.push({ code: 'CHART_FIELD_TYPE_MISMATCH', nodeId, field: yf, columnType: t });
      }
    }
  };

  // Phase 3129 (D94) — what a reader may drag, each handle for the first thing wrong with it.
  const checkChartHandles = (nodeId: string, spec: ChartSpec<TMsg>): void => {
    for (const i of spec.handles.keys()) {
      const problem = chartHandleProblem(spec, i);
      if (problem !== undefined)
        defects.push({
          code: 'CHART_HANDLE_INVALID',
          nodeId,
          problem: `handles[${i}] ${problem}`,
        });
    }
  };

  // Phase 3130 (D95) — what a box plot, a range bar, a treemap, a flow diagram or a map
  // (Phase 3131, D96) is given to draw: its columns, its regions, and its rows where they are
  // in the tree.
  const checkChartMarks = (nodeId: string, spec: ChartSpec<TMsg>): void => {
    const refuse = (problem: string): void => {
      defects.push({ code: 'CHART_MARK_SHAPE', nodeId, problem });
    };
    if (!chartDrawsMarks(spec.kind)) return;
    if (chartEndsOnTime(spec) && spec.valueFormat !== undefined)
      refuse(
        'declares valueFormat for ends that are dates, which the axis writes itself; drop valueFormat',
      );
    const columns = chartMarkFieldProblem(spec);
    // A chart that states series is refused for those, and may name any number of columns.
    if (columns !== undefined) {
      if (spec.series === undefined) refuse(columns);
      return;
    }
    const regions = chartRegionProblem(spec);
    const promoted = chartPromotedSpecProblem(spec);
    if (regions !== undefined) refuse(regions);
    else if (promoted !== undefined) refuse(promoted[1]);
    else if (spec.source.kind === 'Static' && Array.isArray(spec.source.value)) {
      const read = chartMarkRows(spec, spec.source.value.filter(isObject));
      if ('problem' in read) refuse(read.problem);
    }
  };

  const checkGridGrounding = (nodeId: string, spec: GridSpec<TMsg>): void => {
    const produced = producedSchemaOf(spec.source);
    if (produced === undefined || produced.kind !== 'Closed') return;
    const schemaColumns = schemaNames(produced);
    // Per offending name, not once per grid: a grid pointed at the wrong source
    // names several missing columns, and the author repairs each of them.
    const ground = (field: string): void => {
      if (!schemaHas(field, produced))
        defects.push({ code: 'GRID_FIELD_UNGROUNDED', nodeId, field, schemaColumns });
    };
    // Phase 1909 — an action column's field is read by nothing, so it is not
    // grounded; a TonedPill's OWN field is a column reference and is (FUARAN114's
    // sub-case), in the reference's order: each column's field, then its pill.
    for (const c of spec.columns) {
      if (c.field !== undefined && !isActionColumn(c)) ground(c.field);
      if (c.kind.kind === 'TonedPill' && !schemaHas(c.kind.field, produced))
        defects.push({
          code: 'GRID_PILL_FIELD_UNGROUNDED',
          nodeId,
          columnLabel: c.label,
          field: c.kind.field,
          schemaColumns,
        });
    }
    if (spec.rowKeyField !== undefined) ground(spec.rowKeyField);
    if (spec.parentKeyField !== undefined && spec.parentKeyField.trim().length > 0)
      ground(spec.parentKeyField);
  };

  // FUARAN226 (Phase 3340, D117): hierarchical treegrid field invariants.
  const checkTreeGridFields = (nodeId: string, spec: GridSpec<TMsg>): void => {
    if (spec.parentKeyField !== undefined) {
      if (spec.parentKeyField.trim().length === 0) {
        defects.push({
          code: 'TREE_GRID_FIELD_INVALID',
          nodeId,
          field: 'parentKeyField',
          problem: 'parentKeyField must be a non-empty, non-whitespace field name',
        });
      } else if (spec.rowKeyField === undefined || spec.rowKeyField.trim().length === 0) {
        defects.push({
          code: 'TREE_GRID_FIELD_INVALID',
          nodeId,
          field: 'parentKeyField',
          problem: 'parentKeyField requires a non-empty rowKeyField',
        });
      } else if (spec.parentKeyField === spec.rowKeyField) {
        defects.push({
          code: 'TREE_GRID_FIELD_INVALID',
          nodeId,
          field: 'parentKeyField',
          problem: `parentKeyField ('${spec.parentKeyField}') must differ from rowKeyField`,
        });
      }
    }
    if (spec.expandedStateKey !== undefined) {
      if (spec.expandedStateKey.trim().length === 0) {
        defects.push({
          code: 'TREE_GRID_FIELD_INVALID',
          nodeId,
          field: 'expandedStateKey',
          problem: 'expandedStateKey must be a non-empty, non-whitespace State key',
        });
      } else if (spec.expandedStateKey.startsWith('host.')) {
        defects.push({
          code: 'TREE_GRID_FIELD_INVALID',
          nodeId,
          field: 'expandedStateKey',
          problem: `expandedStateKey ('${spec.expandedStateKey}') must not start with the reserved 'host.' prefix`,
        });
      }
    }
  };

  // FUARAN228 (Phase 3342, D119): interactive SplitPanel invariants.
  const checkSplitPanel = (nodeId: string, spec: SplitPanelSpec<TMsg>): void => {
    const checkKey = (
      field: 'weightStateKey' | 'collapsedStateKey',
      key: string | undefined,
    ): void => {
      if (key === undefined) return;
      if (key.trim().length === 0) {
        defects.push({
          code: 'SPLIT_PANEL_FIELD_INVALID',
          nodeId,
          field,
          problem: `${field} must be a non-empty state key`,
        });
      } else if (key.startsWith('host.')) {
        defects.push({
          code: 'SPLIT_PANEL_FIELD_INVALID',
          nodeId,
          field,
          problem: `${field} ('${key}') must not start with the reserved 'host.' prefix`,
        });
      }
    };
    checkKey('weightStateKey', spec.weightStateKey);
    checkKey('collapsedStateKey', spec.collapsedStateKey);

    let minOk = true;
    if (
      spec.minWeight !== undefined &&
      (!Number.isFinite(spec.minWeight) || spec.minWeight < 0.05 || spec.minWeight > 0.95)
    ) {
      defects.push({
        code: 'SPLIT_PANEL_FIELD_INVALID',
        nodeId,
        field: 'minWeight',
        problem: 'minWeight must be a finite number in [0.05, 0.95]',
      });
      minOk = false;
    }

    let maxOk = true;
    if (
      spec.maxWeight !== undefined &&
      (!Number.isFinite(spec.maxWeight) || spec.maxWeight < 0.05 || spec.maxWeight > 0.95)
    ) {
      defects.push({
        code: 'SPLIT_PANEL_FIELD_INVALID',
        nodeId,
        field: 'maxWeight',
        problem: 'maxWeight must be a finite number in [0.05, 0.95]',
      });
      maxOk = false;
    }

    if (minOk && maxOk) {
      const effMin = spec.minWeight ?? 0.05;
      const effMax = spec.maxWeight ?? 0.95;
      if (effMin > effMax) {
        defects.push({
          code: 'SPLIT_PANEL_FIELD_INVALID',
          nodeId,
          field: 'maxWeight',
          problem: `minWeight (${effMin}) must not exceed maxWeight (${effMax})`,
        });
      }
    }
  };

  // FUARAN227 (Phase 3341, D118): Button action menu invariants.
  const checkButtonMenu = (nodeId: string, spec: ButtonSpec<TMsg>): void => {
    const menu = spec.menu ?? [];
    if (spec.onClick === undefined && menu.length === 0) {
      defects.push({
        code: 'BUTTON_MENU_INVALID',
        nodeId,
        problem: 'button must declare either onClick or at least one menu item',
      });
    }
    if (menu.length > MAX_BUTTON_MENU_ITEMS) {
      defects.push({
        code: 'BUTTON_MENU_INVALID',
        nodeId,
        problem: `menu length ${menu.length} exceeds the maximum of ${MAX_BUTTON_MENU_ITEMS} items (WIRE_FORMAT §21.13)`,
      });
    }
    for (let i = 0; i < menu.length; i++) {
      const item = menu[i]!;
      if (item.label.kind === 'Literal' && item.label.value.trim().length === 0) {
        defects.push({
          code: 'BUTTON_MENU_INVALID',
          nodeId,
          problem: `menu[${i}].label must be a non-empty, non-whitespace string`,
        });
      }
      if (item.icon !== undefined && (item.icon as string).trim().length === 0) {
        defects.push({
          code: 'BUTTON_MENU_INVALID',
          nodeId,
          problem: `menu[${i}].icon must be a non-empty, non-whitespace icon identifier`,
        });
      }
    }
  };

  // FUARAN163 (Phase 1909): a declared field on an action column does nothing.
  // FUARAN219 (Phase 3363): row-varying action button predicate invariants.
  const checkButtonPredicates = (
    nodeId: string,
    columnLabel: string,
    prefix: string,
    whenField: string | undefined,
    whenEquals: string | undefined,
    disabledField: string | undefined,
    labelField: string | undefined,
  ): void => {
    if (whenField !== undefined && whenField.trim().length === 0) {
      defects.push({
        code: 'ROW_BUTTON_PREDICATE',
        nodeId,
        columnLabel,
        problem: `${prefix}whenField must be a non-empty, non-whitespace field name`,
      });
    }
    if (whenEquals !== undefined && whenField === undefined) {
      defects.push({
        code: 'ROW_BUTTON_PREDICATE',
        nodeId,
        columnLabel,
        problem: `${prefix}whenEquals requires whenField to be present`,
      });
    }
    if (disabledField !== undefined && disabledField.trim().length === 0) {
      defects.push({
        code: 'ROW_BUTTON_PREDICATE',
        nodeId,
        columnLabel,
        problem: `${prefix}disabledField must be a non-empty, non-whitespace field name`,
      });
    }
    if (labelField !== undefined && labelField.trim().length === 0) {
      defects.push({
        code: 'ROW_BUTTON_PREDICATE',
        nodeId,
        columnLabel,
        problem: `${prefix}labelField must be a non-empty, non-whitespace field name`,
      });
    }
  };

  const checkActionColumns = (nodeId: string, spec: GridSpec<TMsg>): void => {
    for (const c of spec.columns) {
      if (isActionColumn(c) && c.field !== undefined)
        defects.push({ code: 'ACTION_COLUMN_FIELD', nodeId, columnLabel: c.label, field: c.field });
      if (c.kind.kind === 'Button') {
        checkButtonPredicates(
          nodeId,
          c.label,
          '',
          c.kind.whenField,
          c.kind.whenEquals,
          c.kind.disabledField,
          c.kind.labelField,
        );
      } else if (c.kind.kind === 'ButtonGroup') {
        c.kind.buttons.forEach((entry, idx) => {
          const item = normalizeButtonGroupItem(entry);
          checkButtonPredicates(
            nodeId,
            c.label,
            `buttons[${idx}] `,
            item.whenField,
            item.whenEquals,
            item.disabledField,
            item.labelField,
          );
        });
      }
    }
  };

  // ── The accessibility family (FUARAN109/110/111) ───────────────────────────
  //
  // Ported alongside the reference rules rather than after them, so the two
  // hosts do not disagree about what an emission means the moment the rules
  // exist. Three things are worth reading before changing any of it.
  //
  //  · The interactive KIND SET is read from `defaults.accessibility.*` — the
  //    per-kind trait the smart constructors pass — not tabled here. The
  //    language's own statement about a kind is the gate.
  //  · The accessible NAME is the browser's computation, in the browser's
  //    order: the declared trait label, then an `aria-labelledby` target, then
  //    the element's text content. Not "what the renderer emits": a button's
  //    structural label becomes the button's TEXT CONTENT and no `aria-label`,
  //    so a filled label with no trait at all is correctly named.
  //  · All three ERR TOWARDS SILENCE. Only literal text and static bindings are
  //    judged; anything that resolves at render time is left alone, because
  //    calling it empty would be a guess. An un-audited node is affordable; a
  //    false accusation against a correct tree is not.
  //
  // ONE DIVERGENCE from the reference, named rather than left to be discovered:
  // TypeScript's `AriaRole` is an OPEN string union (`(string & {})` tail), so
  // the exhaustive match that makes the reference's role classification fail to
  // compile when the vocabulary grows has no analogue here. The admitted set
  // below is the same one the reference admits; keeping it so is a discipline,
  // not something the compiler enforces on this side.
  const interactiveRoles: ReadonlySet<string> = new Set([
    'button',
    'link',
    'form',
    'tab',
    // The one widget role reached by any default the language ships (`select`).
    // The rest of the open role space is deliberately not judged.
    'combobox',
  ]);

  const declaresInteractive = (a11yDefault: Accessibility | undefined): boolean =>
    a11yDefault?.role !== undefined && interactiveRoles.has(a11yDefault.role as AriaRole & string);

  /** Text statically known to render nothing. Whitespace counts as empty. */
  const isEmptyTextSource = (t: TextSource): boolean =>
    t.kind === 'Literal' && t.value.trim() === '';

  /** A binding statically known to carry nothing — an empty or absent static. */
  const isEmptyStaticText = (b: Binding<string>): boolean =>
    b.kind === 'Static' && (b.value === undefined || b.value.trim() === '');

  /**
   * The naming slot of a kind the language pairs with an interactive default.
   * The interactivity verdict comes from the default; this only says WHICH slot
   * names the element — `submitLabel` for a form (through its submit button),
   * `label` for the other three.
   */
  const interactiveNaming = (
    input: InputKind<TMsg>,
  ):
    | {
        readonly a11yDefault: Accessibility | undefined;
        readonly naming: TextSource;
        readonly slot: string;
      }
    | undefined => {
    switch (input.kind) {
      case 'Button':
        return {
          a11yDefault: defaults.accessibility.button,
          naming: input.spec.label,
          slot: 'label',
        };
      case 'Select':
        return {
          a11yDefault: defaults.accessibility.select,
          naming: input.spec.label,
          slot: 'label',
        };
      case 'Form':
        return {
          a11yDefault: defaults.accessibility.form,
          naming: input.spec.submitLabel,
          slot: 'submitLabel',
        };
      case 'FileUpload':
        return {
          a11yDefault: defaults.accessibility.fileUpload,
          naming: input.spec.label,
          slot: 'label',
        };
      default:
        return undefined;
    }
  };

  // FUARAN110's evidence. Judged after the walk for the same reason the
  // reference judges it there: "names a node in this tree" is only answerable
  // once the whole tree has been seen.
  const accessibilityRefUses: { nodeId: string; slot: string; target: string }[] = [];

  const checkAccessibility = (n: Node<TMsg>): void => {
    const a11y = n.accessibility;

    // FUARAN109. Tested on the DECLARATION, not the emission: a bound label
    // resolves to nothing in a pre-emit walk and is still a name. An empty
    // declaration is FUARAN111's finding, not this one's — which is exactly the
    // hole the two rules close between them.
    if (n.kind.kind === 'Input') {
      const naming = interactiveNaming(n.kind.input);
      const declaresName = a11y?.label !== undefined || a11y?.labelledBy !== undefined;
      if (
        naming !== undefined &&
        declaresInteractive(naming.a11yDefault) &&
        isEmptyTextSource(naming.naming) &&
        !declaresName
      ) {
        defects.push({
          code: 'INTERACTIVE_WITHOUT_ACCESSIBLE_NAME',
          nodeId: n.id,
          kind: n.kind.input.kind,
          slot: naming.slot,
        });
      }
    }

    if (a11y === undefined) {
      return;
    }

    // FUARAN111 for the label slot, then both reference slots. A reference that
    // is present-but-empty is FUARAN111's, and is NOT also collected as a
    // dangling reference — reporting one value under two codes is noise rather
    // than coverage.
    if (a11y.label !== undefined && isEmptyStaticText(a11y.label)) {
      defects.push({ code: 'EMPTY_ACCESSIBILITY_DECLARATION', nodeId: n.id, slot: 'label' });
    }

    for (const slot of ['labelledBy', 'describedBy'] as const) {
      const target = a11y[slot];
      if (target === undefined) {
        continue;
      }
      if (target.trim() === '') {
        defects.push({ code: 'EMPTY_ACCESSIBILITY_DECLARATION', nodeId: n.id, slot });
      } else {
        accessibilityRefUses.push({ nodeId: n.id, slot, target });
      }
    }
  };

  // ── FUARAN075's evidence (Phase 1800) ─────────────────────────────────────
  //
  // Both halves are judged AFTER the walk, for FUARAN110's reason: "names a
  // chip this tree declares" is only answerable once the whole tree has been
  // seen, and a consumer may precede its `Filters` sibling in document order.
  //
  // The chip declarations are collected by the walk itself — the `Filters` arm
  // knows exactly where a chip name lives. The EDGES are collected by a
  // structural scan instead, and that choice is worth stating because it is a
  // divergence from the reference host. The reference has a cross-tree binding
  // walk (`BindingWalk`) that enumerates every binding slot of every kind;
  // this host has none, and writing the slot enumeration out by hand here
  // would be a second copy of the schema that goes stale the first time a kind
  // gains a data slot — the failure mode being SILENCE, which is the one this
  // rule exists to remove. So the scan descends generically and recognises the
  // two edge shapes by their wire discriminator.
  //
  // Attribution is by NEAREST ENCLOSING NODE, and the node boundary is not a
  // heuristic: it is the set of node objects the walk above actually visited,
  // so this scan and the walk cannot disagree about what a node is.
  const visitedNodes = new Map<object, string>();
  const filterDeclarations = new Set<string>();
  const filterEdgeUses: { nodeId: string; name: string }[] = [];

  const collectFilterEdges = (value: unknown, owner: string, seen: WeakSet<object>): void => {
    if (value === null || typeof value !== 'object') return;
    if (seen.has(value)) return;
    seen.add(value);

    if (Array.isArray(value)) {
      for (const item of value) collectFilterEdges(item, owner, seen);
      return;
    }

    const o = value as Record<string, unknown>;
    const nodeId = visitedNodes.get(value) ?? owner;
    const discriminator = o['kind'];

    // Arm 1 — a `Query`'s declared filter dependency edge (Phase 421). In
    // page-document mode (§32.6, Phase 3014) `dependsOn` names page parameters
    // (state keys and filter names alike), so it is not a filter-chip edge.
    if (!pageMode && discriminator === 'Query' && Array.isArray(o['dependsOn'])) {
      for (const name of o['dependsOn'] as readonly unknown[]) {
        if (typeof name === 'string') filterEdgeUses.push({ nodeId, name });
      }
    }

    // Arm 2 — a `Transform` / `Expr` param sourced from a chip (Phase 424 /
    // 1534). A param's `Filter` source is the DECLARED edge; a plain `Filter`
    // binding elsewhere is an ordinary value read and is not judged here.
    if ((discriminator === 'Transform' || discriminator === 'Expr') && Array.isArray(o['params'])) {
      for (const param of o['params'] as readonly unknown[]) {
        if (param === null || typeof param !== 'object') continue;
        const from = (param as Record<string, unknown>)['from'];
        if (from === null || typeof from !== 'object') continue;
        const source = from as Record<string, unknown>;
        if (source['kind'] === 'Filter' && typeof source['name'] === 'string') {
          filterEdgeUses.push({ nodeId, name: source['name'] });
        }
      }
    }

    for (const child of Object.values(o)) collectFilterEdges(child, nodeId, seen);
  };

  const checkDrawingManipulation = (nodeId: string, spec: DrawingSpec): void => {
    const m = spec.manipulation;
    if (m === undefined) return;
    const vb = spec.viewBox;
    if (
      !Number.isFinite(vb.minX) ||
      !Number.isFinite(vb.minY) ||
      !Number.isFinite(vb.width) ||
      !Number.isFinite(vb.height) ||
      vb.width <= 0 ||
      vb.height <= 0
    ) {
      defects.push({
        code: 'DRAWING_MANIPULATION_VIEWBOX_DEGENERATE',
        nodeId,
        width: vb.width,
        height: vb.height,
      });
    }

    const channels: (readonly [string, DrawingAxisBinding])[] = [];
    const rawChannels: readonly (readonly [string, DrawingAxisBinding | undefined])[] = [
      ['x', m.x],
      ['y', m.y],
      ['panX', m.panX],
      ['panY', m.panY],
      ['zoom', m.zoom],
    ];
    for (const [name, binding] of rawChannels) {
      if (binding !== undefined) channels.push([name, binding]);
    }

    if (channels.length === 0) {
      defects.push({ code: 'DRAWING_MANIPULATION_EMPTY', nodeId });
      return;
    }

    const seenKeys = new Map<string, string[]>();
    for (const [channel, b] of channels) {
      const key = b.stateKey;
      if (key.trim() === '') {
        defects.push({
          code: 'DRAWING_MANIPULATION_STATE_KEY_INVALID',
          nodeId,
          channel,
          stateKey: key,
          detail: 'stateKey must be non-empty',
        });
      } else if (key.startsWith('host.')) {
        defects.push({
          code: 'DRAWING_MANIPULATION_STATE_KEY_INVALID',
          nodeId,
          channel,
          stateKey: key,
          detail: "stateKey must not start with 'host.'",
        });
      } else {
        const list = seenKeys.get(key);
        if (list !== undefined) list.push(channel);
        else seenKeys.set(key, [channel]);
      }

      const isZoom = channel === 'zoom';

      const checkFiniteBound = (fieldName: string, v: number | undefined): boolean => {
        if (v !== undefined && !Number.isFinite(v)) {
          defects.push({
            code: 'DRAWING_MANIPULATION_BOUNDS_INVALID',
            nodeId,
            channel,
            detail: `${fieldName} must be a finite number`,
          });
          return false;
        }
        return true;
      };

      const minFinite = checkFiniteBound('min', b.min);
      const maxFinite = checkFiniteBound('max', b.max);
      const initFinite = checkFiniteBound('initial', b.initial);

      if (isZoom) {
        let minPosOk = true;
        if (b.min !== undefined && minFinite && b.min <= 0) {
          defects.push({
            code: 'DRAWING_MANIPULATION_BOUNDS_INVALID',
            nodeId,
            channel,
            detail: `zoom min (${b.min}) must be strictly positive`,
          });
          minPosOk = false;
        }
        let maxPosOk = true;
        if (b.max !== undefined && maxFinite && b.max <= 0) {
          defects.push({
            code: 'DRAWING_MANIPULATION_BOUNDS_INVALID',
            nodeId,
            channel,
            detail: `zoom max (${b.max}) must be strictly positive`,
          });
          maxPosOk = false;
        }
        if (minFinite && maxFinite && minPosOk && maxPosOk) {
          const effMin = b.min ?? 0.25;
          const effMax = b.max ?? 4.0;
          if (effMin > effMax) {
            defects.push({
              code: 'DRAWING_MANIPULATION_BOUNDS_INVALID',
              nodeId,
              channel,
              detail: `effective zoom bounds [${effMin}, ${effMax}] have min > max`,
            });
          } else if (
            b.initial !== undefined &&
            initFinite &&
            (b.initial < effMin || b.initial > effMax)
          ) {
            defects.push({
              code: 'DRAWING_MANIPULATION_BOUNDS_INVALID',
              nodeId,
              channel,
              detail: `initial (${b.initial}) lies outside effective zoom bounds [${effMin}, ${effMax}]`,
            });
          }
        }
      } else {
        let orderOk = true;
        if (b.min !== undefined && b.max !== undefined && minFinite && maxFinite && b.min > b.max) {
          defects.push({
            code: 'DRAWING_MANIPULATION_BOUNDS_INVALID',
            nodeId,
            channel,
            detail: `min (${b.min}) is greater than max (${b.max})`,
          });
          orderOk = false;
        }
        if (orderOk && initFinite && b.initial !== undefined) {
          const belowMin = b.min !== undefined && minFinite && b.initial < b.min;
          const aboveMax = b.max !== undefined && maxFinite && b.initial > b.max;
          if (belowMin || aboveMax) {
            defects.push({
              code: 'DRAWING_MANIPULATION_BOUNDS_INVALID',
              nodeId,
              channel,
              detail: `initial (${b.initial}) lies outside declared bounds`,
            });
          }
        }
      }

      if (b.sensitivity !== undefined) {
        if (!Number.isFinite(b.sensitivity)) {
          defects.push({
            code: 'DRAWING_MANIPULATION_PARAM_INVALID',
            nodeId,
            channel,
            detail: 'sensitivity must be a finite non-zero number',
          });
        } else if (b.sensitivity === 0) {
          defects.push({
            code: 'DRAWING_MANIPULATION_PARAM_INVALID',
            nodeId,
            channel,
            detail: 'sensitivity must be non-zero',
          });
        }
      }

      if (b.step !== undefined) {
        if (!Number.isFinite(b.step)) {
          defects.push({
            code: 'DRAWING_MANIPULATION_PARAM_INVALID',
            nodeId,
            channel,
            detail: 'step must be a finite strictly positive number',
          });
        } else if (b.step <= 0) {
          defects.push({
            code: 'DRAWING_MANIPULATION_PARAM_INVALID',
            nodeId,
            channel,
            detail: `step (${b.step}) must be strictly positive`,
          });
        }
      }
    }

    for (const [stateKey, boundChannels] of seenKeys) {
      if (boundChannels.length > 1) {
        defects.push({
          code: 'DRAWING_MANIPULATION_DUPLICATE_STATE_KEY',
          nodeId,
          stateKey,
          channels: boundChannels,
        });
      }
    }
  };

  const checkDrawingHandles = (nodeId: string, spec: DrawingSpec): void => {
    const handles = spec.handles;
    if (handles.length === 0) return;

    const vb = spec.viewBox;
    if (
      !Number.isFinite(vb.minX) ||
      !Number.isFinite(vb.minY) ||
      !Number.isFinite(vb.width) ||
      !Number.isFinite(vb.height) ||
      vb.width <= 0 ||
      vb.height <= 0
    ) {
      defects.push({
        code: 'DRAWING_HANDLES_VIEWBOX_DEGENERATE',
        nodeId,
        width: vb.width,
        height: vb.height,
      });
    }

    if (handles.length > MAX_DRAWING_HANDLES) {
      defects.push({
        code: 'DRAWING_HANDLES_LIMIT_EXCEEDED',
        nodeId,
        count: handles.length,
        maxHandles: MAX_DRAWING_HANDLES,
      });
    }

    const manipSeenKeys = new Map<string, string[]>();
    if (spec.manipulation !== undefined) {
      const m = spec.manipulation;
      const mChannels: readonly (readonly [string, DrawingAxisBinding | undefined])[] = [
        ['x', m.x],
        ['y', m.y],
        ['panX', m.panX],
        ['panY', m.panY],
        ['zoom', m.zoom],
      ];
      for (const [channel, b] of mChannels) {
        if (b !== undefined && b.stateKey.trim() !== '' && !b.stateKey.startsWith('host.')) {
          const list = manipSeenKeys.get(b.stateKey);
          if (list !== undefined) list.push(channel);
          else manipSeenKeys.set(b.stateKey, [channel]);
        }
      }
    }

    const seenIds = new Set<string>();
    const handleSeenKeys = new Map<string, string[]>();

    const recordHandleKey = (
      idx: number,
      h: DrawingHandle,
      axis: string,
      key: string | undefined,
    ): void => {
      if (key === undefined) return;
      if (key.trim() === '') {
        defects.push({
          code: 'DRAWING_HANDLE_STATE_KEY_INVALID',
          nodeId,
          handleIndex: idx,
          handleId: h.id,
          axis,
          stateKey: key,
          detail: 'stateKey must be non-empty',
        });
      } else if (key.startsWith('host.')) {
        defects.push({
          code: 'DRAWING_HANDLE_STATE_KEY_INVALID',
          nodeId,
          handleIndex: idx,
          handleId: h.id,
          axis,
          stateKey: key,
          detail: "stateKey must not start with 'host.'",
        });
      } else {
        const owner = `handles[${idx}].${axis}`;
        const list = handleSeenKeys.get(key);
        if (list !== undefined) list.push(owner);
        else handleSeenKeys.set(key, [owner]);
      }
    };

    const checkAxisBounds = (
      idx: number,
      h: DrawingHandle,
      axisName: string,
      coord: number | undefined,
      bounds: readonly [number, number] | undefined,
    ): void => {
      let coordFinite = true;
      if (coord !== undefined && !Number.isFinite(coord)) {
        defects.push({
          code: 'DRAWING_HANDLE_BOUNDS_INVALID',
          nodeId,
          handleIndex: idx,
          handleId: h.id,
          axis: axisName,
          detail: `${axisName} must be a finite number`,
        });
        coordFinite = false;
      }
      if (bounds !== undefined) {
        const [lo, hi] = bounds;
        if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
          defects.push({
            code: 'DRAWING_HANDLE_BOUNDS_INVALID',
            nodeId,
            handleIndex: idx,
            handleId: h.id,
            axis: axisName,
            detail: `${axisName}Bounds min and max must be finite numbers`,
          });
        } else if (lo > hi) {
          defects.push({
            code: 'DRAWING_HANDLE_BOUNDS_INVALID',
            nodeId,
            handleIndex: idx,
            handleId: h.id,
            axis: axisName,
            detail: `${axisName}Bounds min (${lo}) is greater than max (${hi})`,
          });
        } else if (coord !== undefined && coordFinite && (coord < lo || coord > hi)) {
          defects.push({
            code: 'DRAWING_HANDLE_BOUNDS_INVALID',
            nodeId,
            handleIndex: idx,
            handleId: h.id,
            axis: axisName,
            detail: `${axisName} (${coord}) lies outside ${axisName}Bounds [${lo}, ${hi}]`,
          });
        }
      }
    };

    // Phase 3129 (D94) — a scale states two values and where they stand; anything less has
    // no inverse, and a drag along it would have no value.
    const checkScale = (
      idx: number,
      h: DrawingHandle,
      axis: 'x' | 'y',
      scale: DrawingScale | undefined,
      bounds: readonly [number, number] | undefined,
    ): void => {
      if (scale === undefined) return;
      const detail = !scaleIsInvertible(scale)
        ? 'it needs two different values, each of which it can place, at two different places'
        : bounds !== undefined && !scaleHasPlaceFor(scale.kind, bounds[0])
          ? `it has no place for the lower of its ${axis}Bounds`
          : undefined;
      if (detail !== undefined)
        defects.push({
          code: 'DRAWING_HANDLE_SCALE_INVALID',
          nodeId,
          handleIndex: idx,
          handleId: h.id,
          axis,
          detail,
        });
    };

    for (let idx = 0; idx < handles.length; idx++) {
      const h = handles[idx]!;
      if (h.id.trim() === '') {
        defects.push({
          code: 'DRAWING_HANDLE_ID_INVALID',
          nodeId,
          handleIndex: idx,
          handleId: h.id,
          detail: 'handle id must be non-empty',
        });
      } else if (seenIds.has(h.id)) {
        defects.push({
          code: 'DRAWING_HANDLE_ID_INVALID',
          nodeId,
          handleIndex: idx,
          handleId: h.id,
          detail: 'duplicate handle id on drawing',
        });
      } else {
        seenIds.add(h.id);
      }

      if (h.label.kind === 'Literal' && h.label.value.trim() === '') {
        defects.push({
          code: 'DRAWING_HANDLE_LABEL_EMPTY',
          nodeId,
          handleIndex: idx,
          handleId: h.id,
        });
      }

      if (h.xStateKey === undefined && h.yStateKey === undefined) {
        defects.push({
          code: 'DRAWING_HANDLE_NO_BOUND_AXIS',
          nodeId,
          handleIndex: idx,
          handleId: h.id,
        });
      }

      recordHandleKey(idx, h, 'xStateKey', h.xStateKey);
      recordHandleKey(idx, h, 'yStateKey', h.yStateKey);

      checkAxisBounds(idx, h, 'x', h.x, h.xBounds);
      checkAxisBounds(idx, h, 'y', h.y, h.yBounds);
      checkScale(idx, h, 'x', h.xScale, h.xBounds);
      checkScale(idx, h, 'y', h.yScale, h.yBounds);

      if (h.step !== undefined) {
        if (!Number.isFinite(h.step)) {
          defects.push({
            code: 'DRAWING_HANDLE_PARAM_INVALID',
            nodeId,
            handleIndex: idx,
            handleId: h.id,
            detail: 'step must be a finite strictly positive number',
          });
        } else if (h.step <= 0) {
          defects.push({
            code: 'DRAWING_HANDLE_PARAM_INVALID',
            nodeId,
            handleIndex: idx,
            handleId: h.id,
            detail: `step (${h.step}) must be strictly positive`,
          });
        }
      }

      if (h.hitRadius !== undefined) {
        if (!Number.isFinite(h.hitRadius)) {
          defects.push({
            code: 'DRAWING_HANDLE_PARAM_INVALID',
            nodeId,
            handleIndex: idx,
            handleId: h.id,
            detail: 'hitRadius must be a finite strictly positive number',
          });
        } else if (h.hitRadius <= 0) {
          defects.push({
            code: 'DRAWING_HANDLE_PARAM_INVALID',
            nodeId,
            handleIndex: idx,
            handleId: h.id,
            detail: `hitRadius (${h.hitRadius}) must be strictly positive`,
          });
        }
      }
    }

    for (const [stateKey, hOwners] of handleSeenKeys) {
      const mChannels = manipSeenKeys.get(stateKey);
      const allOwners: string[] = [];
      if (mChannels !== undefined) {
        for (const ch of mChannels) allOwners.push(`manipulation.${ch}`);
      }
      for (const hOwner of hOwners) allOwners.push(hOwner);
      if (allOwners.length > 1) {
        defects.push({
          code: 'DRAWING_HANDLE_DUPLICATE_STATE_KEY',
          nodeId,
          stateKey,
          owners: allOwners,
        });
      }
    }
  };

  const isNodeStaticallyHidden = (n: Node<TMsg>): boolean => {
    const visHidden = n.visible?.kind === 'Static' && n.visible.value === false;
    const a11yHidden =
      n.accessibility?.hidden?.kind === 'Static' && n.accessibility.hidden.value === true;
    return visHidden || a11yHidden;
  };

  let hiddenDepth = 0;
  let mainDepth = 0;
  let firstMainId: string | undefined = undefined;
  let activeMainId: string | undefined = undefined;

  const walk = (n: Node<TMsg>): void => {
    visitedNodes.set(n, n.id);

    if (n.kind.kind === 'Input' && n.kind.input.kind === 'Filters') {
      for (const spec of n.kind.input.specs) filterDeclarations.add(spec.name);
    }

    recordNodeId(n.id);

    const selfHidden = isNodeStaticallyHidden(n);
    const effectivelyHidden = hiddenDepth > 0 || selfHidden;
    const isNonHiddenMain =
      !effectivelyHidden &&
      n.kind.kind === 'Layout' &&
      n.kind.layout.kind === 'Box' &&
      n.kind.layout.spec.role === 'Main';

    if (isNonHiddenMain) {
      if (mainDepth > 0) {
        defects.push({
          code: 'MAIN_LANDMARK_DUPLICATE_OR_NESTED',
          nodeId: n.id,
          conflictKind: 'nested',
          conflictingLandmarkId: activeMainId ?? '',
        });
      } else if (firstMainId !== undefined) {
        defects.push({
          code: 'MAIN_LANDMARK_DUPLICATE_OR_NESTED',
          nodeId: n.id,
          conflictKind: 'duplicate',
          conflictingLandmarkId: firstMainId,
        });
      } else {
        firstMainId = n.id;
      }
    }

    const prevMainId = activeMainId;
    if (selfHidden) hiddenDepth++;
    if (isNonHiddenMain) {
      mainDepth++;
      activeMainId = n.id;
    }

    // FUARAN175 — each kept member, at its `$`-rooted path inside the node.
    for (const kept of n.keptMembers?.entries ?? []) {
      defects.push({
        code: 'KEPT_MEMBER',
        nodeId: n.id,
        path: '$' + kept.path.map((s) => (typeof s === 'number' ? `[${s}]` : `.${s}`)).join(''),
      });
    }
    // Sited before the per-kind switch because the trait it reads lives on the
    // NODE: one call covers every kind, and a kind the language newly declares
    // interactive is reached with no arm to remember.
    checkAccessibility(n);
    const k = n.kind;
    switch (k.kind) {
      case 'Layout': {
        const layout = k.layout;
        switch (layout.kind) {
          case 'Tabs': {
            const spec = layout.spec;
            const childrenCount = spec.children.length;
            if (spec.tabHeaders !== undefined && spec.tabHeaders.length !== childrenCount) {
              defects.push({
                code: 'TAB_HEADER_COUNT_MISMATCH',
                nodeId: n.id,
                headerCount: spec.tabHeaders.length,
                childrenCount,
              });
            }
            if (spec.tabTags !== undefined && spec.tabTags.length !== childrenCount) {
              defects.push({
                code: 'TAB_TAG_COUNT_MISMATCH',
                nodeId: n.id,
                tagCount: spec.tabTags.length,
                childrenCount,
              });
            }
            if (spec.activeTag !== undefined && spec.tabTags === undefined) {
              defects.push({ code: 'TAB_ACTIVE_TAG_WITHOUT_TAGS', nodeId: n.id });
            }
            // FUARAN069 (Phase 426): tabs are live when either channel can
            // carry a click — a handler, or a writable slot the write-back
            // default targets.
            const indexLive = spec.onSelect !== undefined || isWriteBackTarget(spec.activeIndex);
            const tagLive =
              spec.tabTags !== undefined &&
              (spec.onSelectTag !== undefined ||
                (spec.activeTag !== undefined && isWriteBackTarget(spec.activeTag)));
            if (!indexLive && !tagLive) {
              defects.push({ code: 'INERT_CONTROL', nodeId: n.id, control: 'Tabs' });
            }
            spec.children.forEach(walk);
            break;
          }
          case 'Disclosure': {
            const spec = layout.spec;
            // FUARAN069 (Phase 426): no toggle handler and no writable `open`
            // slot — the model never hears the native toggle.
            if (spec.onToggle === undefined && !isWriteBackTarget(spec.open)) {
              defects.push({ code: 'INERT_CONTROL', nodeId: n.id, control: 'Disclosure' });
            }
            spec.children.forEach(walk);
            break;
          }
          case 'Modal': {
            const spec = layout.spec;
            // FUARAN069 (Phase 426): a dismissable modal with no dismiss
            // action and no writable `open` slot can never close.
            if (spec.dismissable && spec.onDismiss === undefined && !isWriteBackTarget(spec.open)) {
              defects.push({ code: 'INERT_CONTROL', nodeId: n.id, control: 'Modal' });
            }
            spec.children.forEach(walk);
            break;
          }
          case 'Box': {
            const themeScope = layout.spec.themeScope;
            if (themeScope !== undefined) {
              for (const property of Object.keys(themeScope).sort()) {
                const value = themeScope[property]!;
                if (!isFuaranCustomPropertyName(property)) {
                  defects.push({
                    code: 'UNSAFE_BOX_THEME_SCOPE',
                    nodeId: n.id,
                    property,
                    problem: 'invalid-property-name',
                  });
                } else if (!isSafeThemeScopeValue(value)) {
                  defects.push({
                    code: 'UNSAFE_BOX_THEME_SCOPE',
                    nodeId: n.id,
                    property,
                    problem: 'unsafe-css-value',
                  });
                }
              }
            }
            const seenKeys = new Set<BoxKey>();
            for (const kb of layout.spec.keyBindings ?? []) {
              if (seenKeys.has(kb.key)) {
                defects.push({
                  code: 'DUPLICATE_BOX_KEY_BINDING',
                  nodeId: n.id,
                  key: kb.key,
                });
              } else {
                seenKeys.add(kb.key);
              }
            }
            layout.spec.children.forEach(walk);
            break;
          }
          case 'SplitPanel':
            checkSplitPanel(n.id, layout.spec);
            layout.spec.children.forEach(walk);
            break;
          case 'Stepper':
          case 'SummaryList':
          case 'ScrollArea':
            layout.spec.children.forEach(walk);
            break;
        }
        break;
      }
      case 'Display':
        // A leaf for tree-walk purposes (form fields / columns are not Nodes).
        if (k.display.kind === 'Drawing') {
          checkDrawingManipulation(n.id, k.display.spec);
          checkDrawingHandles(n.id, k.display.spec);
        } else if (k.display.kind === 'Embed') {
          const spec = k.display.spec;
          const hasSrc = spec.src !== undefined;
          const hasSrcDoc = spec.srcDoc !== undefined;
          if (hasSrc && hasSrcDoc) {
            defects.push({
              code: 'EMBED_SOURCE_SHAPE',
              nodeId: n.id,
              sourceKind: 'both-set',
            });
          } else if (!hasSrc && !hasSrcDoc) {
            defects.push({
              code: 'EMBED_SOURCE_SHAPE',
              nodeId: n.id,
              sourceKind: 'neither-set',
            });
          }
          if (spec.srcDoc !== undefined) {
            if (spec.permissions.length > 0) {
              defects.push({
                code: 'EMBED_INLINE_PERMISSIONS_DISALLOWED',
                nodeId: n.id,
              });
            }
            const unsafeReason = findSrcDocUnsafeReason(spec.srcDoc);
            if (unsafeReason !== undefined) {
              const construct = unsafeReason.includes('<script>')
                ? 'script-element'
                : unsafeReason.includes('event-handler')
                  ? 'inline-event-handler'
                  : 'script-protocol';
              defects.push({
                code: 'EMBED_UNSAFE_SRCDOC',
                nodeId: n.id,
                construct,
              });
            }
          }
        }
        break;
      case 'Visualisation': {
        // Also a tree-walk leaf — a grid's columns are not Nodes — but the grid
        // spec carries one invariant above the type level.
        //
        // FUARAN090 (Phase 663, widened by Phase 863): `editable: true` means
        // something only when the whole-rows write has a destination. Asked
        // through the same two-step the renderer resolves — a declared
        // `editStateKey` wins, else the grid's own `source` when that source is
        // directly a `State` binding — so the rule and the render agree by
        // construction rather than by two people writing the same condition.
        const vis = k.visualisation;
        if (vis.kind === 'Chart') {
          onReader?.(n.id, { reader: 'Chart', source: vis.spec.source as Binding<unknown> });
          checkChartGrounding(n.id, vis.spec);
          checkChartHandles(n.id, vis.spec);
          checkChartMarks(n.id, vis.spec);
        }
        if (vis.kind === 'Grid') {
          const spec = vis.spec;
          onReader?.(n.id, { reader: 'DataGrid', source: spec.source as Binding<unknown> });
          checkActionColumns(n.id, spec);
          checkTreeGridFields(n.id, spec);
          checkGridGrounding(n.id, spec);
          const destination = spec.editStateKey !== undefined || spec.source.kind === 'State';
          if (spec.editable && !destination) {
            defects.push({ code: 'INERT_EDITABLE_GRID', nodeId: n.id });
          }
        }
        break;
      }
      case 'Input': {
        // FUARAN069 (Phase 426): an interactive input whose handler is omitted
        // needs a writable value binding for the write-back default to target.
        // Filter chips are exempt — a handler-free chip always writes its own
        // `$filters.<name>` (Phase 423).
        const input = k.input;
        const checkSlider = (fieldId: string, fk: FormFieldKind<TMsg>): void => {
          if (fk.kind !== 'Slider') return;
          const boundsFinite = Number.isFinite(fk.min) && Number.isFinite(fk.max);
          if (!boundsFinite) {
            defects.push({
              code: 'SLIDER_INVALID_BOUNDS',
              nodeId: n.id,
              fieldId,
              reason: 'min and max must be finite numbers',
            });
          } else if (fk.min >= fk.max) {
            defects.push({
              code: 'SLIDER_INVALID_BOUNDS',
              nodeId: n.id,
              fieldId,
              reason: 'min must be strictly less than max',
            });
          }
          if (fk.step !== undefined && (!Number.isFinite(fk.step) || fk.step <= 0)) {
            defects.push({
              code: 'SLIDER_INVALID_BOUNDS',
              nodeId: n.id,
              fieldId,
              reason: 'step must be a finite positive number',
            });
          }
          if (
            boundsFinite &&
            fk.min < fk.max &&
            fk.value.kind === 'Static' &&
            (!Number.isFinite(fk.value.value) || fk.value.value < fk.min || fk.value.value > fk.max)
          ) {
            defects.push({
              code: 'SLIDER_VALUE_OUT_OF_RANGE',
              nodeId: n.id,
              fieldId,
              value: fk.value.value,
              min: fk.min,
              max: fk.max,
            });
          }
        };
        if (input.kind === 'Form') {
          for (const field of input.spec.fields) {
            const fk = field.kind;
            checkSlider(field.id, fk);
            // Every form-field kind carries one change handler, `onChange`
            // (Phase 2177 — Checkbox and Toggle included).
            if (fk.onChange === undefined && !isWriteBackTarget(fk.value)) {
              defects.push({
                code: 'INERT_CONTROL',
                nodeId: n.id,
                control: `FormField(${field.id})`,
              });
            }
          }
        } else if (input.kind === 'Filters') {
          for (const chip of input.specs) {
            checkSlider(chip.name, chip.field);
          }
        } else if (input.kind === 'Select') {
          const spec = input.spec;
          if (spec.multiple === true) {
            const valuesLive = spec.values !== undefined && isWriteBackTarget(spec.values);
            if (spec.onChangeMulti === undefined && !valuesLive) {
              defects.push({ code: 'INERT_CONTROL', nodeId: n.id, control: 'Select(multiple)' });
            }
          } else if (
            spec.onChange === undefined &&
            (spec.value === undefined || !isWriteBackTarget(spec.value))
          ) {
            defects.push({ code: 'INERT_CONTROL', nodeId: n.id, control: 'Select' });
          }
        } else if (input.kind === 'Button') {
          checkButtonMenu(n.id, input.spec);
        }
        break;
      }
      case 'Custom':
        if (k.moduleId === '' || k.componentId === '') {
          defects.push({
            code: 'EMPTY_CUSTOM_KIND_IDENTIFIER',
            moduleId: k.moduleId,
            componentId: k.componentId,
          });
        }
        break;
      case 'ErrorBoundary':
        walk(k.spec.child);
        walk(k.spec.fallback);
        break;
      case 'Switch': {
        // FUARAN083 (Phase 392, widened by 768): an empty-key State selector is
        // ungrounded; any other Binding names its source and is grounded by
        // construction.
        if (k.spec.on.kind === 'State' && k.spec.on.key === '') {
          defects.push({ code: 'UNGROUNDED_SWITCH_STATE_KEY', nodeId: n.id });
        }
        // FUARAN082 (Phase 392): duplicate match values make the later case
        // dead (first-match-wins). One finding at EACH case after the first
        // that repeats a value (WIRE_FORMAT §27.8.2): the count of findings is
        // the count of cases to change.
        //
        // Phase 1535 — over the MATCH cases only. Two predicate cases are not
        // duplicates of each other: `when` carries a binding, two bindings that
        // happen to be equal today may resolve differently tomorrow, and
        // structural equality of two predicates is not the question this rule
        // asks. FUARAN147 below is the shape rule for the case itself.
        const seen = new Set<string>();
        k.spec.cases.forEach((c, i) => {
          if (c.match !== undefined && c.when !== undefined)
            defects.push({
              code: 'SWITCH_CASE_SELECTOR_SHAPE',
              nodeId: n.id,
              caseIndex: i,
              bothPresent: true,
            });
          else if (c.match === undefined && c.when === undefined)
            defects.push({
              code: 'SWITCH_CASE_SELECTOR_SHAPE',
              nodeId: n.id,
              caseIndex: i,
              bothPresent: false,
            });
          if (c.match !== undefined) {
            if (seen.has(c.match))
              defects.push({ code: 'DUPLICATE_SWITCH_MATCH', nodeId: n.id, match: c.match });
            seen.add(c.match);
          }
          walk(c.child);
        });
        walk(k.spec.default);
        break;
      }
      case 'FragmentDecl':
        walk(k.spec.body);
        break;
      case 'FragmentRef':
        // A slot argument's tree is part of the document that carries it
        // (WIRE_FORMAT 8.1, Phase 2858): its ids share the document's one id
        // space and every rule judges it. Walked in ordinal key order, the
        // wire's member order; a value argument holds no node.
        for (const name of Object.keys(k.spec.args).sort((x, y) => (x < y ? -1 : x > y ? 1 : 0))) {
          const arg = k.spec.args[name];
          if (arg?.kind === 'slot') walk(arg.tree);
        }
        break;
    }
    // The envelope's nodes (WIRE_FORMAT 8.1): the author-declared `fallback`
    // and the `state` alternatives are walked, and their ids share the
    // document's one id space, so a repeated id there is a DUPLICATE_NODE_ID
    // like any other (the corpus vector validate-duplicate-id-in-the-node-envelope).
    if (n.fallback !== undefined) walk(n.fallback);
    if (n.state.onEmpty !== undefined) walk(n.state.onEmpty);
    if (n.state.onLoading !== undefined) walk(n.state.onLoading);

    if (isNonHiddenMain) {
      mainDepth--;
      activeMainId = prevMainId;
    }
    if (selfHidden) hiddenDepth--;
  };

  walk(node);

  // A repeated id is one finding at EACH occurrence after the first
  // (WIRE_FORMAT §27.8.2): the count of findings is the count of nodes to
  // change. Each finding names the id and carries the total `count`.
  for (const [id, count] of nodeIdCounts) {
    for (let k = 1; k < count; k++) {
      defects.push({ code: 'DUPLICATE_NODE_ID', id, count });
    }
  }

  // FUARAN110 — a reference naming a node the tree does not carry.
  //
  // Judged against the ids THIS walk recorded. A second named divergence from
  // the reference, which judges against its cross-tree binding walk's node map:
  // that walk is machinery this host does not have, and the two universes agree
  // on everything a reference can honestly name. Where they could differ is a
  // boundary neither walk crosses (a fragment reference's body), and there both
  // answer "not in this tree", which is the correct answer for a host-tree
  // reference into a separate id space.
  for (const use of accessibilityRefUses) {
    if (!nodeIdCounts.has(use.target)) {
      defects.push({
        code: 'DANGLING_ACCESSIBILITY_REFERENCE',
        nodeId: use.nodeId,
        slot: use.slot,
        target: use.target,
      });
    }
  }

  // FUARAN075 — a declared filter edge grounded in no chip. The scan runs from
  // the root once, after the walk has recorded what a node is.
  collectFilterEdges(node, node.id, new WeakSet<object>());

  for (const use of filterEdgeUses) {
    if (!filterDeclarations.has(use.name)) {
      defects.push({ code: 'DANGLING_FILTER_REFERENCE', nodeId: use.nodeId, name: use.name });
    }
  }

  return defects.length === 0
    ? { ok: true, value: node as ValidatedNode<TMsg> }
    : { ok: false, error: defects };
}

// ============================================================================
//  Phase 1889 — the binding-check report: every chart and grid, graded.
//
//  The port of the reference's `PreEmitValidate.bindingChecks`. The grounding
//  rules above say what is WRONG; they cannot say which readers were JUDGED —
//  a reader over a `Query`, a `State`, an undeclared `Ref` or a `pivot` passes
//  exactly as a proven-correct one does. This report separates the two: each
//  reader is graded `Checked` or `Unchecked` (with why), and each finding is
//  located by JSONPath into the canonical wire document and paired with the
//  schema the source does produce. It mints no code and changes no verdict.
//
//  Paths address the WIRE document, so the caller passes it: this package has
//  no encoder (that is `@fuaran-ui/ops`), and a path computed from the
//  in-memory shape would address a document nobody receives. The call is
//  `bindingChecks(tree, JSON.parse(encodeNode(tree)))`.
//
//  ONE NAMED DIVERGENCE: a reader the document carries but this host's walk
//  does not reach is graded `NotReached` — the grounding rules did not judge it
//  either, and saying so is the honest answer. The reference's walk reaches
//  every node its encoder emits, so it never produces this grade.
// ============================================================================

/** Why a reader could not be judged — a statement about its SOURCE. */
export type UncheckedReason =
  /** A Transform whose produced column set is open (`why` is the walk's own sentence). */
  | { readonly kind: 'OpenSchema'; readonly why: string }
  /** A live Transform: its table is a decode-time snapshot. */
  | { readonly kind: 'LiveSource' }
  /** Not a Transform at all; `sourceKind` is the source binding's wire `$type`. */
  | { readonly kind: 'NoStaticSchema'; readonly sourceKind: string }
  /** A grid carrying `staticRows`: its rows are in the tree. */
  | { readonly kind: 'StaticRows' }
  /** This host's walk does not reach the reader (see the divergence above). */
  | { readonly kind: 'NotReached' };

export type BindingGrade =
  | { readonly kind: 'Checked' }
  | { readonly kind: 'Unchecked'; readonly reason: UncheckedReason };

/** One produced column; `type` absent where data-dependent. */
export interface ProducedColumn {
  readonly name: string;
  readonly type?: ColumnType;
}

/** One grounding finding about a reader, located. */
export interface BindingDiagnostic {
  /** The FUARAN code (`FUARAN086` / `087` / `097` / `114`). */
  readonly code: string;
  /** JSONPath of the slot the finding is about. */
  readonly path: string;
  readonly defect: PreEmitDefect;
}

export interface BindingCheck {
  readonly nodeId: string;
  /** `Chart` or `DataGrid` — the wire kind name. */
  readonly reader: 'Chart' | 'DataGrid';
  /** JSONPath of the reader's `source` slot (a `staticRows` grid: that slot). */
  readonly path: string;
  readonly grade: BindingGrade;
  readonly produced: readonly ProducedColumn[];
  readonly diagnostics: readonly BindingDiagnostic[];
}

type JsonObject = { readonly [k: string]: unknown };

const isObject = (v: unknown): v is JsonObject =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Every Chart / DataGrid node object in the document, in document order, with its path. */
const readerObjects = (
  doc: unknown,
): { id: string; reader: 'Chart' | 'DataGrid'; path: string; kind: JsonObject }[] => {
  const found: { id: string; reader: 'Chart' | 'DataGrid'; path: string; kind: JsonObject }[] = [];
  const go = (path: string, v: unknown): void => {
    if (Array.isArray(v)) {
      v.forEach((child, i) => go(`${path}[${i}]`, child));
    } else if (isObject(v)) {
      const kind = v['kind'];
      if (typeof v['id'] === 'string' && isObject(kind)) {
        const t = kind['$type'];
        if (t === 'Chart' || t === 'DataGrid') found.push({ id: v['id'], reader: t, path, kind });
      }
      // A member is `.name` as written, whatever its spelling (WIRE_FORMAT
      // §29.3: there is no quoted segment); an index is always bracketed.
      for (const [k, child] of Object.entries(v)) go(`${path}.${k}`, child);
    }
  };
  go('$', doc);
  return found;
};

/** The slots a finding of rule `rule` can be about, in that rule's reading order. */
const referenceSlots = (
  rule: string,
  reader: 'Chart' | 'DataGrid',
  kindPath: string,
  kind: JsonObject,
): { field: string; path: string }[] => {
  const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
  if (reader === 'Chart') {
    const xf = str(kind['xField']);
    const x = xf === undefined ? [] : [{ field: xf, path: `${kindPath}.xField` }];
    const slot = (v: unknown, path: string): { field: string; path: string }[] => {
      const field = str(v);
      return field === undefined ? [] : [{ field, path: `${kindPath}.${path}` }];
    };
    // Phase 3126 — a chart that states its series one by one names them there.
    const seriesRaw = kind['series'];
    const yRaw = kind['yFields'];
    const ys = Array.isArray(seriesRaw)
      ? seriesRaw.flatMap((s, i) => (isObject(s) ? slot(s['field'], `series[${i}].field`) : []))
      : Array.isArray(yRaw)
        ? yRaw.flatMap((y, i) => slot(y, `yFields[${i}]`))
        : [];
    const temporal = kind['xScale'] === 'Temporal' || kind['xScale'] === 'Instant';
    const numericX = kind['kind'] === 'Histogram' || (kind['kind'] === 'Scatter' && !temporal);
    if (rule === 'FUARAN097') return x;
    if (rule === 'FUARAN087') return [...(numericX ? x : []), ...ys];
    return [...x, ...ys];
  }
  const colsRaw = kind['columns'];
  const cellTypeOf = (c: JsonObject): string | undefined => {
    const k = c['kind'];
    return isObject(k) ? str(k['$type']) : undefined;
  };
  // Phase 1909 — FUARAN114's TonedPill sub-case names the cell's OWN field.
  if (rule === 'FUARAN114-pill')
    return Array.isArray(colsRaw)
      ? colsRaw.flatMap((c, i) => {
          if (!isObject(c) || cellTypeOf(c) !== 'TonedPill') return [];
          const k = c['kind'] as JsonObject;
          const f = str(k['field']);
          return f === undefined
            ? []
            : [{ field: f, path: `${kindPath}.columns[${i}].kind.field` }];
        })
      : [];
  // An action column's field is never grounded, so it is no slot a finding is about.
  const cols = Array.isArray(colsRaw)
    ? colsRaw.flatMap((c, i) => {
        if (!isObject(c)) return [];
        const t = cellTypeOf(c);
        if (t === 'Button' || t === 'ButtonGroup') return [];
        const f = str(c['field']);
        return f === undefined ? [] : [{ field: f, path: `${kindPath}.columns[${i}].field` }];
      })
    : [];
  const rk = str(kind['rowKeyField']);
  const pk = str(kind['parentKeyField']);
  return [
    ...cols,
    ...(rk === undefined ? [] : [{ field: rk, path: `${kindPath}.rowKeyField` }]),
    ...(pk === undefined || pk.trim().length === 0
      ? []
      : [{ field: pk, path: `${kindPath}.parentKeyField` }]),
  ];
};

/** The FUARAN code and the reader a grounding defect is about, or undefined for any other defect. */
const groundingOf = (
  d: PreEmitDefect,
):
  | { code: string; rule?: string; reader: 'Chart' | 'DataGrid'; nodeId: string; field: string }
  | undefined => {
  switch (d.code) {
    case 'CHART_FIELD_UNGROUNDED':
      return { code: 'FUARAN086', reader: 'Chart', nodeId: d.nodeId, field: d.field };
    case 'CHART_FIELD_TYPE_MISMATCH':
      return { code: 'FUARAN087', reader: 'Chart', nodeId: d.nodeId, field: d.field };
    case 'CHART_TEMPORAL_X_NOT_DATE':
      return { code: 'FUARAN097', reader: 'Chart', nodeId: d.nodeId, field: d.field };
    case 'GRID_FIELD_UNGROUNDED':
      return { code: 'FUARAN114', reader: 'DataGrid', nodeId: d.nodeId, field: d.field };
    case 'GRID_PILL_FIELD_UNGROUNDED':
      return {
        code: 'FUARAN114',
        rule: 'FUARAN114-pill',
        reader: 'DataGrid',
        nodeId: d.nodeId,
        field: d.field,
      };
    default:
      return undefined;
  }
};

/**
 * Every chart and grid in `node`, graded, with the grounding findings about each
 * located by JSONPath into `document` — the node's canonical wire JSON, parsed —
 * and paired with the schema its source produces. A repeated node id is
 * reported once, at its first occurrence.
 */
export function bindingChecks<TMsg>(node: Node<TMsg>, document: unknown): readonly BindingCheck[] {
  const reached = new Map<string, ReachedReader>();
  const result = runPreEmit(node, (id, r) => {
    if (!reached.has(id)) reached.set(id, r);
  });
  const findings = result.ok ? [] : result.error;
  const seen = new Set<string>();

  return readerObjects(document)
    .filter((r) => {
      if (seen.has(r.id)) return false;
      seen.add(r.id);
      return true;
    })
    .map(({ id, reader, path, kind }) => {
      const kindPath = `${path}.kind`;
      const staticRows = reader === 'DataGrid' && kind['staticRows'] !== undefined;
      let grade: BindingGrade;
      let produced: readonly ProducedColumn[] = [];
      const site = reached.get(id);
      if (staticRows) {
        grade = { kind: 'Unchecked', reason: { kind: 'StaticRows' } };
      } else if (site === undefined) {
        grade = { kind: 'Unchecked', reason: { kind: 'NotReached' } };
      } else if (site.source.kind === 'Transform' && site.source.source.kind === 'Live') {
        grade = { kind: 'Unchecked', reason: { kind: 'LiveSource' } };
      } else if (site.source.kind === 'Transform') {
        const knowledge = producedSchemaOf(site.source) as SchemaKnowledge;
        produced = knowledge.columns;
        grade =
          knowledge.kind === 'Closed'
            ? { kind: 'Checked' }
            : { kind: 'Unchecked', reason: { kind: 'OpenSchema', why: knowledge.reason } };
      } else {
        const src = kind['source'];
        const t = isObject(src) && typeof src['$type'] === 'string' ? src['$type'] : 'absent';
        grade = { kind: 'Unchecked', reason: { kind: 'NoStaticSchema', sourceKind: t } };
      }

      const consumed = new Set<string>();
      const locate = (rule: string, field: string): string => {
        const slot = referenceSlots(rule, reader, kindPath, kind).find(
          (s) => s.field === field && !consumed.has(rule + s.path),
        );
        if (slot === undefined) return kindPath;
        consumed.add(rule + slot.path);
        return slot.path;
      };

      const diagnostics = findings.flatMap((d) => {
        const g = groundingOf(d);
        return g !== undefined && g.nodeId === id && g.reader === reader
          ? [{ code: g.code, path: locate(g.rule ?? g.code, g.field), defect: d }]
          : [];
      });

      return {
        nodeId: id,
        reader,
        path: kindPath + (staticRows ? '.staticRows' : '.source'),
        grade,
        produced,
        diagnostics,
      };
    });
}
