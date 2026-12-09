// ============================================================================
//  @fuaran-ui/renderer — pure 2D surface manipulation math for
//  `DrawingSpec.manipulation` (Phase 3076, charter §4.1–§4.7, §5.2).
//
//  Every coordinate inversion, drag/pan delta computation, zoom clamping,
//  two-finger pinch/pan step, scroll-safe wheel gate, reset target resolution,
//  keyboard intent mapping, and `aria-keyshortcuts` derivation lives here as
//  pure, deterministic functions mirroring
//  `Fuaran.UI.Renderer.Core/DrawingManipulationModel.fs`. Client renderers
//  invoke these and dispatch every non-empty result strictly through
//  `Action.SetState` (wrapped in `Action.Chain` when one gesture frame updates
//  multiple keys).
// ============================================================================

import type { Action, DrawingAxisBinding, DrawingManipulation, ViewBox } from '@fuaran-ui/schema';

/** Default inclusive lower clamp bound for the `zoom` channel when omitted. */
export const DEFAULT_ZOOM_MIN = 0.25;

/** Default inclusive upper clamp bound for the `zoom` channel when omitted. */
export const DEFAULT_ZOOM_MAX = 4.0;

/** Default multiplicative zoom step factor per keyboard press or wheel step. */
export const DEFAULT_ZOOM_STEP_FACTOR = 1.15;

/** Bounding client rectangle of the rendered `<svg>` element in CSS pixels. */
export interface ManipulationRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** Pointer drag routing mode on the drawing surface. */
export type DragMode = 'PrimaryDrag' | 'SecondaryPan';

/** Modifier key state for surface keyboard handling. */
export interface KeyModifiers {
  readonly shift: boolean;
  readonly ctrl: boolean;
  readonly meta: boolean;
  readonly alt: boolean;
}

/** Pure result of resolving a surface `keydown` event. */
export type KeyOutcome =
  /** Key does not match any active declared capability (do not preventDefault). */
  | { readonly kind: 'Unhandled' }
  /** `Escape` pressed; cancel any in-flight pointer drag and restore snapshot. */
  | { readonly kind: 'CancelDrag' }
  /** Key matched an active declared capability; apply the returned `(stateKey, value)` writes. */
  | { readonly kind: 'Updates'; readonly updates: readonly (readonly [string, number])[] };

/** Effective lower and upper bounds for a manipulation channel. */
export const effectiveBounds = (
  isZoom: boolean,
  axis: DrawingAxisBinding,
): readonly [number | undefined, number | undefined] =>
  isZoom ? [axis.min ?? DEFAULT_ZOOM_MIN, axis.max ?? DEFAULT_ZOOM_MAX] : [axis.min, axis.max];

/** Clamp a finite value into the channel's effective `[min, max]` bounds. */
export const clampChannel = (isZoom: boolean, axis: DrawingAxisBinding, v: number): number => {
  const [lo, hi] = effectiveBounds(isZoom, axis);
  const v1 = lo !== undefined && Number.isFinite(lo) ? Math.max(lo, v) : v;
  return hi !== undefined && Number.isFinite(hi) ? Math.min(hi, v1) : v1;
};

/** Effective conversion sensitivity (default `1.0`; negative inverts polarity). */
export const effectiveSensitivity = (axis: DrawingAxisBinding): number =>
  axis.sensitivity !== undefined && Number.isFinite(axis.sensitivity) && axis.sensitivity !== 0
    ? axis.sensitivity
    : 1.0;

/** Axis polarity sign (`-1.0` when sensitivity is negative, else `+1.0`). */
export const effectiveSign = (axis: DrawingAxisBinding): number =>
  effectiveSensitivity(axis) < 0 ? -1.0 : 1.0;

/**
 * Resolved baseline initial value (default `0.0` for drag/pan, `1.0` for zoom,
 * clamped to effective `[min, max]`).
 */
