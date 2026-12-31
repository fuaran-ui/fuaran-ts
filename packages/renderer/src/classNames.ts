// ============================================================================
//  @fuaran-ui/renderer/classNames — the load-bearing class-name contract.
//
//  Shape-for-shape port of the class-name helpers in the F# reference
//  renderer's Theme module (toneVar / weightVar / emphasisVar / motionVar /
//  kindClass / nodeClassName). Class-name parity with the F# renderer is the
//  load-bearing acceptance property of Phase 77 — the packaged reference CSS
//  keys off these exact strings, so any drift here silently breaks styling.
// ============================================================================

import type {
  ToneVariant,
  StyleWeight,
  Emphasis,
  ImageAspect,
  StyleRole,
  FontVoice,
  Appearance,
  SurfaceRole,
  TextDirection,
  BoxRole,
  LayoutKind,
  Motion,
  NodeKind,
  SemanticStyle,
  TrendPolarity,
} from '@fuaran-ui/schema';

/** Map a `ToneVariant` to its CSS-variable name root. */
export const toneVar = (tone: ToneVariant): string => {
  switch (tone) {
    case 'Default':
      return 'default';
    case 'Subdued':
      return 'subdued';
    case 'Brand':
      return 'brand';
    case 'Success':
      return 'success';
    case 'Warning':
      return 'warning';
    case 'Critical':
      return 'critical';
    case 'Info':
      return 'info';
  }
};

/**
 * Phase 867 — the `Metric` trend element's SENTIMENT, as the class-modifier
 * fragment (which is also the accessible label) paired with its visible glyph.
 *
 * Until this shipped, `.fuaran-metric-trend` carried exactly one class and the
 * reference stylesheet painted it `--fuaran-tone-success-fg` unconditionally,
 * so EVERY trend rendered as an improvement — in both directions, on every
 * host. Sentiment is `sign(trend) x polarity`, where `HigherIsBetter` is `+1`
 * and `LowerIsBetter` is `−1`: a positive product is an improvement, a negative
 * product a regression, a zero trend neither. So a falling wait time reads as an
 * improvement under `LowerIsBetter` and as a regression without it, and the
 * numeric text — its sign included — is identical in both. Polarity changes how
 * the number READS, never what it SAYS.
 *
 * `tone` is untouched — it colours the TILE and says how the reading STANDS;
 * this says which way the quantity MOVED. A host derives neither from the other,
 * and in particular NOTHING here writes back to `tone`: a renderer that inferred
 * "improving ⇒ tile is Success" would re-create in the render the exact
 * conflation the wire slot exists to remove.
 *
 * The glyphs are U+25B2, U+25BC and U+2192. They carry the sentiment on a
 * NON-COLOUR channel (WCAG 1.4.1 — colour alone fails), and the renderers hang
 * the fragment on the glyph as an `aria-label` so assistive technology hears
 * the sentiment without the numeric text being replaced by it. The glyph tracks
 * SENTIMENT, not the number's direction: under an inverted polarity the triangle
 * deliberately disagrees with the sign, and that disagreement is the visible
 * evidence the declaration was honoured.
 */
export const trendSentiment = (
  polarity: TrendPolarity,
  trend: number,
): readonly [string, string] => {
  const sentiment = trend * (polarity === 'LowerIsBetter' ? -1 : 1);
  if (sentiment > 0) return ['improving', '▲'] as const;
  if (sentiment < 0) return ['regressing', '▼'] as const;
  return ['unchanged', '→'] as const;
};

/**
 * Phase 1077 — map an `ImageAspect` token to its `fuaran-image-aspect-{suffix}`
 * class fragment, leading space included. `'Natural'` returns `''`: the default
 * emits NO class, so a pre-phase tree's class attribute is byte-identical.
 *
 * The token is deliberately not the CSS ratio. The stylesheet owns the
 * `aspect-ratio` value; the wire owns only which of the four boxes was asked
 * for, which is what keeps an author-supplied number out of a style attribute.
 */
export const imageAspectClass = (aspect: ImageAspect): string => {
  switch (aspect) {
    case 'Square':
      return ' fuaran-image-aspect-square';
    case 'FourThree':
      return ' fuaran-image-aspect-four-three';
    case 'ThreeTwo':
      return ' fuaran-image-aspect-three-two';
    case 'SixteenNine':
      return ' fuaran-image-aspect-sixteen-nine';
    case 'Natural':
      return '';
  }
};

