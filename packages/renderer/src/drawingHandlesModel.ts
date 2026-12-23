// ============================================================================
//  @fuaran-ui/renderer — pure 2D draggable handle math for
//  `DrawingSpec.handles` (Phase 3077, charter §2.3, §4.1, §4.3, §4.6–§4.7, §5.2).
//
//  Every coordinate inversion, handle bounds resolution, clamping, hit-testing
//  with last-in-list tie-breaking, keyboard arrow/Shift/Ctrl/Home intent
//  mapping, and ARIA metadata derivation lives here as pure, deterministic
//  functions mirroring `Fuaran.UI.Renderer.Core/DrawingHandlesModel.fs`.
//  Interactive renderers invoke these and dispatch every non-empty result
//  strictly through `Action.SetState` (wrapped in `Action.Chain` when a 2D
//  handle move updates both axes).
//
//  Phase 3129 (D94) — an axis with an `xScale` or a `yScale` keeps its value in
//  the scale's own terms, not in `viewBox` units, and the schema's drawing scales
//  turn one into the other. Everything below is stated in an axis's own values,
//  which on an axis with no scale ARE its `viewBox` units, so the two kinds share
//  each function.
// ============================================================================

import type { DrawingHandle, DrawingScale, DrawingScaleKind, ViewBox } from '@fuaran-ui/schema';
import {
  scaleForward,
  scaleIsInvertible,
  scaleLimits,
  scaleNudge,
  scaleOfHeld,
  scaleToHeld,
  scaleValueAt,
} from '@fuaran-ui/schema';

import {
  clientToViewBox,
  uniformScale,
  type KeyModifiers,
  type ManipulationRect,
} from './drawingManipulationModel.js';

/** Pure result of resolving a handle `keydown` event. */
export type HandleKeyOutcome =
  /** Key does not match any active declared capability on this handle (do not preventDefault). */
  | { readonly kind: 'Unhandled' }
  /** Key matched an active declared capability; apply the returned `(stateKey, value)` writes. */
  | { readonly kind: 'Updates'; readonly updates: readonly (readonly [string, number])[] };

/** ARIA projection for one interactive drawing handle (`role="slider"`). */
export interface HandleAria {
  readonly roleDescription: string;
  readonly valueMin: number;
  readonly valueMax: number;
  readonly valueNow: number;
  readonly valueText: string;
  /** Which way the value runs on the screen, where it has one axis and a scale. */
  readonly orientation?: 'horizontal' | 'vertical' | undefined;
  readonly keyShortcuts: string;
}

const isFiniteNum = (v: number): boolean => Number.isFinite(v);

const clamp = (lo: number, hi: number, v: number): number => Math.max(lo, Math.min(hi, v));

type Bounds = readonly [number, number];
type ReadNum = (key: string) => number | undefined;

/** The scale an axis turns places into values by: none where it has none, and where it has
 * one no place can be read back from (FUARAN216). */
const usable = (scale: DrawingScale | undefined): DrawingScale | undefined =>
  scale !== undefined && scaleIsInvertible(scale) ? scale : undefined;

/** What a scale covers, in order. */
const spanOf = (s: DrawingScale): Bounds => [
  Math.min(s.valueFrom, s.valueTo),
  Math.max(s.valueFrom, s.valueTo),
];

const fmtCoord = (v: number): string => {
  // Avoid "-0" in screen-reader announcements; match F# `ToString("0.####", InvariantCulture)`.
  const clean = Object.is(v, -0) || v === 0 ? 0 : v;
  const rounded = Math.round(clean * 10000) / 10000;
  const normalized = Object.is(rounded, -0) || rounded === 0 ? 0 : rounded;
  return normalized.toFixed(4).replace(/\.?0+$/, '');
};

/**
 * Effective inclusive `[min, max]` X bounds (charter §2.3):
 * `xBounds` when present and finite/ordered, else what the axis's scale covers, else
 * `[viewBox.minX, viewBox.minX + viewBox.width]`.
 */
