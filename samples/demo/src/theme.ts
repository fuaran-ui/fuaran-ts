// A sample dark theme (mirrors the F# tier's Phase 12.K `Dark` sample theme
// shape). Applying it via `<FuaranRenderer theme={darkTheme} />` injects the
// theme's CSS custom properties as inline variables at the render root, so the
// same tree renders in a dark palette with no stylesheet swap.
//
// The renderer ships only a light default, so the dark palette is authored here
// in full: surfaces (page ground, ink, rules, control borders, selection), every
// tone's stops, the per-tone interaction states, and the accent. Tokens that are
// not colour-by-surface (type, spacing, charts, code syntax, ...) come from the
// default theme, whose chart series and code-syntax block already read on dark.

import { type Theme, type ToneStateStops, type ToneStops, defaultTheme } from '@fuaran-ui/renderer';

const stops = (
  background: string,
  foreground: string,
  border: string,
  solidBackground: string,
  onSolid = '#ffffff',
): ToneStops => ({
  background,
  foreground,
  border,
  outlineBorder: border,
  solidBackground,
  onSolid,
});

// Disabled stops are shared: muted ink on a raised dark ground.
const states = (
  hoverBg: string,
  activeBg: string,
  hoverFg: string,
  activeFg: string,
  hoverSolidBg: string,
  activeSolidBg: string,
): ToneStateStops => ({
  hoverBg,
  activeBg,
  hoverFg,
  activeFg,
  focusBorder: '#818cf8',
  hoverSolidBg,
  activeSolidBg,
  disabledBg: '#1e293b',
  disabledFg: '#94a3b8',
  disabledBorder: '#334155',
});

export const darkTheme: Theme = {
  ...defaultTheme,
  surfaces: {
    surfaceBg: '#0f172a',
    surfaceInk: '#e2e8f0',
    surfaceSecondaryInk: '#a8b3c7',
    surfaceMutedInk: '#94a3b8',
    surfaceRule: '#334155',
    surfaceControlBorder: '#475569',
    focusRingColor: '#818cf8',
    selectionBg: '#1e1b4b',
    selectionFg: '#c7d2fe',
    selectionIndicator: '#818cf8',
  },
  tones: {
    default: stops('#0f172a', '#e2e8f0', '#334155', '#e2e8f0', '#0f172a'),
    subdued: stops('#1e293b', '#a8b3c7', '#334155', '#475569'),
    // The reference stylesheet fills the form submit button with the brand FOREGROUND and
    // writes `onSolid` on it, so on dark the solid brand is light and its ink is dark.
    brand: stops('#1e1b4b', '#c7d2fe', '#4338ca', '#a5b4fc', '#1e1b4b'),
    success: stops('#052e1a', '#6ee7b7', '#065f46', '#047857'),
    warning: stops('#451a03', '#fcd34d', '#92400e', '#b45309'),
    critical: stops('#450a0a', '#fca5a5', '#991b1b', '#b91c1c'),
    info: stops('#082f49', '#7dd3fc', '#0369a1', '#0369a1'),
  },
  toneStates: {
    default: states('#1e293b', '#334155', '#f8fafc', '#f8fafc', '#f1f5f9', '#cbd5e1'),
    subdued: states('#334155', '#475569', '#cbd5e1', '#e2e8f0', '#64748b', '#334155'),
    brand: states('#312e81', '#3730a3', '#e0e7ff', '#eef2ff', '#4338ca', '#3730a3'),
    success: states('#064e3b', '#065f46', '#a7f3d0', '#d1fae5', '#065f46', '#064e3b'),
    warning: states('#78350f', '#92400e', '#fde68a', '#fef3c7', '#92400e', '#78350f'),
    critical: states('#7f1d1d', '#991b1b', '#fecaca', '#fee2e2', '#991b1b', '#7f1d1d'),
    info: states('#0c4a6e', '#075985', '#bae6fd', '#e0f2fe', '#075985', '#0c4a6e'),
  },
  accent: {
    subtleBg: '#2e1065',
    fg: '#c4b5fd',
    graphical: '#a78bfa',
    outlineBorder: '#a78bfa',
    solidBg: '#7c3aed',
    onSolid: '#ffffff',
  },
};

export { defaultTheme };