/** Map a `StyleWeight` to its CSS-variable name root (padding / density). */
export const weightVar = (weight: StyleWeight): string => {
  switch (weight) {
    case 'Compact':
      return 'compact';
    case 'Standard':
      return 'standard';
    case 'Spacious':
      return 'spacious';
  }
};

/** Map an `Emphasis` to its CSS-variable name root (border / shadow / weight). */
export const emphasisVar = (emphasis: Emphasis): string => {
  switch (emphasis) {
    case 'Quiet':
      return 'quiet';
    case 'Normal':
      return 'normal';
    case 'Loud':
      return 'loud';
  }
};

/** Map a `Motion` token to its `fuaran-motion-{suffix}` class suffix (Phase 12.F). */
export const motionVar = (motion: Motion): string => {
  switch (motion) {
    case 'None':
      return 'none';
    case 'PulseDuringLoad':
      return 'pulse-during-load';
    case 'FadeInOnMount':
      return 'fade-in-on-mount';
    case 'SlideInFromBelow':
      return 'slide-in-from-below';
    case 'ShakeOnError':
      return 'shake-on-error';
    case 'RotateOnRefresh':
      return 'rotate-on-refresh';
    case 'SlideInFromRight':
      return 'slide-in-from-right';
    case 'ExpandCollapse':
      return 'expand-collapse';
    case 'CrossFade':
      return 'cross-fade';
    case 'SlideBetween':
      return 'slide-between';
  }
};

/**
 * Map a `StyleRole` to its `fuaran-role-{suffix}` class suffix (Phase 147).
 * `'None'` returns `undefined` — the default emits no fragment, so an existing
 * tree renders byte-identically.
 */
export const styleRoleVar = (role: StyleRole | undefined): string | undefined => {
  switch (role) {
    case undefined:
    case 'None':
      return undefined;
    case 'Eyebrow':
      return 'eyebrow';
    case 'Data':
      return 'data';
    case 'Lede':
      return 'lede';
    case 'Caption':
      return 'caption';
  }
};

/**
 * Map a `FontVoice` to its `fuaran-voice-{suffix}` class suffix (Phase 147).
 * `'Default'` returns `undefined` (no fragment, byte-identical default).
 */
export const fontVoiceVar = (voice: FontVoice | undefined): string | undefined => {
  switch (voice) {
    case undefined:
    case 'Default':
      return undefined;
    case 'Display':
      return 'display';
    case 'Structural':
      return 'structural';
  }
};

/** Map an `Appearance` to its `fuaran-appearance-{suffix}` class suffix (Phase 3158); `'Auto'`/absent → undefined. */
export const appearanceVar = (appearance: Appearance | undefined): string | undefined => {
  switch (appearance) {
    case undefined:
    case 'Auto':
      return undefined;
    case 'Plain':
      return 'plain';
    case 'Subtle':
      return 'subtle';
    case 'Outline':
      return 'outline';
    case 'Solid':
      return 'solid';
  }
};

/** Map a `SurfaceRole` to its `fuaran-surface-{suffix}` class suffix (Phase 3158); `'Auto'`/absent → undefined. */
export const surfaceRoleVar = (surface: SurfaceRole | undefined): string | undefined => {
  switch (surface) {
    case undefined:
    case 'Auto':
      return undefined;
    case 'Canvas':
      return 'canvas';
    case 'Region':
      return 'region';
    case 'Sunken':
      return 'sunken';
    case 'Chrome':
      return 'chrome';
    case 'Overlay':
      return 'overlay';
  }
};

/**
 * Map a `TextDirection` to its `fuaran-dir-{suffix}` class suffix (Phase 1472).
 * `'auto'` / absent returns `undefined` — no fragment, byte-identical default.
 *
 * The CLASS is what carries the ISOLATION. `dir` alone states a direction; the
 * reference stylesheet's `.fuaran-dir-ltr, .fuaran-dir-rtl { unicode-bidi:
 * isolate }` is what stops the surrounding bidirectional context reordering the
 * run. Stating it in the stylesheet rather than leaning on the user agent's own
 * `[dir]` rule is deliberate: the isolation is the whole point of the slot, and
 * it must not depend on which UA stylesheet a host happens to ship.
 */
