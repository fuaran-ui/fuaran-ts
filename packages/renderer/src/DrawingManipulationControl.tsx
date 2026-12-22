// ============================================================================
//  @fuaran-ui/renderer — interactive 2D surface manipulation & draggable
//  handles React component for `DrawingSpec.manipulation` and
//  `DrawingSpec.handles` (Phases 3076–3077, charter §4.2–§4.7, §5.2).
//
//  Every geometric calculation, drag/pan delta from gesture-start snapshot,
//  two-finger pinch/pan step, scroll-safe wheel gate, reset calculation,
//  handle coordinate resolution/clamping, keyboard intent resolution, and
//  ARIA derivation lives in `drawingManipulationModel.ts` and
//  `drawingHandlesModel.ts`.
//
//  This component owns DOM lifecycle only: pointer capture, handle-over-surface
//  hit precedence (`stopPropagation()` + handle capture above shapes), touch
//  pointer map with jump-free 1↔2 finger re-anchoring, non-passive
//  focus-or-modifier-gated wheel listener (attached strictly when `zoom` is
//  declared), dblclick reset, keyboard handling, and `Escape` drag
//  cancellation — dispatching strictly through `Action.SetState` /
//  `Action.Chain` via `dispatchUpdates`.
// ============================================================================

import { memo, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent, PointerEvent, ReactElement } from 'react';

import type { DrawingHandle, DrawingManipulation, DrawingSpec } from '@fuaran-ui/schema';

import {
  dragHandleUpdates,
  effectiveHandleHitRadius,
  handleAriaAttributes,
  handleKeyIntent,
  resolveHandleCoords,
} from './drawingHandlesModel.js';
import {
  ariaKeyShortcuts,
  cancelRestoreUpdates,
  dragUpdates,
  hasSecondaryPan,
  isWheelArmed,
  keyIntent,
  pointerDragMode,
  resetUpdates,
  resolveInitial,
  snapshotChannels,
  twoFingerUpdates,
  wheelZoomNext,
  type DragMode,
  type ManipulationRect,
} from './drawingManipulationModel.js';
import { trustedHtml } from './trustedTypes.js';

export interface ResolvedDrawingHandle {
  readonly handle: DrawingHandle;
  readonly label: string;
}

export interface DrawingManipulationControlProps {
  readonly spec: DrawingSpec;
  readonly manipulation?: DrawingManipulation;
  readonly handles?: readonly ResolvedDrawingHandle[];
  readonly ariaLabel: string;
  readonly svgHtml: string;
  readonly readNum?: (key: string) => number | undefined;
  readonly readCurrent?: () => ReadonlyMap<string, number>;
  readonly dispatchUpdates: (updates: readonly (readonly [string, number])[]) => void;
}

type GestureState =
  | { readonly kind: 'Idle' }
  | {
      readonly kind: 'SinglePointer';
      readonly pointerId: number;
      readonly mode: DragMode;
      readonly startX: number;
      readonly startY: number;
      readonly startValues: ReadonlyMap<string, number>;
      readonly suppressContextMenu: boolean;
    }
  | {
      readonly kind: 'TwoFinger';
      readonly p1: number;
      readonly p2: number;
      readonly startMidX: number;
      readonly startMidY: number;
      readonly startDist: number;
      readonly startValues: ReadonlyMap<string, number>;
    };

const readSvgRect = (containerEl: HTMLDivElement): ManipulationRect | undefined => {
  const target = containerEl.querySelector('svg') ?? containerEl;
  const r = target.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
};

const readOwnerSvgRect = (
  currentTarget: SVGGElement,
  containerEl: HTMLDivElement | null,
): ManipulationRect | undefined => {
  const target = currentTarget.ownerSVGElement ?? containerEl?.querySelector('svg') ?? containerEl;
  if (
    target === null ||
    target === undefined ||
    typeof target.getBoundingClientRect !== 'function'
  ) {
    return undefined;
  }
  const r = target.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
};

export const focusNoScroll = (el: Element): void => {
  try {
    if (typeof (el as HTMLElement).focus === 'function') {
      (el as HTMLElement).focus({ preventScroll: true });
    }
  } catch {
    // Ignore environments whose focus() rejects options.
  }
};

export const setCapture = (el: Element, pointerId: number): void => {
  try {
    if (typeof el.setPointerCapture === 'function') el.setPointerCapture(pointerId);
  } catch {
    // jsdom / synthetic pointer events without an active browser pointer id.
  }
};