export const effectiveXBounds = (viewBox: ViewBox, h: DrawingHandle): readonly [number, number] => {
  if (
    h.xBounds !== undefined &&
    isFiniteNum(h.xBounds[0]) &&
    isFiniteNum(h.xBounds[1]) &&
    h.xBounds[0] <= h.xBounds[1]
  ) {
    return [h.xBounds[0], h.xBounds[1]] as const;
  }
  const scale = usable(h.xScale);
  if (scale !== undefined) return spanOf(scale);
  const lo = isFiniteNum(viewBox.minX) ? viewBox.minX : 0.0;
  const w = isFiniteNum(viewBox.width) && viewBox.width > 0.0 ? viewBox.width : 100.0;
  return [lo, lo + w] as const;
};

/**
 * Effective inclusive `[min, max]` Y bounds (charter §2.3):
 * `yBounds` when present and finite/ordered, else what the axis's scale covers, else
 * `[viewBox.minY, viewBox.minY + viewBox.height]`.
 */
export const effectiveYBounds = (viewBox: ViewBox, h: DrawingHandle): readonly [number, number] => {
  if (
    h.yBounds !== undefined &&
    isFiniteNum(h.yBounds[0]) &&
    isFiniteNum(h.yBounds[1]) &&
    h.yBounds[0] <= h.yBounds[1]
  ) {
    return [h.yBounds[0], h.yBounds[1]] as const;
  }
  const scale = usable(h.yScale);
  if (scale !== undefined) return spanOf(scale);
  const lo = isFiniteNum(viewBox.minY) ? viewBox.minY : 0.0;
  const ht = isFiniteNum(viewBox.height) && viewBox.height > 0.0 ? viewBox.height : 100.0;
  return [lo, lo + ht] as const;
};

/**
 * Resolved baseline X coordinate (default `viewBox.minX + viewBox.width / 2.0`,
 * clamped to effective `xBounds`; charter §2.3).
 */
export const resolveHandleBaselineX = (viewBox: ViewBox, h: DrawingHandle): number => {
  const [lo, hi] = effectiveXBounds(viewBox, h);
  const raw =
    h.x !== undefined && isFiniteNum(h.x)
      ? h.x
      : isFiniteNum(viewBox.minX) && isFiniteNum(viewBox.width)
        ? viewBox.minX + viewBox.width / 2.0
        : (lo + hi) / 2.0;
  return clamp(lo, hi, raw);
};

/**
 * Resolved baseline Y coordinate (default `viewBox.minY + viewBox.height / 2.0`,
 * clamped to effective `yBounds`; charter §2.3).
 */
export const resolveHandleBaselineY = (viewBox: ViewBox, h: DrawingHandle): number => {
  const [lo, hi] = effectiveYBounds(viewBox, h);
  const raw =
    h.y !== undefined && isFiniteNum(h.y)
      ? h.y
      : isFiniteNum(viewBox.minY) && isFiniteNum(viewBox.height)
        ? viewBox.minY + viewBox.height / 2.0
        : (lo + hi) / 2.0;
  return clamp(lo, hi, raw);
};

/** The ends an axis can reach: its bounds, cut on a scale to what the scale covers and to
 * the step's grid. */
const reach = (
  scale: DrawingScale | undefined,
  step: number | undefined,
  bounds: Bounds,
): Bounds => {
  const s = usable(scale);
  return s === undefined ? bounds : scaleLimits(s, bounds, step);
};

/**
 * The current `(x, y)` VALUES of a handle, each in its axis's own terms: bound axes read
 * from `readNum` (clamped to what the axis can reach, falling back to baseline when
 * absent/non-finite); unbound axes stay locked at baseline.
 */