export const textDirectionVar = (direction: TextDirection | undefined): string | undefined => {
  switch (direction) {
    case undefined:
    case 'auto':
      return undefined;
    case 'ltr':
      return 'ltr';
    case 'rtl':
      return 'rtl';
  }
};

/**
 * The `dir` attribute a declared `style.direction` emits (Phase 1696, §3.1
 * rule 1) — `undefined` for `'auto'` and for an absent member, which are the
 * same statement.
 *
 * The SECOND half of the contract, and separate from `textDirectionVar` above
 * because §3.1 states them as two obligations: the class isolates the run, this
 * states which way it reads. A host that emitted only the class passed every
 * codec fixture for the member while rendering an RTL document left-to-right —
 * which is exactly what this tier did until Phase 1696 declared the obligation
 * in the corpus roster and the gate could finally see it.
 *
 * `'auto'` emits nothing: this tier has NOT adopted the reference host's
 * `dir="auto"` isolation heuristic over runtime-bound display leaves, and
 * inventing one under a declaration slot would conflate two different claims.
 */
export const textDirectionAttr = (direction: TextDirection | undefined): string | undefined =>
  textDirectionVar(direction);

/**
 * The print-break class SUFFIX for a container's two Phase 1473 declarations —
 * the empty string when neither is declared, so every element a pre-1473
 * document produced carries a byte-identical class string.
 *
 * ONE helper, called from every container arm rather than a fragment assembled
 * per arm: the six `Box` arms would otherwise be six independent chances to
 * spell it differently, and the classes are what the reference stylesheet's
 * `@media print` block hooks against.
 */
export const printBreakClasses = (keepTogether: boolean, breakBefore: boolean): string =>
  (keepTogether ? ' fuaran-break-inside-avoid' : '') +
  (breakBefore ? ' fuaran-break-before-page' : '');

/**
 * The GRID's own two Phase 1473 declarations, on the same rule and separate from
 * the pair above because they name DIFFERENT boundaries: these hook rules at the
 * row and at the header row group, which live INSIDE the element the class sits
 * on, where the container pair applies to the element itself. Collapsing the two
 * into one helper would put four mutually-unrelated flags behind one name.
 */
export const gridPrintBreakClasses = (keepRowsTogether: boolean, repeatHeader: boolean): string =>
  (keepRowsTogether ? ' fuaran-grid-rows-together' : '') +
  (repeatHeader ? ' fuaran-grid-repeat-header' : '');

/**
 * The fact a layout grid states beside `fuaran-layout-grid` for the narrow-screen
 * rules, which cannot read its template (inline, or a generated class under a
 * strict content policy): ` fuaran-layout-grid-declared` when its
 * `templateColumns` was declared (the author's answer, left as written at every
 * width), else ` fuaran-layout-grid-single` for a count of one (never widened),
 * else nothing. The F# reference renderer's `Css.gridFact`.
 */
export const gridFact = (declared: boolean, cols: number): string =>
  declared ? ' fuaran-layout-grid-declared' : cols === 1 ? ' fuaran-layout-grid-single' : '';

/** ` fuaran-layout-masonry-single` for a masonry of one column, never widened, else nothing. */
export const masonryFact = (cols: number): string =>
  cols === 1 ? ' fuaran-layout-masonry-single' : '';

/**
 * Phase 1701 - the row-action affordance marker on a data-bound grid row.
 *
 * The reference stylesheet's pointer rule keys on THIS class rather than on
 * `.fuaran-grid-row:hover` / `.fuaran-table-row:hover`, so a pointer promises
 * interactivity exactly where the document declared a row action and nowhere
 * else. A grid that declares none keeps the hover background and the ordinary
 * arrow, which is what its rows are: content.
 *
 * Emitted on the BOUND leg only, and that is a property of the format rather
 * than of this renderer (WIRE_FORMAT.md 3.6.24): a `staticRows` grid honours no
 * row action in any tier, so its rows carry no marker whatever the grid
 * declares.
 *
 * The leading space matches `gridPrintBreakClasses` above: the caller appends
 * the fragment to a base class string.
 */
