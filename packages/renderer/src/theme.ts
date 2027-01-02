// ============================================================================
//  @fuaran-ui/renderer/theme — typed Theme record + themeToCss bridge.
//
//  A typed CSS-variable bundle the renderer projects to a `:root { … }`
//  block (or injects as inline custom properties at the render root). Bijective
//  over all 191 `:root` stems with the F# `Fuaran.UI` / `Theme` record,
//  `fuaran-reference.css` (`css/fuaran.css`), and `Fuaran.UI.ColourDesigner`
//  (122 surface/tone/state + 42 scale/typography/geometry/charts + 27 design-
//  studio tokens = 191).
//  `defaultTheme` carries values aligned with the packaged reference CSS so
//  `<FuaranRenderer theme={defaultTheme}>` reproduces the default look without
//  importing the stylesheet.
// ============================================================================

import type { Node } from '@fuaran-ui/schema';
import {
  isFuaranCustomPropertyName,
  isSafeStyleContentValue,
  isSafeThemeScopeValue,
} from './sanitize.js';

/** A resolved CSS colour value (hex / oklch / any raw CSS colour string). */
export type ColorValue = string;

export interface SurfaceBaselines {
  readonly surfaceBg: ColorValue;
  readonly surfaceInk: ColorValue;
  readonly surfaceSecondaryInk: ColorValue;
  readonly surfaceMutedInk: ColorValue;
  readonly surfaceRule: ColorValue;
  readonly surfaceControlBorder: ColorValue;
  readonly focusRingColor: ColorValue;
  readonly selectionBg: ColorValue;
  readonly selectionFg: ColorValue;
  readonly selectionIndicator: ColorValue;
}

export interface ToneStops {
  readonly background: ColorValue;
  readonly foreground: ColorValue;
  readonly border: ColorValue;
  readonly outlineBorder: ColorValue;
  readonly solidBackground: ColorValue;
  readonly onSolid: ColorValue;
}

export interface Tones {
  readonly default: ToneStops;
  readonly subdued: ToneStops;
  readonly brand: ToneStops;
  readonly success: ToneStops;
  readonly warning: ToneStops;
  readonly critical: ToneStops;
  readonly info: ToneStops;
}

export interface ToneStateStops {
  readonly hoverBg: ColorValue;
  readonly activeBg: ColorValue;
  readonly hoverFg: ColorValue;
  readonly activeFg: ColorValue;
  readonly focusBorder: ColorValue;
  readonly hoverSolidBg: ColorValue;
  readonly activeSolidBg: ColorValue;
  readonly disabledBg: ColorValue;
  readonly disabledFg: ColorValue;
  readonly disabledBorder: ColorValue;
}

export interface ToneStates {
  readonly default: ToneStateStops;
  readonly subdued: ToneStateStops;
  readonly brand: ToneStateStops;
  readonly success: ToneStateStops;
  readonly warning: ToneStateStops;
  readonly critical: ToneStateStops;
  readonly info: ToneStateStops;
}

export interface Fonts {
  readonly display: string;
  readonly sans: string;
  readonly mono: string;
}

export interface Spacing {
  readonly xs: string;
  readonly sm: string;
  readonly md: string;
  readonly lg: string;
  readonly xl: string;
}

export interface FontScale {
  readonly xs: string;
  readonly sm: string;
  readonly base: string;
  readonly lg: string;
  readonly xl: string;
  readonly xxl: string;
  readonly xxxl: string;
}

export interface FontWeight {
  readonly regular: number;
  readonly medium: number;
  readonly semibold: number;
  readonly bold: number;
}

export interface LineHeight {
  readonly tight: number;
  readonly normal: number;
  readonly relaxed: number;
}

export interface Radius {
  readonly sm: string;
  readonly md: string;
  readonly lg: string;
  readonly full: string;
}

export interface ButtonSize {
  readonly padY: string;
  readonly padX: string;
  readonly fontSize: string;
}

export interface FocusRing {
  readonly width: string;
  readonly offset: string;
  readonly style: string;
}