export const resolveHandleValues = (
  viewBox: ViewBox,
  readNum: ReadNum,
  h: DrawingHandle,
): readonly [number, number] => {
  const current = (
    key: string | undefined,
    scale: DrawingScale | undefined,
    bounds: Bounds,
    baseline: number,
  ): number => {
    const [lo, hi] = reach(scale, undefined, bounds);
    const held = key === undefined ? undefined : readNum(key);
    return held !== undefined && isFiniteNum(held)
      ? clamp(lo, hi, held)
      : scale === undefined
        ? baseline
        : clamp(lo, hi, baseline);
  };
  return [
    current(
      h.xStateKey,
      h.xScale,
      effectiveXBounds(viewBox, h),
      resolveHandleBaselineX(viewBox, h),
    ),
    current(
      h.yStateKey,
      h.yScale,
      effectiveYBounds(viewBox, h),
      resolveHandleBaselineY(viewBox, h),
    ),
  ];
};

/**
 * The current `(x, y)` coordinates of a handle in `viewBox` space: its values, each put
 * where its axis's scale stands it.
 */
export const resolveHandleCoords = (
  viewBox: ViewBox,
  readNum: ReadNum,
  h: DrawingHandle,
): readonly [number, number] => {
  const place = (scale: DrawingScale | undefined, v: number): number => {
    const s = usable(scale);
    return s === undefined ? v : scaleForward(s, v);
  };
  const [x, y] = resolveHandleValues(viewBox, readNum, h);
  return [place(h.xScale, x), place(h.yScale, y)];
};

/**
 * Effective keyboard arrow-nudge step in `viewBox` units (default
 * `max(viewBox.width, viewBox.height) / 100.0`; charter §2.3).
 */
export const effectiveHandleStep = (viewBox: ViewBox, h: DrawingHandle): number => {
  if (h.step !== undefined && isFiniteNum(h.step) && h.step > 0.0) return h.step;
  const span =
    isFiniteNum(viewBox.width) && isFiniteNum(viewBox.height)
      ? Math.max(viewBox.width, viewBox.height)
      : 100.0;
  return isFiniteNum(span) && span > 0.0 ? span / 100.0 : 1.0;
};

/**
 * Effective pointer hit-target radius in `viewBox` units (default
 * `max(viewBox.width, viewBox.height) * 0.04`; charter §2.3).
 */
export const effectiveHandleHitRadius = (viewBox: ViewBox, h: DrawingHandle): number => {
  if (h.hitRadius !== undefined && isFiniteNum(h.hitRadius) && h.hitRadius > 0.0) {
    return h.hitRadius;
  }
  const span =
    isFiniteNum(viewBox.width) && isFiniteNum(viewBox.height)
      ? Math.max(viewBox.width, viewBox.height)
      : 100.0;
  return isFiniteNum(span) && span > 0.0 ? span * 0.04 : 4.0;
};

/**
 * Effective hit radius expanded when needed to guarantee at least a 24×24 CSS px
 * accessible target (WCAG 2.2 SC 2.5.8; charter §2.3).
 */
export const accessibleHandleHitRadius = (
  viewBox: ViewBox,
  rect: ManipulationRect | undefined,
  h: DrawingHandle,
): number => {
  const baseR = effectiveHandleHitRadius(viewBox, h);
  if (rect === undefined) return baseR;
  const scale = uniformScale(viewBox, rect);
  if (scale !== undefined && isFiniteNum(scale) && scale > 0.0) {
    return Math.max(baseR, 12.0 / scale);
  }
  return baseR;
};

/**
 * Pure hit-testing in `viewBox` space over `handles` with **last-in-list wins**
 * tie-breaking matching SVG painter's order (charter §4.3).
 */
export const hitTestHandlesViewBox = (
  viewBox: ViewBox,
  readNum: ReadNum,
  handles: readonly DrawingHandle[],
  vx: number,
  vy: number,
): DrawingHandle | undefined => {
  if (!isFiniteNum(vx) || !isFiniteNum(vy)) return undefined;
  for (let i = handles.length - 1; i >= 0; i--) {
    const h = handles[i]!;
    const [hx, hy] = resolveHandleCoords(viewBox, readNum, h);
    const r = effectiveHandleHitRadius(viewBox, h);
    const dx = vx - hx;
    const dy = vy - hy;
    if (dx * dx + dy * dy <= r * r) return h;
  }
  return undefined;
};