export const gridRowInteractiveClass = (hasRowAction: boolean): string =>
  hasRowAction ? ' fuaran-grid-row-interactive' : '';

/** Map a `ToneVariant` to its `fuaran-badge-{x}` class fragment (`Default`/`Subdued`/unset -> `'neutral'`). */
export const badgeVariantClass = (tone: ToneVariant | undefined): string =>
  tone === undefined || tone === 'Default' || tone === 'Subdued' ? 'neutral' : tone.toLowerCase();

/** Map `SemanticStyle` (`appearance` + `tone`) to its `fuaran-button-{x}` class fragment. */
export const buttonVariantClass = (
  appearance: Appearance | undefined,
  tone: ToneVariant | undefined,
): string => {
  if (appearance === 'Solid') return tone === 'Critical' ? 'destructive' : 'primary';
  if (appearance === 'Plain') return 'tertiary';
  return 'secondary';
};

/** Map a `StyleRole` to its ` fuaran-heading-{x}` modifier (`''` for `None` / `Data` / unset). */
export const headingVariantClass = (role: StyleRole | undefined): string =>
  role === 'Eyebrow'
    ? ' fuaran-heading-eyebrow'
    : role === 'Caption'
      ? ' fuaran-heading-caption'
      : role === 'Lede'
        ? ' fuaran-heading-lead'
        : '';

/**
 * The semantic-style className fragment attached to every Fuaran-rendered
 * element — stable shape regardless of component kind. The Phase 147
 * `role`/`voice` fragments are appended only when non-default, so a tree
 * authored before those fields existed yields the identical class string.
 */
export const styleClassName = (style: SemanticStyle): string => {
  const base = `fuaran-node fuaran-tone-${toneVar(style.tone)} fuaran-weight-${weightVar(
    style.weight,
  )} fuaran-emphasis-${emphasisVar(style.emphasis)}`;
  const role = styleRoleVar(style.role);
  const voice = fontVoiceVar(style.voice);
  const appearance = appearanceVar(style.appearance);
  const surface = surfaceRoleVar(style.surface);
  // Phase 1472 — appended LAST, after the Phase 147 / Phase 3158 pairs, so every
  // class string a pre-1472 or pre-3158 default document produced is byte-identical.
  const direction = textDirectionVar(style.direction);
  return [
    base,
    role && `fuaran-role-${role}`,
    voice && `fuaran-voice-${voice}`,
    appearance && `fuaran-appearance-${appearance}`,
    surface && `fuaran-surface-${surface}`,
    direction && `fuaran-dir-${direction}`,
  ]
    .filter(Boolean)
    .join(' ');
};

/**
 * Sanitize a moduleId / componentId fragment for use inside a class name
 * (WIRE_FORMAT 25.7): every UTF-16 unit outside `[a-zA-Z0-9_-]` becomes `-`,
 * one for one. Case and `_` are kept and a run is not collapsed: the reference
 * host's rule, which this host adopted in Phase 2917 (it lowercased and
 * collapsed runs before).
 *
 * The one copy in this package, shared by `kindClass` and the `Custom` arm's
 * plans (Phase 2916); not re-exported by the package.
 */
export const sanitiseClassFragment = (raw: string): string => raw.replace(/[^a-zA-Z0-9_-]/g, '-');

const layoutKindClass: Record<string, string> = {
  SplitPanel: 'fuaran-kind-split-panel',
  Tabs: 'fuaran-kind-tabs',
  Stepper: 'fuaran-kind-stepper',
  SummaryList: 'fuaran-kind-summary-list',
  Disclosure: 'fuaran-kind-disclosure',
  Modal: 'fuaran-kind-modal',
  ScrollArea: 'fuaran-kind-scroll-area',
};

/** HTML landmark tag + `.fuaran-box-{role}` CSS class for each `BoxRole` (Phase 3159, D78). */
export const boxRoleTagAndClass = (
  role: BoxRole,
): readonly ['div' | 'section' | 'main' | 'nav' | 'aside' | 'header' | 'footer', string] => {
  switch (role) {
    case 'Group':
      return ['div', 'fuaran-box-group'];
    case 'Section':
      return ['section', 'fuaran-box-section'];
    case 'Main':
      return ['main', 'fuaran-box-main'];
    case 'Navigation':
      return ['nav', 'fuaran-box-navigation'];
    case 'Aside':
      return ['aside', 'fuaran-box-aside'];
    case 'Header':
      return ['header', 'fuaran-box-header'];
    case 'Footer':
      return ['footer', 'fuaran-box-footer'];
  }
};