export const releaseCapture = (el: Element, pointerId: number): void => {
  try {
    if (
      typeof el.hasPointerCapture === 'function' &&
      el.hasPointerCapture(pointerId) &&
      typeof el.releasePointerCapture === 'function'
    ) {
      el.releasePointerCapture(pointerId);
    }
  } catch {
    // Ignore when capture was already released.
  }
};

const isInsideHandle = (target: EventTarget | null): boolean => {
  if (target === null || typeof (target as Element).closest !== 'function') return false;
  return (target as Element).closest('.fuaran-drawing-handle') !== null;
};

export const containsActiveElement = (el: HTMLElement): boolean =>
  typeof document !== 'undefined' &&
  document.activeElement !== null &&
  el.contains(document.activeElement);

const twoPointMetrics = (
  p1: readonly [number, number],
  p2: readonly [number, number],
): readonly [number, number, number] => {
  const mx = (p1[0] + p2[0]) / 2.0;
  const my = (p1[1] + p2[1]) / 2.0;
  const dx = p2[0] - p1[0];
  const dy = p2[1] - p1[1];
  return [mx, my, Math.sqrt(dx * dx + dy * dy)];
};

const readSurfaceSnapshot = (p: DrawingManipulationControlProps): ReadonlyMap<string, number> => {
  if (p.readCurrent !== undefined) return p.readCurrent();
  if (p.manipulation !== undefined && p.readNum !== undefined) {
    return snapshotChannels(p.manipulation, p.readNum);
  }
  return new Map();
};

const readNumericState = (
  p: DrawingManipulationControlProps,
): ((key: string) => number | undefined) => p.readNum ?? ((key) => p.readCurrent?.().get(key));

const StaticSvgHost = memo(function StaticSvgHost({
  svgHtml,
}: {
  readonly svgHtml: string;
}): ReactElement {
  return <div dangerouslySetInnerHTML={{ __html: trustedHtml(svgHtml) }} />;
});