/**
 * Pure hit-testing from client coordinates `(clientX, clientY)` using
 * `viewBox` absolute inversion (§4.1) and last-in-list tie-breaking (§4.3).
 */
export const hitTestHandlesClient = (
  viewBox: ViewBox,
  rect: ManipulationRect,
  readNum: ReadNum,
  handles: readonly DrawingHandle[],
  clientX: number,
  clientY: number,
): DrawingHandle | undefined => {
  const pt = clientToViewBox(viewBox, rect, clientX, clientY);
  if (pt === undefined) return undefined;
  return hitTestHandlesViewBox(viewBox, readNum, handles, pt[0], pt[1]);
};

/**
 * Compute `(stateKey, value)` writes for moving a single handle to an absolute
 * `viewBox` point `(vx, vy)`, clamped to effective bounds with no-op suppression, and on a
 * scaled axis put on the step's grid.
 */
export const moveHandleToViewBoxUpdates = (
  viewBox: ViewBox,
  h: DrawingHandle,
  vx: number,
  vy: number,
  readNum: ReadNum,
): readonly (readonly [string, number])[] => {
  if (!isFiniteNum(vx) || !isFiniteNum(vy)) return [];
  const [curX, curY] = resolveHandleValues(viewBox, readNum, h);
  const moved = (
    key: string | undefined,
    scale: DrawingScale | undefined,
    bounds: Bounds,
    current: number,
    place: number,
  ): readonly (readonly [string, number])[] => {
    if (key === undefined) return [];
    const s = usable(scale);
    const next =
      s === undefined
        ? clamp(bounds[0], bounds[1], place)
        : scaleValueAt(s, bounds, h.step, place);
    return isFiniteNum(next) && next !== current ? [[key, next]] : [];
  };
  return [
    ...moved(h.xStateKey, h.xScale, effectiveXBounds(viewBox, h), curX, vx),
    ...moved(h.yStateKey, h.yScale, effectiveYBounds(viewBox, h), curY, vy),
  ];
};

/**
 * Compute `(stateKey, value)` writes for dragging a handle to client position
 * `(clientX, clientY)` (charter §4.1, §4.3).
 */
export const dragHandleUpdates = (
  viewBox: ViewBox,
  rect: ManipulationRect,
  h: DrawingHandle,
  clientX: number,
  clientY: number,
  readNum: ReadNum,
): readonly (readonly [string, number])[] => {
  const pt = clientToViewBox(viewBox, rect, clientX, clientY);
  if (pt === undefined) return [];
  return moveHandleToViewBoxUpdates(viewBox, h, pt[0], pt[1], readNum);
};

/**
 * True when the handle declares an explicit baseline (`x` or `y`) on at least
 * one bound axis, making `Home` reset active (charter §4.6, §4.7).
 */
export const hasExplicitHandleBaseline = (h: DrawingHandle): boolean =>
  (h.xStateKey !== undefined && h.x !== undefined) ||
  (h.yStateKey !== undefined && h.y !== undefined);

/**
 * Compute `(stateKey, value)` writes for pressing `Home` on a focused handle:
 * resets each bound axis that carries an explicit `x`/`y` baseline (no-op on
 * axes with no declared baseline; charter §4.6).
 */
export const homeResetHandleUpdates = (
  viewBox: ViewBox,
  h: DrawingHandle,
  readNum: ReadNum,
): readonly (readonly [string, number])[] => {
  const [curX, curY] = resolveHandleValues(viewBox, readNum, h);
  const [xLo, xHi] = reach(h.xScale, undefined, effectiveXBounds(viewBox, h));
  const [yLo, yHi] = reach(h.yScale, undefined, effectiveYBounds(viewBox, h));

  const updates: (readonly [string, number])[] = [];
  if (h.xStateKey !== undefined && h.x !== undefined && isFiniteNum(h.x)) {
    const target = clamp(xLo, xHi, h.x);
    if (target !== curX) updates.push([h.xStateKey, target] as const);
  }
  if (h.yStateKey !== undefined && h.y !== undefined && isFiniteNum(h.y)) {
    const target = clamp(yLo, yHi, h.y);
    if (target !== curY) updates.push([h.yStateKey, target] as const);
  }
  return updates;
};