export const resolveInitial = (isZoom: boolean, axis: DrawingAxisBinding): number => {
  const raw =
    axis.initial !== undefined && Number.isFinite(axis.initial) ? axis.initial : isZoom ? 1.0 : 0.0;
  return clampChannel(isZoom, axis, raw);
};

/**
 * Read the current finite numeric value of a channel from state, falling back
 * to `resolveInitial` when absent or non-finite.
 */
export const currentChannelValue = (
  isZoom: boolean,
  readNum: (key: string) => number | undefined,
  axis: DrawingAxisBinding,
): number => {
  const v = readNum(axis.stateKey);
  return v !== undefined && Number.isFinite(v)
    ? clampChannel(isZoom, axis, v)
    : resolveInitial(isZoom, axis);
};

/** Snapshot all declared channels as a `Map<stateKey, number>` using `readNum`. */
export const snapshotChannels = (
  m: DrawingManipulation,
  readNum: (key: string) => number | undefined,
): ReadonlyMap<string, number> => {
  const out = new Map<string, number>();
  const entries: readonly (readonly [boolean, DrawingAxisBinding | undefined])[] = [
    [false, m.x],
    [false, m.y],
    [false, m.panX],
    [false, m.panY],
    [true, m.zoom],
  ];
  for (const [isZoom, axis] of entries) {
    if (axis !== undefined) {
      out.set(axis.stateKey, currentChannelValue(isZoom, readNum, axis));
    }
  }
  return out;
};

/** Effective linear keyboard step for `x`, `y`, `panX`, or `panY` (charter §2.2). */
export const effectiveLinearStep = (viewBoxSpan: number, axis: DrawingAxisBinding): number => {
  if (axis.step !== undefined && Number.isFinite(axis.step) && axis.step > 0) {
    return axis.step;
  }
  if (
    axis.min !== undefined &&
    axis.max !== undefined &&
    Number.isFinite(axis.min) &&
    Number.isFinite(axis.max) &&
    axis.max > axis.min
  ) {
    return (axis.max - axis.min) / 50.0;
  }
  const span = Number.isFinite(viewBoxSpan) && viewBoxSpan > 0 ? viewBoxSpan : 100.0;
  return (span / 50.0) * Math.abs(effectiveSensitivity(axis));
};

/** Uniform `preserveAspectRatio="xMidYMid meet"` scale factor (CSS px per viewBox unit). */
export const uniformScale = (viewBox: ViewBox, rect: ManipulationRect): number | undefined => {
  if (
    !(
      Number.isFinite(viewBox.width) &&
      Number.isFinite(viewBox.height) &&
      viewBox.width > 0 &&
      viewBox.height > 0 &&
      Number.isFinite(rect.width) &&
      Number.isFinite(rect.height) &&
      rect.width > 0 &&
      rect.height > 0
    )
  ) {
    return undefined;
  }
  const scale = Math.min(rect.width / viewBox.width, rect.height / viewBox.height);
  return Number.isFinite(scale) && scale > 0 ? scale : undefined;
};

/**
 * Invert absolute client coordinates `(clientX, clientY)` to `viewBox` user
 * space under uniform `xMidYMid meet` letterboxing (charter §4.1).
 */
export const clientToViewBox = (
  viewBox: ViewBox,
  rect: ManipulationRect,
  clientX: number,
  clientY: number,
): readonly [number, number] | undefined => {
  if (
    !(
      Number.isFinite(clientX) &&
      Number.isFinite(clientY) &&
      Number.isFinite(rect.left) &&
      Number.isFinite(rect.top) &&
      Number.isFinite(viewBox.minX) &&
      Number.isFinite(viewBox.minY)
    )
  ) {
    return undefined;
  }
  const scale = uniformScale(viewBox, rect);
  if (scale === undefined) return undefined;
  const renderedW = viewBox.width * scale;
  const renderedH = viewBox.height * scale;
  const offsetX = rect.left + (rect.width - renderedW) / 2.0;
  const offsetY = rect.top + (rect.height - renderedH) / 2.0;
  const vx = viewBox.minX + (clientX - offsetX) / scale;
  const vy = viewBox.minY + (clientY - offsetY) / scale;
  return Number.isFinite(vx) && Number.isFinite(vy) ? [vx, vy] : undefined;
};