export interface ChartTokens {
  readonly series: ReadonlyArray<ColorValue>;
  readonly positive: ColorValue;
  readonly negative: ColorValue;
  readonly neutral: ColorValue;
}

export interface AccentTokens {
  readonly subtleBg: ColorValue;
  readonly fg: ColorValue;
  readonly graphical: ColorValue;
  readonly outlineBorder: ColorValue;
  readonly solidBg: ColorValue;
  readonly onSolid: ColorValue;
}

export interface CodeSyntaxTokens {
  readonly bg: ColorValue;
  readonly fg: ColorValue;
  readonly keyword: ColorValue;
  readonly string: ColorValue;
  readonly number: ColorValue;
  readonly comment: ColorValue;
  readonly type: ColorValue;
  readonly punctuation: ColorValue;
}

export interface ControlHeights {
  readonly sm: string;
  readonly md: string;
  readonly lg: string;
}

export interface SectionAutoTokens {
  readonly sectionAutoBg: string;
  readonly sectionAutoBorderWidth: string;
  readonly sectionAutoBorderColor: string;
  readonly sectionAutoRuleTop: string;
  readonly sectionAutoShadow: string;
  readonly sectionAutoRadius: string;
  readonly sectionAutoPadding: string;
  readonly asideAutoRuleStart: string;
}

export interface Theme {
  readonly surfaces: SurfaceBaselines;
  readonly tones: Tones;
  readonly toneStates: ToneStates;
  readonly fonts: Fonts;
  readonly spacing: Spacing;
  readonly fontScale: FontScale;
  readonly fontWeight: FontWeight;
  readonly lineHeight: LineHeight;
  readonly radius: Radius;
  readonly buttonSize: ButtonSize;
  readonly borderWidth: string;
  readonly focusRing: FocusRing;
  readonly charts: ChartTokens;
  readonly accent: AccentTokens;
  readonly codeSyntax: CodeSyntaxTokens;
  readonly controlHeight: ControlHeights;
  readonly measure: string;
  readonly gutter: string;
  readonly sectionAuto: SectionAutoTokens;
}

const tonesInOrder = (tones: Tones): Array<readonly [string, ToneStops]> => [
  ['default', tones.default],
  ['subdued', tones.subdued],
  ['brand', tones.brand],
  ['success', tones.success],
  ['warning', tones.warning],
  ['critical', tones.critical],
  ['info', tones.info],
];

const toneStatesInOrder = (states: ToneStates): Array<readonly [string, ToneStateStops]> => [
  ['default', states.default],
  ['subdued', states.subdued],
  ['brand', states.brand],
  ['success', states.success],
  ['warning', states.warning],
  ['critical', states.critical],
  ['info', states.info],
];

/**
 * Phase 3029 — the floor every theme token meets on its way into a stylesheet:
 * the raw-`<style>`-content rule (`isSafeStyleContentValue` — no `;` `{` `}`
 * `\`, no C0, no `url(` or `expression(`, no `<` or `>`), plus a refused `/*`.
 * A comment opener is harmless in an attribute, but in a stylesheet an unclosed
 * one swallows every following declaration and the closing brace. A refused
 * token is the empty string, which both projections below omit, so the
 * variable falls back to the reference stylesheet's own value.
 */
const themeToken = (value: string): string =>
  isSafeStyleContentValue(value) && !value.includes('/*') ? value : '';

/**
 * Emit all 191 `[name, value]` CSS-variable pairs a Theme projects (stable order
 * matching `Fuaran.UI.Renderer.Theme.toCssVariables` and `fuaran.css` `:root`).
 * Every value has met `themeToken`'s floor; a refused one is `''`.
 */
