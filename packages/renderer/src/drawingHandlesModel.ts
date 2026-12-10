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
// ============================================================================

import type { DrawingHandle, ViewBox } from '@fuaran-ui/schema';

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
  readonly keyShortcuts: string;
}

const isFiniteNum = (v: number): boolean => Number.isFinite(v);

const clamp = (lo: number, hi: number, v: number): number => Math.max(lo, Math.min(hi, v));

const fmtCoord = (v: number): string => {
  // Avoid "-0" in screen-reader announcements; match F# `ToString("0.####", InvariantCulture)`.
  const clean = Object.is(v, -0) || v === 0 ? 0 : v;
  const rounded = Math.round(clean * 10000) / 10000;
  const normalized = Object.is(rounded, -0) || rounded === 0 ? 0 : rounded;
  return normalized.toFixed(4).replace(/\.?0+$/, '');
};

/**
 * Effective inclusive `[min, max]` X bounds in `viewBox` units (charter §2.3):
 * `xBounds` when present and finite/ordered, else `[viewBox.minX, viewBox.minX + viewBox.width]`.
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
  const lo = isFiniteNum(viewBox.minX) ? viewBox.minX : 0.0;
  const w = isFiniteNum(viewBox.width) && viewBox.width > 0.0 ? viewBox.width : 100.0;
  return [lo, lo + w] as const;
};

/**
 * Effective inclusive `[min, max]` Y bounds in `viewBox` units (charter §2.3):
 * `yBounds` when present and finite/ordered, else `[viewBox.minY, viewBox.minY + viewBox.height]`.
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

/**
 * Resolve the current `(x, y)` coordinates of a handle in `viewBox` space:
 * bound axes read from `readNum` (clamped to effective bounds, falling back to
 * baseline when absent/non-finite); unbound axes stay locked at baseline.
 */