/**
 * Invert relative client movement `(deltaClientX, deltaClientY)` to `viewBox`
 * delta under uniform `xMidYMid meet` scaling (charter §4.1).
 */
export const clientDeltaToViewBox = (
  viewBox: ViewBox,
  rect: ManipulationRect,
  deltaClientX: number,
  deltaClientY: number,
): readonly [number, number] | undefined => {
  if (!(Number.isFinite(deltaClientX) && Number.isFinite(deltaClientY))) return undefined;
  const scale = uniformScale(viewBox, rect);
  if (scale === undefined) return undefined;
  const dvx = deltaClientX / scale;
  const dvy = deltaClientY / scale;
  return Number.isFinite(dvx) && Number.isFinite(dvy) ? [dvx, dvy] : undefined;
};

/** True when secondary pan (`panX` or `panY`) is declared. */
export const hasSecondaryPan = (m: DrawingManipulation): boolean =>
  m.panX !== undefined || m.panY !== undefined;

/** True when any surface drag or pan channel is declared. */
export const hasPointerDrag = (m: DrawingManipulation): boolean =>
  m.x !== undefined || m.y !== undefined || m.panX !== undefined || m.panY !== undefined;

/**
 * Resolve pointer drag mode for mouse/pen `pointerdown` (charter §4.2):
 * primary button (0, no Shift) -> `PrimaryDrag` (falling back to `SecondaryPan`);
 * `Shift` + primary, middle (1), or right (2) -> `SecondaryPan` when declared.
 */
export const pointerDragMode = (
  m: DrawingManipulation,
  button: number,
  shiftKey: boolean,
): DragMode | undefined => {
  if (button === 0 && !shiftKey) {
    if (m.x !== undefined || m.y !== undefined) return 'PrimaryDrag';
    if (hasSecondaryPan(m)) return 'SecondaryPan';
    return undefined;
  }
  if ((button === 0 && shiftKey) || button === 1 || button === 2) {
    return hasSecondaryPan(m) ? 'SecondaryPan' : undefined;
  }
  return undefined;
};

/** Apply a viewBox delta to a linear axis from its gesture-start baseline snapshot. */
export const applyLinearDelta = (
  axis: DrawingAxisBinding,
  startValue: number,
  deltaV: number,
): number | undefined => {
  const next = startValue + deltaV * effectiveSensitivity(axis);
  return Number.isFinite(next) ? clampChannel(false, axis, next) : undefined;
};

const diffUpdate = (
  currentValues: ReadonlyMap<string, number>,
  key: string,
  nextVal: number,
): readonly [string, number] | undefined => {
  if (!Number.isFinite(nextVal)) return undefined;
  const cur = currentValues.get(key);
  if (cur !== undefined && cur === nextVal) return undefined;
  return [key, nextVal];
};

/**
 * Compute channel updates for a single-pointer surface drag/pan frame from the
 * gesture-start snapshot (eliminating incremental floating-point drift; §4.2).
 */