export const themeToCssVariables = (theme: Theme): Array<readonly [string, string]> => {
  const s = theme.surfaces;
  const pairs: Array<readonly [string, string]> = [
    // Surface baselines (10)
    ['--fuaran-surface-bg', s.surfaceBg],
    ['--fuaran-surface-ink', s.surfaceInk],
    ['--fuaran-surface-secondary-ink', s.surfaceSecondaryInk],
    ['--fuaran-surface-muted-ink', s.surfaceMutedInk],
    ['--fuaran-surface-rule', s.surfaceRule],
    ['--fuaran-surface-control-border', s.surfaceControlBorder],
    ['--fuaran-focus-ring-color', s.focusRingColor],
    ['--fuaran-selection-bg', s.selectionBg],
    ['--fuaran-selection-fg', s.selectionFg],
    ['--fuaran-selection-indicator', s.selectionIndicator],
  ];

  // Idle tones (7 × 6 = 42)
  for (const [name, stops] of tonesInOrder(theme.tones)) {
    pairs.push([`--fuaran-tone-${name}-bg`, stops.background]);
    pairs.push([`--fuaran-tone-${name}-border`, stops.border]);
    pairs.push([`--fuaran-tone-${name}-fg`, stops.foreground]);
    pairs.push([`--fuaran-tone-${name}-outline-border`, stops.outlineBorder]);
    pairs.push([`--fuaran-tone-${name}-solid-bg`, stops.solidBackground]);
    pairs.push([`--fuaran-tone-${name}-on-solid`, stops.onSolid]);
  }

  // Tone interaction states (7 × 10 = 70; surface subtotal = 122)
  for (const [name, st] of toneStatesInOrder(theme.toneStates)) {
    pairs.push([`--fuaran-tone-${name}-hover-bg`, st.hoverBg]);
    pairs.push([`--fuaran-tone-${name}-active-bg`, st.activeBg]);
    pairs.push([`--fuaran-tone-${name}-hover-fg`, st.hoverFg]);
    pairs.push([`--fuaran-tone-${name}-active-fg`, st.activeFg]);
    pairs.push([`--fuaran-tone-${name}-focus-border`, st.focusBorder]);
    pairs.push([`--fuaran-tone-${name}-hover-solid-bg`, st.hoverSolidBg]);
    pairs.push([`--fuaran-tone-${name}-active-solid-bg`, st.activeSolidBg]);
    pairs.push([`--fuaran-tone-${name}-disabled-bg`, st.disabledBg]);
    pairs.push([`--fuaran-tone-${name}-disabled-fg`, st.disabledFg]);
    pairs.push([`--fuaran-tone-${name}-disabled-border`, st.disabledBorder]);
  }

  // Typography, scale, geometry, charts (42)
  pairs.push(['--fuaran-font-display', theme.fonts.display]);
  pairs.push(['--fuaran-font-sans', theme.fonts.sans]);
  pairs.push(['--fuaran-font-mono', theme.fonts.mono]);
  pairs.push(['--fuaran-text-xs', theme.fontScale.xs]);
  pairs.push(['--fuaran-text-sm', theme.fontScale.sm]);
  pairs.push(['--fuaran-text-base', theme.fontScale.base]);
  pairs.push(['--fuaran-text-lg', theme.fontScale.lg]);
  pairs.push(['--fuaran-text-xl', theme.fontScale.xl]);
  pairs.push(['--fuaran-text-2xl', theme.fontScale.xxl]);
  pairs.push(['--fuaran-text-3xl', theme.fontScale.xxxl]);
  pairs.push(['--fuaran-font-weight-regular', String(theme.fontWeight.regular)]);
  pairs.push(['--fuaran-font-weight-medium', String(theme.fontWeight.medium)]);
  pairs.push(['--fuaran-font-weight-semibold', String(theme.fontWeight.semibold)]);
  pairs.push(['--fuaran-font-weight-bold', String(theme.fontWeight.bold)]);
  pairs.push(['--fuaran-line-height-tight', String(theme.lineHeight.tight)]);
  pairs.push(['--fuaran-line-height-normal', String(theme.lineHeight.normal)]);
  pairs.push(['--fuaran-line-height-relaxed', String(theme.lineHeight.relaxed)]);
  pairs.push(['--fuaran-space-xs', theme.spacing.xs]);
  pairs.push(['--fuaran-space-sm', theme.spacing.sm]);
  pairs.push(['--fuaran-space-md', theme.spacing.md]);
  pairs.push(['--fuaran-space-lg', theme.spacing.lg]);
  pairs.push(['--fuaran-space-xl', theme.spacing.xl]);
  pairs.push(['--fuaran-radius-sm', theme.radius.sm]);
  pairs.push(['--fuaran-radius-md', theme.radius.md]);
  pairs.push(['--fuaran-radius-lg', theme.radius.lg]);
  pairs.push(['--fuaran-radius-full', theme.radius.full]);
  pairs.push(['--fuaran-border-width', theme.borderWidth]);
  pairs.push(['--fuaran-button-pad-y', theme.buttonSize.padY]);
  pairs.push(['--fuaran-button-pad-x', theme.buttonSize.padX]);
  pairs.push(['--fuaran-focus-ring-width', theme.focusRing.width]);
  pairs.push(['--fuaran-focus-ring-offset', theme.focusRing.offset]);
  theme.charts.series.forEach((c, idx) => {
    pairs.push([`--fuaran-chart-series-${idx + 1}`, c]);
  });
  pairs.push(['--fuaran-chart-positive', theme.charts.positive]);
  pairs.push(['--fuaran-chart-negative', theme.charts.negative]);
  pairs.push(['--fuaran-chart-neutral', theme.charts.neutral]);

  // Design Studio tokens (27)
  pairs.push(['--fuaran-accent-subtle-bg', theme.accent.subtleBg]);
  pairs.push(['--fuaran-accent-fg', theme.accent.fg]);
  pairs.push(['--fuaran-accent-graphical', theme.accent.graphical]);
  pairs.push(['--fuaran-accent-outline-border', theme.accent.outlineBorder]);
  pairs.push(['--fuaran-accent-solid-bg', theme.accent.solidBg]);
  pairs.push(['--fuaran-accent-on-solid', theme.accent.onSolid]);
  pairs.push(['--fuaran-code-bg', theme.codeSyntax.bg]);
  pairs.push(['--fuaran-code-fg', theme.codeSyntax.fg]);
  pairs.push(['--fuaran-code-keyword', theme.codeSyntax.keyword]);
  pairs.push(['--fuaran-code-string', theme.codeSyntax.string]);
  pairs.push(['--fuaran-code-number', theme.codeSyntax.number]);
  pairs.push(['--fuaran-code-comment', theme.codeSyntax.comment]);
  pairs.push(['--fuaran-code-type', theme.codeSyntax.type]);
  pairs.push(['--fuaran-code-punctuation', theme.codeSyntax.punctuation]);
  pairs.push(['--fuaran-control-height-sm', theme.controlHeight.sm]);
  pairs.push(['--fuaran-control-height-md', theme.controlHeight.md]);
  pairs.push(['--fuaran-control-height-lg', theme.controlHeight.lg]);
  pairs.push(['--fuaran-measure', theme.measure]);
  pairs.push(['--fuaran-gutter', theme.gutter]);
  pairs.push(['--fuaran-section-auto-bg', theme.sectionAuto.sectionAutoBg]);
  pairs.push(['--fuaran-section-auto-border-width', theme.sectionAuto.sectionAutoBorderWidth]);
  pairs.push(['--fuaran-section-auto-border-color', theme.sectionAuto.sectionAutoBorderColor]);
  pairs.push(['--fuaran-section-auto-rule-top', theme.sectionAuto.sectionAutoRuleTop]);
  pairs.push(['--fuaran-section-auto-shadow', theme.sectionAuto.sectionAutoShadow]);
  pairs.push(['--fuaran-section-auto-radius', theme.sectionAuto.sectionAutoRadius]);
  pairs.push(['--fuaran-section-auto-padding', theme.sectionAuto.sectionAutoPadding]);
  pairs.push(['--fuaran-aside-auto-rule-start', theme.sectionAuto.asideAutoRuleStart]);

  return pairs.map(([name, value]) => [name, themeToken(value)] as const);
};

