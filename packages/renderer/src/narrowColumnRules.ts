// ============================================================================
//  Phase 3221 — the reference stylesheet's narrow-screen column rules, as data.
//
//  Below 768px and again below 640px, the packaged stylesheets
//  (`css/fuaran.css`, `css/fuaran-mechanics.css`) reduce the column count of a
//  grid or masonry laid out from a count. A count rides inline, so each of
//  these rules is `!important`: they are the only `!important` declarations
//  under a `max-width` condition in either sheet. A page that explains or
//  previews the collapse reads these facts rather than matching the sheet's
//  selectors, which change whenever the rules are refined.
//
//  `test/narrowColumnRules.test.ts` holds the declaration and the sheets to
//  each other in both directions: every row is a rule in both sheets, every
//  `!important` declaration under a `max-width` condition in either sheet is a
//  row, and each row's `fromCount` is what its selector actually matches.
// ============================================================================

/** The layout a narrow-screen column rule acts on. */
export type NarrowColumnLayout = 'grid' | 'masonry';

/** One narrow-screen rule of the reference stylesheet that reduces a layout's column count. */
export interface NarrowColumnRule {
  /** The layout it acts on: a `Grid` (`.fuaran-layout-grid`) or a `Masonry` (`.fuaran-layout-masonry`). */
  readonly layout: NarrowColumnLayout;
  /** The rule's media condition, as the stylesheet serialises it. */
  readonly media: string;
  /** The widest viewport, in CSS px, at which the rule applies (`max-width` is inclusive). */
  readonly maxWidth: number;
  /** The property the rule sets. */
  readonly property: 'grid-template-columns' | 'column-count';
  /** The value it sets, as the stylesheet serialises it. */
  readonly value: string;
  /** Always `true`: the rule must beat the count the renderer writes inline. */
  readonly important: true;
  /** The number of columns the rule lays out. */
  readonly columns: number;
  /**
   * The smallest authored count the rule acts on; a layout from a smaller count
   * keeps its own. A grid whose `templateColumns` was declared is never reduced.
   */
  readonly fromCount: number;
}

const rows: readonly NarrowColumnRule[] = [
  {
    layout: 'grid',
    media: '(max-width: 768px)',
    maxWidth: 768,
    property: 'grid-template-columns',
    value: 'repeat(2, 1fr)',
    important: true,
    columns: 2,
    fromCount: 2,
  },
  {
    layout: 'masonry',
    media: '(max-width: 768px)',
    maxWidth: 768,
    property: 'column-count',
    value: '2',
    important: true,
    columns: 2,
    fromCount: 2,
  },
  {
    layout: 'grid',
    media: '(max-width: 640px)',
    maxWidth: 640,
    property: 'grid-template-columns',
    value: '1fr',
    important: true,
    columns: 1,
    fromCount: 1,
  },
  {
    layout: 'masonry',
    media: '(max-width: 640px)',
    maxWidth: 640,
    property: 'column-count',
    value: '1',
    important: true,
    columns: 1,
    fromCount: 1,
  },
];

/**
 * The reference stylesheet's narrow-screen column rules, in stylesheet order.
 * Where two apply at one width, the narrower (the later) decides.
 */
export const narrowColumnRules: readonly NarrowColumnRule[] = Object.freeze(
  rows.map((rule) => Object.freeze({ ...rule })),
);