export const dragUpdates = (
  m: DrawingManipulation,
  mode: DragMode,
  viewBox: ViewBox,
  rect: ManipulationRect,
  startClient: readonly [number, number],
  client: readonly [number, number],
  startValues: ReadonlyMap<string, number>,
  currentValues: ReadonlyMap<string, number>,
): readonly (readonly [string, number])[] => {
  const delta = clientDeltaToViewBox(
    viewBox,
    rect,
    client[0] - startClient[0],
    client[1] - startClient[1],
  );
  if (delta === undefined) return [];
  const [dvx, dvy] = delta;
  const hAxis = mode === 'PrimaryDrag' ? m.x : m.panX;
  const vAxis = mode === 'PrimaryDrag' ? m.y : m.panY;

  const stepAxis = (
    axis: DrawingAxisBinding | undefined,
    deltaV: number,
  ): readonly [string, number] | undefined => {
    if (axis === undefined) return undefined;
    const startVal = startValues.get(axis.stateKey) ?? resolveInitial(false, axis);
    const next = applyLinearDelta(axis, startVal, deltaV);
    return next === undefined ? undefined : diffUpdate(currentValues, axis.stateKey, next);
  };

  const out: (readonly [string, number])[] = [];
  const h = stepAxis(hAxis, dvx);
  if (h !== undefined) out.push(h);
  const v = stepAxis(vAxis, dvy);
  if (v !== undefined) out.push(v);
  return out;
};

/**
 * Compute channel updates for a two-finger touch pan + pinch gesture from the
 * two-finger anchor snapshot (zero jump on finger-down / finger-up; §4.4).
 */
export const twoFingerUpdates = (
  m: DrawingManipulation,
  viewBox: ViewBox,
  rect: ManipulationRect,
  startMetrics: readonly [midX: number, midY: number, dist: number],
  curMetrics: readonly [midX: number, midY: number, dist: number],
  startValues: ReadonlyMap<string, number>,
  currentValues: ReadonlyMap<string, number>,
): readonly (readonly [string, number])[] => {
  const out: (readonly [string, number])[] = [];
  const delta = clientDeltaToViewBox(
    viewBox,
    rect,
    curMetrics[0] - startMetrics[0],
    curMetrics[1] - startMetrics[1],
  );
  if (delta !== undefined) {
    const [dvx, dvy] = delta;
    const stepPan = (axis: DrawingAxisBinding | undefined, deltaV: number): void => {
      if (axis === undefined) return;
      const startVal = startValues.get(axis.stateKey) ?? resolveInitial(false, axis);
      const next = applyLinearDelta(axis, startVal, deltaV);
      if (next === undefined) return;
      const upd = diffUpdate(currentValues, axis.stateKey, next);
      if (upd !== undefined) out.push(upd);
    };
    stepPan(m.panX, dvx);
    stepPan(m.panY, dvy);
  }

  const z = m.zoom;
  const startDist = startMetrics[2];
  const curDist = curMetrics[2];
  if (
    z !== undefined &&
    Number.isFinite(startDist) &&
    Number.isFinite(curDist) &&
    startDist >= 1e-6 &&
    curDist >= 1e-6
  ) {
    const ratio = curDist / startDist;
    if (Number.isFinite(ratio) && ratio > 0) {
      const startZoom = startValues.get(z.stateKey) ?? resolveInitial(true, z);
      const rawNext = startZoom * Math.pow(ratio, effectiveSensitivity(z));
      if (Number.isFinite(rawNext)) {
        const upd = diffUpdate(currentValues, z.stateKey, clampChannel(true, z, rawNext));
        if (upd !== undefined) out.push(upd);
      }
    }
  }

  return out;
};

/** Compute restore writes for cancelling an in-flight drag via `Escape` (§4.2). */
export const cancelRestoreUpdates = (
  m: DrawingManipulation,
  startValues: ReadonlyMap<string, number>,
  currentValues: ReadonlyMap<string, number>,
): readonly (readonly [string, number])[] => {
  const out: (readonly [string, number])[] = [];
  for (const axis of [m.x, m.y, m.panX, m.panY, m.zoom]) {
    if (axis === undefined) continue;
    const startVal = startValues.get(axis.stateKey);
    if (startVal === undefined) continue;
    const upd = diffUpdate(currentValues, axis.stateKey, startVal);
    if (upd !== undefined) out.push(upd);
  }
  return out;
};

/**
 * Normative scroll-safety gate for wheel zoom (§4.5): armed only when the
 * drawing container holds focus OR a modifier (`Ctrl`/`Meta`/`Alt`) is held
 * (trackpad pinch synthesizes `ctrlKey = true`).
 */