/** The one axis a handle moves along where that axis has a scale: every arrow then moves it,
 * right and up to a greater value, so none is left to scroll the page or to move whatever
 * the handle lies on (Phase 3129, D94). */
const soleScaledAxis = (h: DrawingHandle): 'horizontal' | 'vertical' | undefined => {
  if (h.xStateKey !== undefined && h.yStateKey === undefined)
    return usable(h.xScale) && 'horizontal';
  if (h.yStateKey !== undefined && h.xStateKey === undefined) return usable(h.yScale) && 'vertical';
  return undefined;
};

/**
 * Resolve a `keydown` event on a focused handle (charter §4.6, §4.7):
 * - `ArrowLeft`/`ArrowRight` move `x` by ∓step when `xStateKey` is present
 * - `ArrowUp`/`ArrowDown` move `y` by ∓step when `yStateKey` is present
 * - on an axis with a scale, `ArrowRight` and `ArrowUp` go to a greater value, and a handle
 *   with one such axis takes all four
 * - `Shift` = 10× coarse nudge, `Ctrl` = 0.1× fine nudge (never less than one step of a
 *   scale's grid)
 * - `Home` (no modifiers) resets bound axis(es) to explicit `x`/`y` baseline
 * - `Tab`, `Shift+Tab`, and any unbound key return `Unhandled` (never preventDefault).
 */
export const handleKeyIntent = (
  viewBox: ViewBox,
  h: DrawingHandle,
  key: string,
  mods: KeyModifiers,
  readNum: ReadNum,
): HandleKeyOutcome => {
  if (mods.meta || mods.alt) return { kind: 'Unhandled' };

  const nudgeMult = mods.shift && !mods.ctrl ? 10.0 : mods.ctrl && !mods.shift ? 0.1 : 1.0;

  if (key === 'Home' && !mods.shift && !mods.ctrl) {
    return hasExplicitHandleBaseline(h)
      ? { kind: 'Updates', updates: homeResetHandleUpdates(viewBox, h, readNum) }
      : { kind: 'Unhandled' };
  }

  if (!ARROWS.includes(key)) return { kind: 'Unhandled' };
  const across = key === 'ArrowLeft' || key === 'ArrowRight';
  const up = key === 'ArrowRight' || key === 'ArrowUp';
  const sole = soleScaledAxis(h);
  const onX = sole === undefined ? across : sole === 'horizontal';
  const stateKey = onX ? h.xStateKey : h.yStateKey;
  if (stateKey === undefined) return { kind: 'Unhandled' };

  const current = resolveHandleValues(viewBox, readNum, h)[onX ? 0 : 1];
  const bounds = (onX ? effectiveXBounds : effectiveYBounds)(viewBox, h);
  const scale = usable(onX ? h.xScale : h.yScale);
  // Without a scale the value is a place, which grows downwards.
  const ahead = across ? up : !up;
  const raw = current + (ahead ? 1.0 : -1.0) * effectiveHandleStep(viewBox, h) * nudgeMult;
  const next =
    scale !== undefined
      ? scaleNudge(scale, bounds, h.step, current, up, nudgeMult)
      : isFiniteNum(raw)
        ? clamp(bounds[0], bounds[1], raw)
        : current;
  return { kind: 'Updates', updates: next === current ? [] : [[stateKey, next]] };
};

const ARROWS: readonly string[] = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];

/**
 * Derive `aria-keyshortcuts` listing ONLY the shortcuts active for the handle's
 * bound axes and explicit baseline (charter §4.7).
 */