/**
 * Project a Theme to a `:root { … }` CSS string, for a host to embed in a
 * `<style>` element.
 *
 * A refused token's declaration is OMITTED rather than emitted empty: `--x: ;`
 * is a valid empty value under the current custom-property grammar and would
 * override the reference stylesheet's `:root` value instead of falling back to
 * it. Last, `<` and `>` are written as CSS escapes, so the `<style>` element
 * cannot be ended from inside it even by a slot added later without the token
 * floor.
 */
/**
 * Phase 3343 — derive the `--fuaran-root-*` anchor custom-property name for a
 * `--fuaran-*` theme token so mount boundaries re-anchoring via
 * `var(--fuaran-root-<suffix>, <default>)` follow custom host `:root` themes.
 */
export const rootAnchorVarName = (name: string): string =>
  name.startsWith('--fuaran-') ? `--fuaran-root-${name.slice(9)}` : name;

export const themeToCss = (theme: Theme): string => {
  const validPairs = themeToCssVariables(theme).filter(([, value]) => value !== '');
  const body = validPairs.map(([name, value]) => `  ${name}: ${value};`).join('\n');
  const anchors = validPairs
    .map(([name, value]) => `  ${rootAnchorVarName(name)}: ${value};`)
    .join('\n');
  return `:root {\n${body}\n}\n:root {\n${anchors}\n}`
    .replaceAll('<', '\\3c ')
    .replaceAll('>', '\\3e ');
};