export const isWheelArmed = (
  containerContainsActiveElement: boolean,
  ctrlKey: boolean,
  metaKey: boolean,
  altKey: boolean,
): boolean => containerContainsActiveElement || ctrlKey || metaKey || altKey;

/**
 * Compute next clamped zoom value for a wheel event (`deltaMode`: 0=pixel,
 * 1=line ×16, 2=page ×100; clamped to `[-3, 3]` steps; §4.5).
 */
export const wheelZoomNext = (
  z: DrawingAxisBinding,
  currentZoom: number,
  deltaY: number,
  deltaMode: number,
): number | undefined => {
  if (!(Number.isFinite(deltaY) && Number.isFinite(currentZoom) && currentZoom > 0)) {
    return undefined;
  }
  const pxDelta = deltaMode === 1 ? deltaY * 16.0 : deltaMode === 2 ? deltaY * 100.0 : deltaY;
  const deltaSteps = Math.max(-3.0, Math.min(3.0, pxDelta / 100.0));
  const rawNext =
    currentZoom * Math.pow(DEFAULT_ZOOM_STEP_FACTOR, -deltaSteps * effectiveSensitivity(z));
  if (!Number.isFinite(rawNext)) return undefined;
  const clamped = clampChannel(true, z, rawNext);
  return clamped !== currentZoom ? clamped : undefined;
};

/**
 * Compute atomic reset writes for all declared channels when `m.reset === true`
 * (omitting channels already equal to their resolved initial value; §4.6).
 */
export const resetUpdates = (
  m: DrawingManipulation,
  currentValues: ReadonlyMap<string, number>,
): readonly (readonly [string, number])[] => {
  if (!m.reset) return [];
  const out: (readonly [string, number])[] = [];
  const entries: readonly (readonly [boolean, DrawingAxisBinding | undefined])[] = [
    [false, m.x],
    [false, m.y],
    [false, m.panX],
    [false, m.panY],
    [true, m.zoom],
  ];
  for (const [isZoom, axis] of entries) {
    if (axis === undefined) continue;
    const init = resolveInitial(isZoom, axis);
    const upd = diffUpdate(currentValues, axis.stateKey, init);
    if (upd !== undefined) out.push(upd);
  }
  return out;
};

/**
 * Resolve a keyboard event on the focused drawing surface (charter §4.7).
 * Never intercepts `Tab`, `Ctrl+0`, `Ctrl+Plus`/`Ctrl+Minus`, or keys for
 * undeclared capabilities.
 */
