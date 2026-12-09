// ============================================================================
//  @fuaran-ui/renderer — interactive 2D surface manipulation React component
//  for `DrawingSpec.manipulation` (Phase 3076, charter §4.2–§4.7, §5.2).
//
//  Every geometric calculation, drag/pan delta from gesture-start snapshot,
//  two-finger pinch/pan step, scroll-safe wheel gate, reset calculation,
//  keyboard intent resolution, and `aria-keyshortcuts` derivation lives in
//  `drawingManipulationModel.ts`.
//
//  This component owns DOM lifecycle only: pointer capture, touch pointer map
//  with jump-free 1↔2 finger re-anchoring, non-passive focus-or-modifier-gated
//  wheel listener (attached strictly when `zoom` is declared), dblclick reset,
//  keyboard handling, and `Escape` drag cancellation — dispatching strictly
//  through `Action.SetState` / `Action.Chain` via `dispatchUpdates`.
// ============================================================================

import { memo, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent, PointerEvent, ReactElement } from 'react';

import type { DrawingManipulation, DrawingSpec } from '@fuaran-ui/schema';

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
  twoFingerUpdates,
  wheelZoomNext,
  type DragMode,
  type ManipulationRect,
} from './drawingManipulationModel.js';
import { trustedHtml } from './trustedTypes.js';

export interface DrawingManipulationControlProps {
  readonly spec: DrawingSpec;
  readonly manipulation: DrawingManipulation;
  readonly ariaLabel: string;
  readonly svgHtml: string;
  readonly readCurrent: () => ReadonlyMap<string, number>;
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

const focusNoScroll = (el: HTMLDivElement): void => {
  try {
    el.focus({ preventScroll: true });
  } catch {
    // Ignore environments whose focus() rejects options.
  }
};

const setCapture = (el: HTMLDivElement, pointerId: number): void => {
  try {
    if (typeof el.setPointerCapture === 'function') el.setPointerCapture(pointerId);
  } catch {
    // jsdom / synthetic pointer events without an active browser pointer id.
  }
};

const releaseCapture = (el: HTMLDivElement, pointerId: number): void => {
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

const containsActiveElement = (el: HTMLDivElement): boolean =>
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
  const gestureRef = useRef<GestureState>({ kind: 'Idle' });
  const touchPointsRef = useRef<Map<number, readonly [number, number]>>(new Map());
  const suppressNextContextRef = useRef(false);
  const latestPropsRef = useRef<DrawingManipulationControlProps>(props);
  latestPropsRef.current = props;

  const hasZoom = props.manipulation.zoom !== undefined;

  // Scroll-safe wheel listener: attached strictly when `manipulation.zoom` is
  // declared (`passive: false` so armed zoom can call `preventDefault()` while
  // unfocused wheel events flow straight through to page scroll; §4.5).
  useEffect(() => {
    if (!hasZoom) return undefined;
    const el = containerRef.current;
    if (el === null) return undefined;

    const onWheel = (ev: WheelEvent): void => {
      const p = latestPropsRef.current;
      const z = p.manipulation.zoom;
      if (z === undefined) return;
      const armed = isWheelArmed(containsActiveElement(el), ev.ctrlKey, ev.metaKey, ev.altKey);
      if (!armed) return;
      ev.preventDefault();
      const cur = p.readCurrent();
      const curZoom = cur.get(z.stateKey) ?? resolveInitial(true, z);
      const nextZoom = wheelZoomNext(z, curZoom, ev.deltaY, ev.deltaMode);
      if (nextZoom !== undefined) {
        p.dispatchUpdates([[z.stateKey, nextZoom]]);
      }
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [hasZoom]);

  const className = dragging
    ? 'fuaran-drawing-interactive fuaran-drawing-surface fuaran-drawing-surface--dragging'
    : 'fuaran-drawing-interactive fuaran-drawing-surface';

  const shortcuts = ariaKeyShortcuts(props.manipulation);

  const onPointerDown = (ev: PointerEvent<HTMLDivElement>): void => {
    if (isInsideHandle(ev.target)) return;
    const el = containerRef.current;
    if (el === null) return;
    const p = latestPropsRef.current;
    const m = p.manipulation;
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
              startValues: p.readCurrent(),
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
            startValues: p.readCurrent(),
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
      startValues: p.readCurrent(),
      suppressContextMenu: suppressCtx,
    };
    setDragging(true);
  };

  const onPointerMove = (ev: PointerEvent<HTMLDivElement>): void => {
    const el = containerRef.current;
    if (el === null) return;
    const p = latestPropsRef.current;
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
        p.manipulation,
        gesture.mode,
        p.spec.viewBox,
        rect,
        [gesture.startX, gesture.startY],
        [cx, cy],
        gesture.startValues,
        p.readCurrent(),
      );
      if (updates.length > 0) p.dispatchUpdates(updates);
    } else if (gesture.kind === 'TwoFinger' && (pid === gesture.p1 || pid === gesture.p2)) {
      const pt1 = touchPointsRef.current.get(gesture.p1);
      const pt2 = touchPointsRef.current.get(gesture.p2);
      if (pt1 === undefined || pt2 === undefined) return;
      const curMetrics = twoPointMetrics(pt1, pt2);
      const updates = twoFingerUpdates(
        p.manipulation,
        p.spec.viewBox,
        rect,
        [gesture.startMidX, gesture.startMidY, gesture.startDist],
        curMetrics,
        gesture.startValues,
        p.readCurrent(),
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
      if (entries.length === 1) {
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
            startValues: p.readCurrent(),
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
    if (!hasSecondaryPan(p.manipulation)) return;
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
    if (!p.manipulation.reset) return;
    const updates = resetUpdates(p.manipulation, p.readCurrent());
    if (updates.length > 0) p.dispatchUpdates(updates);
  };

  const onKeyDown = (ev: KeyboardEvent<HTMLDivElement>): void => {
    const p = latestPropsRef.current;
    const outcome = keyIntent(
      p.manipulation,
      p.spec.viewBox,
      ev.key,
      { shift: ev.shiftKey, ctrl: ev.ctrlKey, meta: ev.metaKey, alt: ev.altKey },
      p.readCurrent(),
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
      const restore = cancelRestoreUpdates(p.manipulation, gesture.startValues, p.readCurrent());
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
    </div>
  );
}