export const resolveHandleCoords = (
  viewBox: ViewBox,
  readNum: (key: string) => number | undefined,
  h: DrawingHandle,
): readonly [number, number] => {
  const [xLo, xHi] = effectiveXBounds(viewBox, h);
  const [yLo, yHi] = effectiveYBounds(viewBox, h);

  let curX: number;
  if (h.xStateKey !== undefined) {
    const v = readNum(h.xStateKey);
    curX =
      v !== undefined && isFiniteNum(v) ? clamp(xLo, xHi, v) : resolveHandleBaselineX(viewBox, h);
  } else {
    curX = resolveHandleBaselineX(viewBox, h);
  }

  let curY: number;
  if (h.yStateKey !== undefined) {
    const v = readNum(h.yStateKey);
    curY =
      v !== undefined && isFiniteNum(v) ? clamp(yLo, yHi, v) : resolveHandleBaselineY(viewBox, h);
  } else {
    curY = resolveHandleBaselineY(viewBox, h);
  }

  return [curX, curY] as const;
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
  readNum: (key: string) => number | undefined,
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
  readNum: (key: string) => number | undefined,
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
 * `viewBox` point `(vx, vy)`, clamped to effective bounds with no-op suppression.
 */
export const moveHandleToViewBoxUpdates = (
  viewBox: ViewBox,
  h: DrawingHandle,
  vx: number,
  vy: number,
  readNum: (key: string) => number | undefined,
): readonly (readonly [string, number])[] => {
  if (!isFiniteNum(vx) || !isFiniteNum(vy)) return [];
  const [xLo, xHi] = effectiveXBounds(viewBox, h);
  const [yLo, yHi] = effectiveYBounds(viewBox, h);
  const [curX, curY] = resolveHandleCoords(viewBox, readNum, h);

  const updates: (readonly [string, number])[] = [];
  if (h.xStateKey !== undefined) {
    const nextX = clamp(xLo, xHi, vx);
    if (isFiniteNum(nextX) && nextX !== curX) {
      updates.push([h.xStateKey, nextX] as const);
    }
  }
  if (h.yStateKey !== undefined) {
    const nextY = clamp(yLo, yHi, vy);
    if (isFiniteNum(nextY) && nextY !== curY) {
      updates.push([h.yStateKey, nextY] as const);
    }
  }
  return updates;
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
  readNum: (key: string) => number | undefined,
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
  readNum: (key: string) => number | undefined,
): readonly (readonly [string, number])[] => {
  const [curX, curY] = resolveHandleCoords(viewBox, readNum, h);
  const [xLo, xHi] = effectiveXBounds(viewBox, h);
  const [yLo, yHi] = effectiveYBounds(viewBox, h);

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

/**
 * Resolve a `keydown` event on a focused handle (charter §4.6, §4.7):
 * - `ArrowLeft`/`ArrowRight` move `x` by ∓step when `xStateKey` is present
 * - `ArrowUp`/`ArrowDown` move `y` by ∓step when `yStateKey` is present
 * - `Shift` = 10× coarse nudge, `Ctrl` = 0.1× fine nudge
 * - `Home` (no modifiers) resets bound axis(es) to explicit `x`/`y` baseline
 * - `Tab`, `Shift+Tab`, and any unbound key return `Unhandled` (never preventDefault).
 */
export const handleKeyIntent = (
  viewBox: ViewBox,
  h: DrawingHandle,
  key: string,
  mods: KeyModifiers,
  readNum: (key: string) => number | undefined,
): HandleKeyOutcome => {
  if (mods.meta || mods.alt) return { kind: 'Unhandled' };

  const nudgeMult = mods.shift && !mods.ctrl ? 10.0 : mods.ctrl && !mods.shift ? 0.1 : 1.0;

  if (key === 'Home' && !mods.shift && !mods.ctrl) {
    return hasExplicitHandleBaseline(h)
      ? { kind: 'Updates', updates: homeResetHandleUpdates(viewBox, h, readNum) }
      : { kind: 'Unhandled' };
  }

  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    if (h.xStateKey === undefined) return { kind: 'Unhandled' };
    const [curX] = resolveHandleCoords(viewBox, readNum, h);
    const [lo, hi] = effectiveXBounds(viewBox, h);
    const dir = key === 'ArrowLeft' ? -1.0 : 1.0;
    const rawNext = curX + dir * effectiveHandleStep(viewBox, h) * nudgeMult;
    if (!isFiniteNum(rawNext)) return { kind: 'Updates', updates: [] };
    const nextX = clamp(lo, hi, rawNext);
    return {
      kind: 'Updates',
      updates: nextX !== curX ? [[h.xStateKey, nextX] as const] : [],
    };
  }

  if (key === 'ArrowUp' || key === 'ArrowDown') {
    if (h.yStateKey === undefined) return { kind: 'Unhandled' };
    const [, curY] = resolveHandleCoords(viewBox, readNum, h);
    const [lo, hi] = effectiveYBounds(viewBox, h);
    const dir = key === 'ArrowUp' ? -1.0 : 1.0;
    const rawNext = curY + dir * effectiveHandleStep(viewBox, h) * nudgeMult;
    if (!isFiniteNum(rawNext)) return { kind: 'Updates', updates: [] };
    const nextY = clamp(lo, hi, rawNext);
    return {
      kind: 'Updates',
      updates: nextY !== curY ? [[h.yStateKey, nextY] as const] : [],
    };
  }

  return { kind: 'Unhandled' };
};

/**
 * Derive `aria-keyshortcuts` listing ONLY the shortcuts active for the handle's
 * bound axes and explicit baseline (charter §4.7).
 */
export const handleAriaKeyShortcuts = (h: DrawingHandle): string => {
  const tokens: string[] = [];
  if (h.xStateKey !== undefined) {
    tokens.push(
      'ArrowLeft',
      'ArrowRight',
      'Shift+ArrowLeft',
      'Shift+ArrowRight',
      'Control+ArrowLeft',
      'Control+ArrowRight',
    );
  }
  if (h.yStateKey !== undefined) {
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

/**
 * Derive the full ARIA slider projection for a handle at coordinates `(curX, curY)`
 * (charter §4.7).
 */
export const handleAriaAttributes = (
  viewBox: ViewBox,
  h: DrawingHandle,
  curX: number,
  curY: number,
): HandleAria => {
  const is2D = h.xStateKey !== undefined && h.yStateKey !== undefined;
  const [xLo, xHi] = effectiveXBounds(viewBox, h);
  const [yLo, yHi] = effectiveYBounds(viewBox, h);

  const [valueMin, valueMax, valueNow] =
    h.xStateKey !== undefined ? ([xLo, xHi, curX] as const) : ([yLo, yHi, curY] as const);

  const valueText = is2D
    ? `x ${fmtCoord(curX)}, y ${fmtCoord(curY)}`
    : h.xStateKey !== undefined
      ? `x ${fmtCoord(curX)}`
      : `y ${fmtCoord(curY)}`;

  return {
    roleDescription: is2D ? '2D handle' : 'handle',
    valueMin,
    valueMax,
    valueNow,
    valueText,
    keyShortcuts: handleAriaKeyShortcuts(h),
  };
};

/** Snapshot all state keys referenced by `handles` as a `Map<stateKey, number>`. */
export const snapshotHandles = (
  viewBox: ViewBox,
  handles: readonly DrawingHandle[],
  readNum: (key: string) => number | undefined,
): ReadonlyMap<string, number> => {
  const out = new Map<string, number>();
  for (const h of handles) {
    const [x, y] = resolveHandleCoords(viewBox, readNum, h);
    if (h.xStateKey !== undefined) out.set(h.xStateKey, x);
    if (h.yStateKey !== undefined) out.set(h.yStateKey, y);
  }
  return out;
};