export const keyIntent = (
  m: DrawingManipulation,
  viewBox: ViewBox,
  key: string,
  mods: KeyModifiers,
  currentValues: ReadonlyMap<string, number>,
): KeyOutcome => {
  const noSysMod = !mods.ctrl && !mods.meta && !mods.alt;

  if (key === 'Tab') return { kind: 'Unhandled' };
  if (key === 'Escape' && noSysMod) return { kind: 'CancelDrag' };

  if ((key === '0' || key === 'Home') && noSysMod && m.reset) {
    return { kind: 'Updates', updates: resetUpdates(m, currentValues) };
  }

  if ((key === '+' || key === '=' || key === '-' || key === '_') && noSysMod) {
    const z = m.zoom;
    if (z === undefined) return { kind: 'Unhandled' };
    const zoomIn = key === '+' || key === '=';
    const cur = currentValues.get(z.stateKey) ?? resolveInitial(true, z);
    let rawNext: number;
    if (z.step !== undefined && Number.isFinite(z.step) && z.step > 0) {
      const delta = mods.shift ? 2.0 * z.step : z.step;
      rawNext = zoomIn ? cur + delta : cur - delta;
    } else {
      const factor = mods.shift
        ? DEFAULT_ZOOM_STEP_FACTOR * DEFAULT_ZOOM_STEP_FACTOR
        : DEFAULT_ZOOM_STEP_FACTOR;
      rawNext = zoomIn ? cur * factor : cur / factor;
    }
    if (!Number.isFinite(rawNext)) return { kind: 'Updates', updates: [] };
    const clamped = clampChannel(true, z, rawNext);
    return { kind: 'Updates', updates: clamped !== cur ? [[z.stateKey, clamped]] : [] };
  }

  if (
    (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'ArrowUp' || key === 'ArrowDown') &&
    !mods.meta &&
    !mods.alt
  ) {
    const isHorizontal = key === 'ArrowLeft' || key === 'ArrowRight';
    const dir = key === 'ArrowLeft' || key === 'ArrowUp' ? -1.0 : 1.0;
    const primary = isHorizontal ? m.x : m.y;
    const pan = isHorizontal ? m.panX : m.panY;
    const span = isHorizontal ? viewBox.width : viewBox.height;

    let target: readonly [DrawingAxisBinding, number] | undefined;
    if (!mods.shift && !mods.ctrl) {
      target = primary !== undefined ? [primary, 1.0] : pan !== undefined ? [pan, 1.0] : undefined;
    } else if (mods.shift && !mods.ctrl) {
      target = pan !== undefined ? [pan, 1.0] : primary !== undefined ? [primary, 10.0] : undefined;
    } else if (!mods.shift && mods.ctrl) {
      target = primary !== undefined ? [primary, 0.1] : pan !== undefined ? [pan, 0.1] : undefined;
    } else {
      target = pan !== undefined ? [pan, 0.1] : primary !== undefined ? [primary, 0.1] : undefined;
    }

    if (target === undefined) return { kind: 'Unhandled' };
    const [axis, mult] = target;
    const cur = currentValues.get(axis.stateKey) ?? resolveInitial(false, axis);
    const stepSize = effectiveLinearStep(span, axis);
    const rawNext = cur + dir * effectiveSign(axis) * stepSize * mult;
    if (!Number.isFinite(rawNext)) return { kind: 'Updates', updates: [] };
    const clamped = clampChannel(false, axis, rawNext);
    return { kind: 'Updates', updates: clamped !== cur ? [[axis.stateKey, clamped]] : [] };
  }

  return { kind: 'Unhandled' };
};

/**
 * Derive `aria-keyshortcuts` listing ONLY the shortcuts active for declared
 * channels (never advertising keys for undeclared capabilities; §4.7).
 */
export const ariaKeyShortcuts = (m: DrawingManipulation): string => {
  const parts: string[] = [];
  if (m.x !== undefined || m.panX !== undefined) {
    parts.push('ArrowLeft', 'ArrowRight');
  }
  if (m.y !== undefined || m.panY !== undefined) {
    parts.push('ArrowUp', 'ArrowDown');
  }
  if (m.panX !== undefined) {
    parts.push('Shift+ArrowLeft', 'Shift+ArrowRight');
  }
  if (m.panY !== undefined) {
    parts.push('Shift+ArrowUp', 'Shift+ArrowDown');
  }
  if (m.zoom !== undefined) {
    parts.push('+', '-');
  }
  if (m.reset) {
    parts.push('0', 'Home');
  }
  return parts.join(' ');
};

/**
 * Construct the canonical `Action<TMsg>` (`Action.SetState` for 1 write,
 * `Action.Chain` for 2+ writes) for a list of `(stateKey, value)` updates (§5.2).
 */
export const updatesToAction = <TMsg>(
  updates: readonly (readonly [string, number])[],
): Action<TMsg> | undefined => {
  if (updates.length === 0) return undefined;
  if (updates.length === 1) {
    const [key, value] = updates[0]!;
    return { kind: 'SetState', key, value };
  }
  return {
    kind: 'Chain',
    actions: updates.map(([key, value]): Action<TMsg> => ({ kind: 'SetState', key, value })),
  };
};