export function DrawingManipulationControl(props: DrawingManipulationControlProps): ReactElement {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [draggingHandleId, setDraggingHandleId] = useState<string | undefined>(undefined);
  const gestureRef = useRef<GestureState>({ kind: 'Idle' });
  const activeHandleRef = useRef<readonly [string, number] | undefined>(undefined);
  const touchPointsRef = useRef<Map<number, readonly [number, number]>>(new Map());
  const suppressNextContextRef = useRef(false);
  const latestPropsRef = useRef<DrawingManipulationControlProps>(props);
  latestPropsRef.current = props;

  const hasZoom = props.manipulation?.zoom !== undefined;

  // Scroll-safe wheel listener: attached strictly when `manipulation.zoom` is
  // declared (`passive: false` so armed zoom can call `preventDefault()` while
  // unfocused wheel events flow straight through to page scroll; §4.5).
  useEffect(() => {
    if (!hasZoom) return undefined;
    const el = containerRef.current;
    if (el === null) return undefined;

    const onWheel = (ev: WheelEvent): void => {
      const p = latestPropsRef.current;
      const z = p.manipulation?.zoom;
      if (z === undefined) return;
      const armed = isWheelArmed(containsActiveElement(el), ev.ctrlKey, ev.metaKey, ev.altKey);
      if (!armed) return;
      ev.preventDefault();
      const cur = readSurfaceSnapshot(p);
      const curZoom = cur.get(z.stateKey) ?? resolveInitial(true, z);
      const nextZoom = wheelZoomNext(z, curZoom, ev.deltaY, ev.deltaMode);
      if (nextZoom !== undefined) {
        p.dispatchUpdates([[z.stateKey, nextZoom]]);
      }
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [hasZoom]);

  const resolvedHandles = props.handles ?? [];
  const readNum = readNumericState(props);

  const renderHandlesOverlay = (): ReactElement | null => {
    if (resolvedHandles.length === 0) return null;
    const vb = props.spec.viewBox;
    const viewBoxAttr = `${vb.minX} ${vb.minY} ${vb.width} ${vb.height}`;
    const span = Math.max(vb.width, vb.height);

    const handleNodes = resolvedHandles.map((rh) => {
      const h = rh.handle;
      const [cx, cy] = resolveHandleCoords(vb, readNum, h);
      const aria = handleAriaAttributes(vb, h, cx, cy);
      const hitR = effectiveHandleHitRadius(vb, h);
      const dotR = Math.max(hitR * 0.35, Math.min(hitR, span * 0.014));
      const isDraggingThis = draggingHandleId === h.id;
      const handleClass = isDraggingThis
        ? 'fuaran-drawing-handle fuaran-drawing-handle--dragging'
        : 'fuaran-drawing-handle';

      const onHandlePointerDown = (ev: PointerEvent<SVGGElement>): void => {
        // Strict handle-over-surface hit precedence (§4.3): stop propagation
        // and capture the pointer on this handle so surface drag/pan/dblclick
        // never activate.
        ev.stopPropagation();
        ev.preventDefault();
        const target = ev.currentTarget;
        const pid = ev.pointerId;
        focusNoScroll(target);
        setCapture(target, pid);
        activeHandleRef.current = [h.id, pid];
        setDraggingHandleId(h.id);
      };

      const onHandlePointerMove = (ev: PointerEvent<SVGGElement>): void => {
        const active = activeHandleRef.current;
        if (active === undefined || active[0] !== h.id || active[1] !== ev.pointerId) return;
        ev.stopPropagation();
        const p = latestPropsRef.current;
        const rect = readOwnerSvgRect(ev.currentTarget, containerRef.current);
        if (rect === undefined) return;
        const updates = dragHandleUpdates(
          p.spec.viewBox,
          rect,
          h,
          ev.clientX,
          ev.clientY,
          readNumericState(p),
        );
        if (updates.length > 0) p.dispatchUpdates(updates);
      };

      const finishHandlePointer = (ev: PointerEvent<SVGGElement>): void => {
        const active = activeHandleRef.current;
        if (active === undefined || active[0] !== h.id || active[1] !== ev.pointerId) return;
        ev.stopPropagation();
        releaseCapture(ev.currentTarget, ev.pointerId);
        activeHandleRef.current = undefined;
        setDraggingHandleId(undefined);
      };

      const onHandleKeyDown = (ev: KeyboardEvent<SVGGElement>): void => {
        const p = latestPropsRef.current;
        const outcome = handleKeyIntent(
          p.spec.viewBox,
          h,
          ev.key,
          { shift: ev.shiftKey, ctrl: ev.ctrlKey, meta: ev.metaKey, alt: ev.altKey },
          readNumericState(p),
        );
        if (outcome.kind === 'Unhandled') return;
        ev.preventDefault();
        ev.stopPropagation();
        if (outcome.updates.length > 0) p.dispatchUpdates(outcome.updates);
      };

      return (
        <g
          key={h.id}
          className={handleClass}
          data-fuaran-handle-id={h.id}
          role="slider"
          aria-roledescription={aria.roleDescription}
          tabIndex={0}
          aria-label={rh.label}
          aria-valuemin={aria.valueMin}
          aria-valuemax={aria.valueMax}
          aria-valuenow={aria.valueNow}
          aria-valuetext={aria.valueText}
          {...(aria.keyShortcuts !== '' ? { 'aria-keyshortcuts': aria.keyShortcuts } : {})}
          onKeyDown={onHandleKeyDown}
          onPointerDown={onHandlePointerDown}
          onPointerMove={onHandlePointerMove}
          onPointerUp={finishHandlePointer}
          onPointerCancel={finishHandlePointer}
          onClick={(ev) => ev.stopPropagation()}
          onDoubleClick={(ev) => ev.stopPropagation()}
        >
          <title>{rh.label}</title>
          <circle className="fuaran-drawing-handle-hit" cx={cx} cy={cy} r={hitR} />
          <circle className="fuaran-drawing-handle-dot" cx={cx} cy={cy} r={dotR} />
        </g>
      );
    });

    return (
      <svg
        className="fuaran-drawing-handles-overlay"
        viewBox={viewBoxAttr}
        preserveAspectRatio="xMidYMid meet"
      >
        <g className="fuaran-drawing-handles">{handleNodes}</g>
      </svg>
    );
  };

  const handlesOverlay = renderHandlesOverlay();

  if (props.manipulation === undefined) {
    // Handles-only interactive drawing: NO surface tabIndex or surface role/listeners (§4.7).
    return (
      <div ref={containerRef} className="fuaran-drawing-interactive">
        <StaticSvgHost svgHtml={props.svgHtml} />
        {handlesOverlay}
      </div>
    );
  }

  const manip = props.manipulation;
  const className = dragging
    ? 'fuaran-drawing-interactive fuaran-drawing-surface fuaran-drawing-surface--dragging'
    : 'fuaran-drawing-interactive fuaran-drawing-surface';

  const shortcuts = ariaKeyShortcuts(manip);

  const onPointerDown = (ev: PointerEvent<HTMLDivElement>): void => {
    if (isInsideHandle(ev.target)) return;
    const el = containerRef.current;
    if (el === null) return;
    const p = latestPropsRef.current;
    const m = p.manipulation;
    if (m === undefined) return;
    focusNoScroll(el);

    const pid = ev.pointerId;
    const cx = ev.clientX;
    const cy = ev.clientY;
    const ptype = ev.pointerType;

    if (ptype === 'touch') {
      const active = touchPointsRef.current;
      if (active.has(pid) || active.size < 2) {
        const nextActive = new Map(active);
        nextActive.set(pid, [cx, cy]);
        touchPointsRef.current = nextActive;
        setCapture(el, pid);

        const entries = Array.from(nextActive.entries());
        if (entries.length === 1) {
          const [p1, [x1, y1]] = entries[0]!;
          const mode = pointerDragMode(m, 0, false);
          if (mode !== undefined) {
            gestureRef.current = {
              kind: 'SinglePointer',
              pointerId: p1,
              mode,
              startX: x1,
              startY: y1,
              startValues: readSurfaceSnapshot(p),
              suppressContextMenu: false,
            };
            setDragging(true);
          } else {
            gestureRef.current = { kind: 'Idle' };
          }
        } else if (entries.length === 2) {
          const [p1, pt1] = entries[0]!;
          const [p2, pt2] = entries[1]!;
          const [mx, my, dist] = twoPointMetrics(pt1, pt2);
          gestureRef.current = {
            kind: 'TwoFinger',
            p1,
            p2,
            startMidX: mx,
            startMidY: my,
            startDist: dist,
            startValues: readSurfaceSnapshot(p),
          };
          setDragging(true);
        }
      }
      return;
    }

    const mode = pointerDragMode(m, ev.button, ev.shiftKey);
    if (mode === undefined) return;
    ev.preventDefault();
    setCapture(el, pid);
    const suppressCtx = ev.button === 2 && hasSecondaryPan(m);
    suppressNextContextRef.current = suppressCtx;
    gestureRef.current = {
      kind: 'SinglePointer',
      pointerId: pid,
      mode,
      startX: cx,
      startY: cy,
      startValues: readSurfaceSnapshot(p),
      suppressContextMenu: suppressCtx,
    };
    setDragging(true);
  };

  const onPointerMove = (ev: PointerEvent<HTMLDivElement>): void => {
    const el = containerRef.current;
    if (el === null) return;
    const p = latestPropsRef.current;
    const m = p.manipulation;
    if (m === undefined) return;
    const pid = ev.pointerId;
    const cx = ev.clientX;
    const cy = ev.clientY;

    if (ev.pointerType === 'touch' && touchPointsRef.current.has(pid)) {
      const next = new Map(touchPointsRef.current);
      next.set(pid, [cx, cy]);
      touchPointsRef.current = next;
    }

    const rect = readSvgRect(el);
    if (rect === undefined) return;

    const gesture = gestureRef.current;
    if (gesture.kind === 'SinglePointer' && gesture.pointerId === pid) {
      const updates = dragUpdates(
        m,
        gesture.mode,
        p.spec.viewBox,
        rect,
        [gesture.startX, gesture.startY],
        [cx, cy],
        gesture.startValues,
        readSurfaceSnapshot(p),
      );
      if (updates.length > 0) p.dispatchUpdates(updates);
    } else if (gesture.kind === 'TwoFinger' && (pid === gesture.p1 || pid === gesture.p2)) {
      const pt1 = touchPointsRef.current.get(gesture.p1);
      const pt2 = touchPointsRef.current.get(gesture.p2);
      if (pt1 === undefined || pt2 === undefined) return;
      const curMetrics = twoPointMetrics(pt1, pt2);
      const updates = twoFingerUpdates(
        m,
        p.spec.viewBox,
        rect,
        [gesture.startMidX, gesture.startMidY, gesture.startDist],
        curMetrics,
        gesture.startValues,
        readSurfaceSnapshot(p),
      );
      if (updates.length > 0) p.dispatchUpdates(updates);
    }
  };

  const finishPointer = (ev: PointerEvent<HTMLDivElement>): void => {
    const pid = ev.pointerId;
    const el = containerRef.current;
    if (el !== null) releaseCapture(el, pid);
    const p = latestPropsRef.current;

    if (ev.pointerType === 'touch' && touchPointsRef.current.has(pid)) {
      const remaining = new Map(touchPointsRef.current);
      remaining.delete(pid);
      touchPointsRef.current = remaining;

      const entries = Array.from(remaining.entries());
      if (entries.length === 1 && p.manipulation !== undefined) {
        // Re-anchor surviving finger cleanly at its current position and
        // current channel values — zero jump on finger-up (§4.4).
        const [survId, [sx, sy]] = entries[0]!;
        const mode = pointerDragMode(p.manipulation, 0, false);
        if (mode !== undefined) {
          gestureRef.current = {
            kind: 'SinglePointer',
            pointerId: survId,
            mode,
            startX: sx,
            startY: sy,
            startValues: readSurfaceSnapshot(p),
            suppressContextMenu: false,
          };
          setDragging(true);
        } else {
          gestureRef.current = { kind: 'Idle' };
          setDragging(false);
        }
      } else if (entries.length === 0) {
        gestureRef.current = { kind: 'Idle' };
        setDragging(false);
      }
      return;
    }

    if (gestureRef.current.kind === 'SinglePointer' && gestureRef.current.pointerId === pid) {
      gestureRef.current = { kind: 'Idle' };
      setDragging(false);
    }
  };

  const onContextMenu = (ev: MouseEvent<HTMLDivElement>): void => {
    const p = latestPropsRef.current;
    if (p.manipulation === undefined || !hasSecondaryPan(p.manipulation)) return;
    const activeRight =
      gestureRef.current.kind === 'SinglePointer' && gestureRef.current.suppressContextMenu;
    if (activeRight || suppressNextContextRef.current) {
      ev.preventDefault();
      suppressNextContextRef.current = false;
    }
  };

  const onDoubleClick = (ev: MouseEvent<HTMLDivElement>): void => {
    if (isInsideHandle(ev.target)) return;
    const p = latestPropsRef.current;
    if (p.manipulation === undefined || !p.manipulation.reset) return;
    const updates = resetUpdates(p.manipulation, readSurfaceSnapshot(p));
    if (updates.length > 0) p.dispatchUpdates(updates);
  };

  const onKeyDown = (ev: KeyboardEvent<HTMLDivElement>): void => {
    if (isInsideHandle(ev.target)) return;
    const p = latestPropsRef.current;
    const m = p.manipulation;
    if (m === undefined) return;
    const outcome = keyIntent(
      m,
      p.spec.viewBox,
      ev.key,
      { shift: ev.shiftKey, ctrl: ev.ctrlKey, meta: ev.metaKey, alt: ev.altKey },
      readSurfaceSnapshot(p),
    );
    if (outcome.kind === 'Unhandled') return;
    if (outcome.kind === 'CancelDrag') {
      const gesture = gestureRef.current;
      if (gesture.kind === 'Idle') return;
      ev.preventDefault();
      const el = containerRef.current;
      if (el !== null) {
        if (gesture.kind === 'SinglePointer') {
          releaseCapture(el, gesture.pointerId);
        } else {
          releaseCapture(el, gesture.p1);
          releaseCapture(el, gesture.p2);
        }
      }
      touchPointsRef.current = new Map();
      gestureRef.current = { kind: 'Idle' };
      setDragging(false);
      const restore = cancelRestoreUpdates(m, gesture.startValues, readSurfaceSnapshot(p));
      if (restore.length > 0) p.dispatchUpdates(restore);
      return;
    }
    ev.preventDefault();
    if (outcome.updates.length > 0) p.dispatchUpdates(outcome.updates);
  };

  return (
    <div
      ref={containerRef}
      className={className}
      role="group"
      aria-roledescription="interactive drawing"
      tabIndex={0}
      aria-label={props.ariaLabel}
      {...(shortcuts !== '' ? { 'aria-keyshortcuts': shortcuts } : {})}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finishPointer}
      onPointerCancel={finishPointer}
      onContextMenu={onContextMenu}
      onDoubleClick={onDoubleClick}
    >
      <StaticSvgHost svgHtml={props.svgHtml} />
      {handlesOverlay}
    </div>
  );
}