/**
 * Project a Theme to a React inline-style record (CSS custom properties). A
 * refused token is omitted, as in `themeToCss`: server rendering serialises
 * this record into a `style` attribute, where a `;` would have declared a
 * property the theme never named.
 */
export const themeToStyle = (theme: Theme): Record<string, string> => {
  const style: Record<string, string> = {};
  for (const [name, value] of themeToCssVariables(theme)) if (value !== '') style[name] = value;
  return style;
};

/**
 * Phase 3179 (D80) — derive the filtered `--fuaran-*` CSS custom-property
 * overrides for a full `Theme` and attach them as `themeScope` onto a `Box`
 * container node (or leave non-`Box` nodes unchanged).
 */
export const scopeBoxTheme = <TMsg>(theme: Theme, target: Node<TMsg>): Node<TMsg> => {
  if (target.kind.kind !== 'Layout' || target.kind.layout.kind !== 'Box') return target;
  const themeScope: Record<string, string> = {};
  for (const [name, value] of themeToCssVariables(theme)) {
    if (isFuaranCustomPropertyName(name) && isSafeThemeScopeValue(value)) {
      themeScope[name] = value;
    }
  }
  return {
    ...target,
    kind: {
      kind: 'Layout',
      layout: {
        kind: 'Box',
        spec: { ...target.kind.layout.spec, themeScope },
      },
    },
  };
};

let cachedDefaultThemeVars: ReadonlyMap<string, string> | undefined;

const defaultThemeVarMap = (): ReadonlyMap<string, string> => {
  if (cachedDefaultThemeVars === undefined) {
    const map = new Map<string, string>();
    for (const [name, value] of themeToCssVariables(defaultTheme)) {
      if (value !== '' && isFuaranCustomPropertyName(name) && isSafeThemeScopeValue(value)) {
        map.set(name, value);
      }
    }
    cachedDefaultThemeVars = map;
  }
  return cachedDefaultThemeVars;
};

const validThemeMap = (theme: Theme): Map<string, string> => {
  const map = new Map<string, string>();
  for (const [name, value] of themeToCssVariables(theme)) {
    if (value !== '' && isFuaranCustomPropertyName(name) && isSafeThemeScopeValue(value)) {
      map.set(name, value);
    }
  }
  return map;
};

/**
 * Phase 3343 — merge validated inner `Box.themeScope` declarations over an
 * outer lexical theme scope (inner keys override outer keys).
 */
export const mergeThemeScope = (
  outer: Readonly<Record<string, string>> | undefined,
  innerPairs: readonly (readonly [string, string])[],
): Readonly<Record<string, string>> | undefined => {
  if (innerPairs.length === 0) return outer;
  const merged: Record<string, string> = outer !== undefined ? { ...outer } : {};
  for (const [k, v] of innerPairs) merged[k] = v;
  return merged;
};

/**
 * Phase 3343 — deterministic sorted `(property, value)` declarations for an
 * active lexical `Box.themeScope` record. Empty when no scope is active.
 */