/**
 * The per-kind class hook for the unified `Box` container (Phase 390 + D78),
 * derived orthogonally from layout mode: Auto → dashboard; Grid → grid-layout;
 * Masonry → masonry; Flex → stack. Mirrors the F# `kindClass` Box arm.
 */
const boxKindClass = (layout: Extract<LayoutKind<unknown>, { kind: 'Box' }>): string => {
  const mode = layout.spec.layout;
  if (mode.kind === 'Auto') return 'fuaran-kind-dashboard';
  if (mode.kind === 'Grid') return 'fuaran-kind-grid-layout';
  // Phase 1082 — its own hook, not the grid's: the two modes fill in
  // different directions, so a host styling "the grid container" must not
  // catch both.
  if (mode.kind === 'Masonry') return 'fuaran-kind-masonry';
  return 'fuaran-kind-stack';
};

const displayKindClass: Record<string, string> = {
  Heading: 'fuaran-kind-heading',
  LabelValueRow: 'fuaran-kind-label-value-row',
  Fact: 'fuaran-kind-fact',
  Markdown: 'fuaran-kind-markdown',
  Text: 'fuaran-kind-text',
  Metric: 'fuaran-kind-metric',
  Badge: 'fuaran-kind-badge',
  Link: 'fuaran-kind-link',
  Image: 'fuaran-kind-image',
  List: 'fuaran-kind-list',
  Toast: 'fuaran-kind-toast',
  CodeBlock: 'fuaran-kind-code-block',
  Math: 'fuaran-kind-math',
  Sparkline: 'fuaran-kind-sparkline',
  Callout: 'fuaran-kind-callout',
  Progress: 'fuaran-kind-progress',
  Skeleton: 'fuaran-kind-skeleton',
  Icon: 'fuaran-kind-icon',
  Divider: 'fuaran-kind-divider',
};

const inputKindClass: Record<string, string> = {
  Form: 'fuaran-kind-form',
  Filters: 'fuaran-kind-filters',
  Button: 'fuaran-kind-button',
  Toggle: 'fuaran-kind-toggle',
  FileUpload: 'fuaran-kind-file-upload',
  Select: 'fuaran-kind-select',
};

const visKindClass: Record<string, string> = {
  Grid: 'fuaran-kind-grid',
  Chart: 'fuaran-kind-chart',
  Table: 'fuaran-kind-table',
  Map: 'fuaran-kind-map',
};

/** Per-`NodeKind` class fragment (e.g. `fuaran-kind-metric`). */
export const kindClass = (kind: NodeKind<unknown>): string => {
  switch (kind.kind) {
    case 'Layout':
      return kind.layout.kind === 'Box'
        ? boxKindClass(kind.layout)
        : (layoutKindClass[kind.layout.kind] ?? 'fuaran-kind-layout');
    case 'Display':
      return displayKindClass[kind.display.kind] ?? 'fuaran-kind-display';
    case 'Input':
      return inputKindClass[kind.input.kind] ?? 'fuaran-kind-input';
    case 'Visualisation':
      return visKindClass[kind.visualisation.kind] ?? 'fuaran-kind-visualisation';
    case 'Custom':
      return `fuaran-kind-custom fuaran-custom-${sanitiseClassFragment(
        kind.moduleId,
      )}-${sanitiseClassFragment(kind.componentId)}`;
    case 'ErrorBoundary':
      return 'fuaran-kind-error-boundary';
    case 'Switch':
      return 'fuaran-kind-switch';
    case 'FragmentDecl':
      return 'fuaran-kind-fragment-decl';
    case 'FragmentRef':
      return 'fuaran-kind-fragment-ref';
    case 'Mount':
      return 'fuaran-kind-mount';
  }
};

/** Compose the full className for a node: kind class + semantic style. */
export const nodeClassName = (kind: NodeKind<unknown>, style: SemanticStyle): string =>
  `${kindClass(kind)} ${styleClassName(style)}`;