export const handleAriaKeyShortcuts = (h: DrawingHandle): string => {
  const tokens: string[] = [];
  const sole = soleScaledAxis(h) !== undefined;
  if (h.xStateKey !== undefined || sole) {
    tokens.push(
      'ArrowLeft',
      'ArrowRight',
      'Shift+ArrowLeft',
      'Shift+ArrowRight',
      'Control+ArrowLeft',
      'Control+ArrowRight',
    );
  }
  if (h.yStateKey !== undefined || sole) {
    tokens.push(
      'ArrowUp',
      'ArrowDown',
      'Shift+ArrowUp',
      'Shift+ArrowDown',
      'Control+ArrowUp',
      'Control+ArrowDown',
    );
  }
  if (hasExplicitHandleBaseline(h)) {
    tokens.push('Home');
  }
  return tokens.join(' ');
};

/** A value as a scale writes it, where nothing else says how: a day or an instant as state
 * holds it, a number shortly. */
const scaleWords = (scale: DrawingScale, v: number): string => {
  const held = scaleToHeld(scale.kind, v);
  return typeof held === 'string' ? held : fmtCoord(v);
};

/**
 * Derive the full ARIA slider projection for a handle at the values `(curX, curY)`
 * (`resolveHandleValues`; charter §4.7).
 */
export const handleAriaAttributes = (
  viewBox: ViewBox,
  h: DrawingHandle,
  curX: number,
  curY: number,
): HandleAria => {
  const is2D = h.xStateKey !== undefined && h.yStateKey !== undefined;
  const onX = h.xStateKey !== undefined;
  const [valueMin, valueMax] = onX
    ? reach(h.xScale, h.step, effectiveXBounds(viewBox, h))
    : reach(h.yScale, h.step, effectiveYBounds(viewBox, h));

  const words = (axis: 'x' | 'y', scale: DrawingScale | undefined, v: number): string => {
    const s = usable(scale);
    if (s === undefined) return `${axis} ${fmtCoord(v)}`;
    return is2D ? `${axis} ${scaleWords(s, v)}` : scaleWords(s, v);
  };

  return {
    roleDescription: is2D ? '2D handle' : 'handle',
    valueMin,
    valueMax,
    valueNow: onX ? curX : curY,
    valueText: is2D
      ? `${words('x', h.xScale, curX)}, ${words('y', h.yScale, curY)}`
      : onX
        ? words('x', h.xScale, curX)
        : words('y', h.yScale, curY),
    orientation: soleScaledAxis(h),
    keyShortcuts: handleAriaKeyShortcuts(h),
  };
};

/** What each axis of a drawing's handles is written in, by its state key. */
const kindOfKey = (handles: readonly DrawingHandle[], key: string): DrawingScaleKind => {
  const h = handles.find((one) => one.xStateKey === key || one.yStateKey === key);
  return usable(h?.xStateKey === key ? h?.xScale : h?.yScale)?.kind ?? { kind: 'Linear' };
};

/** `readNum` over what state holds: a number, or on a scale of days or instants the text of
 * one. Whatever is no value on its axis reads as nothing held. */
export const readHeldHandles =
  (handles: readonly DrawingHandle[], read: (key: string) => unknown): ReadNum =>
  (key) =>
    scaleOfHeld(kindOfKey(handles, key), read(key));

/** A move as state holds it. */
export const handleUpdatesToHeld = (
  handles: readonly DrawingHandle[],
  updates: readonly (readonly [string, number])[],
): readonly (readonly [string, number | string])[] =>
  updates.map(([key, v]) => [key, scaleToHeld(kindOfKey(handles, key), v)]);

/** Snapshot all state keys referenced by `handles` as a `Map<stateKey, number>`. */
export const snapshotHandles = (
  viewBox: ViewBox,
  handles: readonly DrawingHandle[],
  readNum: ReadNum,
): ReadonlyMap<string, number> => {
  const out = new Map<string, number>();
  for (const h of handles) {
    const [x, y] = resolveHandleValues(viewBox, readNum, h);
    if (h.xStateKey !== undefined) out.set(h.xStateKey, x);
    if (h.yStateKey !== undefined) out.set(h.yStateKey, y);
  }
  return out;
};