export const themeScopeDeclarations = (
  scope: Readonly<Record<string, string>> | undefined,
): Array<readonly [string, string]> => {
  if (scope === undefined) return [];
  const keys = Object.keys(scope).sort();
  if (keys.length === 0) return [];
  return keys.map((k) => [k, scope[k]!] as const);
};

/**
 * Phase 3343 — compute deterministic `--fuaran-*` re-anchor declarations for an
 * isolated `Mount` boundary.
 */
export const mountBoundaryReanchorDeclarations = (options: {
  readonly guestTheme?: Theme | undefined;
  readonly rootTheme?: Theme | undefined;
  readonly activeThemeScope?: Readonly<Record<string, string>> | undefined;
}): Array<readonly [string, string]> => {
  const { guestTheme, rootTheme, activeThemeScope } = options;
  if (guestTheme !== undefined) {
    const merged = validThemeMap(guestTheme);
    if (activeThemeScope !== undefined) {
      for (const k of Object.keys(activeThemeScope)) {
        if (!merged.has(k)) merged.set(k, 'initial');
      }
    }
    return [...merged.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  }
  const activeKeys = activeThemeScope === undefined ? [] : Object.keys(activeThemeScope).sort();
  if (activeKeys.length === 0) return [];
  const rootMap = rootTheme !== undefined ? validThemeMap(rootTheme) : undefined;
  const defaults = defaultThemeVarMap();
  return activeKeys.map((k) => {
    const rootVal = rootMap?.get(k);
    if (rootVal !== undefined) return [k, rootVal] as const;
    const defVal = defaults.get(k);
    if (defVal !== undefined) return [k, `var(${rootAnchorVarName(k)}, ${defVal})`] as const;
    return [k, 'initial'] as const;
  });
};

const mkToneStop = (
  background: string,
  foreground: string,
  border: string,
  outlineBorder: string,
  solidBackground: string,
  onSolid: string,
): ToneStops => ({ background, foreground, border, outlineBorder, solidBackground, onSolid });

const mkToneStateStop = (
  hoverBg: string,
  activeBg: string,
  hoverFg: string,
  activeFg: string,
  focusBorder: string,
  hoverSolidBg: string,
  activeSolidBg: string,
): ToneStateStops => ({
  hoverBg,
  activeBg,
  hoverFg,
  activeFg,
  focusBorder,
  hoverSolidBg,
  activeSolidBg,
  disabledBg: '#f3f4f6',
  disabledFg: '#6b7280',
  disabledBorder: '#d1d5db',
});

/** Default theme aligned with `Fuaran.UI.Defaults.theme` and the packaged 191-var reference CSS. */
export const defaultTheme: Theme = {
  surfaces: {
    surfaceBg: '#ffffff',
    surfaceInk: '#1f2937',
    surfaceSecondaryInk: '#636b79',
    surfaceMutedInk: '#636b79',
    surfaceRule: '#e5e7eb',
    surfaceControlBorder: '#d1d5db',
    focusRingColor: '#93c5fd',
    selectionBg: '#eff6ff',
    selectionFg: '#1d4ed8',
    selectionIndicator: '#1d4ed8',
  },
  tones: {
    default: mkToneStop('#ffffff', '#1f2937', '#e5e7eb', '#e5e7eb', '#1f2937', '#ffffff'),
    subdued: mkToneStop('#f3f4f6', '#636b79', '#d1d5db', '#d1d5db', '#6b7280', '#ffffff'),
    brand: mkToneStop('#eff6ff', '#1d4ed8', '#93c5fd', '#93c5fd', '#1d4ed8', '#ffffff'),
    success: mkToneStop('#ecfdf5', '#047857', '#6ee7b7', '#6ee7b7', '#047857', '#ffffff'),
    warning: mkToneStop('#fffbeb', '#b45309', '#fcd34d', '#fcd34d', '#b45309', '#ffffff'),
    critical: mkToneStop('#fef2f2', '#b91c1c', '#fca5a5', '#fca5a5', '#b91c1c', '#ffffff'),
    info: mkToneStop('#eff6ff', '#1e40af', '#93c5fd', '#93c5fd', '#1e40af', '#ffffff'),
  },
  toneStates: {
    default: mkToneStateStop(
      '#f9fafb',
      '#f3f4f6',
      '#111827',
      '#111827',
      '#93c5fd',
      '#16202f',
      '#0e1826',
    ),
    subdued: mkToneStateStop(
      '#e5e7eb',
      '#d1d5db',
      '#4b5563',
      '#374151',
      '#93c5fd',
      '#616876',
      '#575e6c',
    ),
    brand: mkToneStateStop(
      '#dbeafe',
      '#bfdbfe',
      '#1e40af',
      '#1e3a8a',
      '#93c5fd',
      '#1140d0',
      '#0731c7',
    ),
    success: mkToneStateStop(
      '#d1fae5',
      '#a7f3d0',
      '#065f46',
      '#064e3b',
      '#93c5fd',
      '#006d4e',
      '#006146',
    ),
    warning: mkToneStateStop(
      '#fef3c7',
      '#fde68a',
      '#92400e',
      '#78350f',
      '#93c5fd',
      '#a64a00',
      '#974300',
    ),
    critical: mkToneStateStop(
      '#fee2e2',
      '#fecaca',
      '#991b1b',
      '#7f1d1d',
      '#93c5fd',
      '#ad000d',
      '#9c000b',
    ),
    info: mkToneStateStop(
      '#dbeafe',
      '#bfdbfe',
      '#1e3a8a',
      '#172554',
      '#93c5fd',
      '#1433a7',
      '#0d259d',
    ),
  },
  fonts: {
    display: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    sans: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    mono: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
  },
  spacing: { xs: '4px', sm: '8px', md: '12px', lg: '16px', xl: '24px' },
  fontScale: {
    xs: '12px',
    sm: '13px',
    base: '14px',
    lg: '16px',
    xl: '20px',
    xxl: '24px',
    xxxl: '28px',
  },
  fontWeight: { regular: 400, medium: 500, semibold: 600, bold: 700 },
  lineHeight: { tight: 1.25, normal: 1.5, relaxed: 1.75 },
  radius: { sm: '4px', md: '6px', lg: '8px', full: '9999px' },
  buttonSize: {
    padY: 'var(--fuaran-space-sm, 8px)',
    padX: 'var(--fuaran-space-md, 12px)',
    fontSize: 'var(--fuaran-text-base, 14px)',
  },
  borderWidth: '1px',
  focusRing: { width: '2px', offset: '2px', style: 'solid' },
  charts: {
    series: [
      '#1a86ac',
      '#bf831c',
      '#a51574',
      '#21a766',
      '#6454e5',
      '#af153d',
      '#21a2b2',
      '#d3241b',
    ],
    positive: '#21a766',
    negative: '#d3241b',
    neutral: '#999999',
  },
  accent: {
    subtleBg: '#f7f4ff',
    fg: '#6c41a9',
    graphical: '#835ac3',
    outlineBorder: '#835ac3',
    solidBg: '#7d54bd',
    onSolid: '#ffffff',
  },
  codeSyntax: {
    bg: '#191d24',
    fg: '#dadee6',
    keyword: '#9dbdff',
    string: '#e7cc76',
    number: '#fc9d91',
    comment: '#999fa9',
    type: '#7ddeb6',
    punctuation: '#bca8e3',
  },
  controlHeight: { sm: '1.8024rem', md: '2.2939rem', lg: '2.7654rem' },
  measure: '54rem',
  gutter: 'clamp(1rem, 3vw, 2rem)',
  sectionAuto: {
    sectionAutoBg: 'transparent',
    sectionAutoBorderWidth: '0px',
    sectionAutoBorderColor: 'transparent',
    sectionAutoRuleTop: '1px solid var(--fuaran-surface-rule)',
    sectionAutoShadow: 'none',
    sectionAutoRadius: '0px',
    sectionAutoPadding: 'var(--fuaran-space-lg) 0 0',
    asideAutoRuleStart: '1px solid var(--fuaran-surface-rule)',
  },
};
