// ============================================================================
//  Reading and exploring a drawn chart in the browser (Phase 3128): the rule and
//  its card, the legend's buttons, zooming and selecting along the x axis, and the
//  navigator. The twin of the reference client's `ChartExplorationControl`.
//
//  What a gesture MEANS is the charts module's (`chartExploration`), over the
//  readout its lowering publishes; this file holds the DOM's half: pointers, keys,
//  focus, and where things stand on the page. It lies over the picture, so an
//  `<svg>` and a canvas are explored alike, and the picture's own tooltips do not
//  open under it.
//
//  A chart whose marks stand on no axis (Phase 3130, D95) is read mark by mark, and
//  `ChartMarks` is the whole of that.
//
//  Moving the rule re-renders nothing: the rule, its dots and its card are written
//  straight to elements React created and leaves empty.
// ============================================================================

import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import type {
  ChartExploration as Steps,
  ChartNavigatorPart,
  ChartReadout,
  ChartReadoutEntry,
  ChartReadoutMark,
  ChartStop,
  ChartView,
  ChartWindow,
} from '@fuaran-ui/charts';
import type { JsonValue } from '@fuaran-ui/schema';

import type { ResolvedDrawingHandle } from '../DrawingManipulationControl.js';
import {
  DrawingHandles,
  containsActiveElement,
  focusNoScroll,
  releaseCapture,
  setCapture,
} from '../DrawingManipulationControl.js';
import { formatNum } from '../drawingSvg.js';
import { readHeldHandles } from '../drawingHandlesModel.js';
import { isWheelArmed } from '../drawingManipulationModel.js';

type Span = readonly [number, number];

export interface ChartExplorationProps {
  /** What the charts module registered. */
  readonly steps: Steps;
  /** The chart's name, for the plot's label. */
  readonly name: string;
  /** The drawing's own size. */
  readonly width: number;
  readonly height: number;
  /** The readout of the whole chart, and of a view of it. */
  readonly whole: ChartReadout;
  readonly readout: (view: ChartView) => ChartReadout | undefined;
  /** The chart drawn in a view. */
  readonly picture: (view: ChartView) => ReactNode;
  /** What state holds: the window, the values under the chart's handles, and the selection
   * with its values. */
  readonly window: ChartWindow | undefined;
  readonly held: ChartView['held'];
  readonly selection: ChartWindow | undefined;
  readonly selectedValues: Span | undefined;
  readonly viewportKey: string | undefined;
  readonly brushKey: string | undefined;
  readonly navigator: boolean;
  /** Whose state the keys name: charts share a crosshair only within one. */
  readonly scope: object;
  readonly write: (key: string, value: JsonValue | undefined) => void;
  /** The handles of a view (Phase 3129), and what state holds under a key. */
  readonly handles: (view: ChartView) => readonly ResolvedDrawingHandle[];
  readonly state: (key: string) => unknown;
  /** Called with the id of the mark a reader chose by key. */
  readonly pick: (markId: string) => void;
}

// ─── DOM seams ───────────────────────────────────────────────────────────────

/** The card is a popover where the browser has them: it then stands above every other
 * layer and inside no scroller, so `position: fixed` means the viewport. */
const showCard = (el: HTMLElement, opened: boolean): void => {
  try {
    if (typeof el.showPopover === 'function' && opened !== el.matches(':popover-open')) {
      if (opened) el.showPopover();
      else el.hidePopover();
    }
  } catch {
    // A page without popovers shows it where it stands.
  }
  el.style.display = opened ? '' : 'none';
};

/** Click what the picture has under a point, as if this layer were not over it. */
const clickThrough = (host: HTMLElement, clientX: number, clientY: number): void => {
  const over = document.elementsFromPoint?.(clientX, clientY) ?? [];
  over
    .find((el) => host.contains(el) && el.closest('.fuaran-chart-explore-layer') === null)
    ?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX, clientY }));
};

const element = (tag: string, className: string, text = ''): HTMLElement => {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  return el;
};

const percent = (v: number): string => `${Math.floor(v * 1000.0 + 0.5) / 1000.0}%`;

// ─── Charts that share a crosshair ───────────────────────────────────────────

type Listener = (stop: ChartStop | undefined) => void;

/** The charts that name one viewport key, and what each is told when another is read.
 * It is the page's own: a crosshair is never state. */
const linked = new WeakMap<object, Map<string, Set<Listener>>>();

const join = (scope: object, key: string, listener: Listener): (() => void) => {
  let keys = linked.get(scope);
  if (keys === undefined) linked.set(scope, (keys = new Map<string, Set<Listener>>()));
  let group = keys.get(key);
  if (group === undefined) keys.set(key, (group = new Set<Listener>()));
  group.add(listener);
  const joined = group;
  return () => void joined.delete(listener);
};

// ─── What the component keeps ────────────────────────────────────────────────

/** What a reader has done that state has not caught up with. It holds only while state
 * is what it was when it was done, so another writer always wins. */
interface Draft<T> {
  readonly over: string;
  readonly is: T | undefined;
}

/** A span of the chart's stops, and the values it holds on a planar chart. */
interface Selected {
  readonly span: Span;
  readonly values: Span | undefined;
}

/** What is being read: a stop of the WHOLE chart, so it stays put when the window
 * moves; an entry there; and where the pointer is, when one is reading. */
interface Reading {
  readonly stop: number;
  readonly entry: number;
  readonly near?: number;
  /** Another chart is being read: the rule shows, the card does not. */
  readonly linked?: boolean;
}

type Drag = 'Select' | 'Zoom' | 'Pan';

interface Press {
  readonly pointer: number;
  readonly x: number;
  readonly y: number;
  readonly drag: Drag | undefined;
  readonly moved: boolean;
  /** What was drawn when it began: a drag is measured against that. */
  readonly began: ChartReadout;
  readonly span: Span;
}

type Gesture =
  | { readonly kind: 'None' }
  | { readonly kind: 'Pressed'; readonly press: Press }
  /** A finger down, which may yet scroll the page, tap or be held. */
  | { readonly kind: 'Touching'; readonly press: Press; readonly timer: number }
  | {
      readonly kind: 'Pinching';
      readonly span: Span;
      readonly about: number;
      readonly distance: number;
    };

const NO_GESTURE: Gesture = { kind: 'None' };

/** A drag shorter than this, in CSS pixels, is a click. */
const DRAG_THRESHOLD = 4.0;
const HOLD_MS = 400;
/** How long after the last wheel step or key the window is written. */
const SETTLE_MS = 200;
const NAVIGATOR_HEIGHT = 40.0;
/** The most points a navigator's line is drawn through. */
const NAVIGATOR_POINTS = 400;
/** The most values at one stop each marked with a dot. */
const DOTTED_ENTRIES = 64;

const clamp = (lo: number, hi: number, v: number): number => Math.max(lo, Math.min(hi, v));
const same = (a: Span, b: Span): boolean => a[0] === b[0] && a[1] === b[1];

// ─── What every explored chart has ───────────────────────────────────────────

type Host = RefObject<HTMLDivElement | null>;

/** Where the picture stands in the component, in CSS pixels. */
type Frame = readonly [left: number, top: number, width: number, height: number];

/** {@link Frame}, measured after every render, and whenever the component's own size
 * changes. */
const useFrame = (hostRef: Host): Frame | undefined => {
  const [frame, setFrame] = useState<Frame>();
  const measure = (): void => {
    const host = hostRef.current;
    const picture = host?.querySelector('.fuaran-drawing');
    if (!host || !picture) return;
    const outer = host.getBoundingClientRect();
    const inner = picture.getBoundingClientRect();
    const next = [
      inner.left - outer.left,
      inner.top - outer.top,
      inner.width,
      inner.height,
    ] as const;
    if (inner.width > 0 && !next.every((v, k) => v === frame?.[k])) setFrame(next);
  };
  // The observer is attached once; what it does is this render's.
  const latest = useRef(measure);
  useLayoutEffect(() => {
    latest.current = measure;
    measure();
  });
  useEffect(() => {
    if (hostRef.current === null || typeof ResizeObserver === 'undefined') return undefined;
    const sizes = new ResizeObserver(() => latest.current());
    sizes.observe(hostRef.current);
    return () => sizes.disconnect();
  }, [hostRef]);
  return frame;
};

/** The style of a layer that stands exactly on the picture. */
const overPicture = (frame: Frame | undefined): CSSProperties =>
  frame === undefined
    ? { display: 'none' }
    : { left: frame[0], top: frame[1], width: frame[2], height: frame[3] };

/** A box of the drawing's, as shares of its size. */
const boxWithin = (
  [width, height]: Span,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): { left: string; top: string; width: string; height: string } => ({
  left: percent((100.0 * x0) / width),
  top: percent((100.0 * y0) / height),
  width: percent((100.0 * (x1 - x0)) / width),
  height: percent((100.0 * (y1 - y0)) / height),
});

/** A point of the page in the drawing's units. */
const pointWithin = (
  layer: HTMLElement | null,
  [width, height]: Span,
  x: number,
  y: number,
): Span => {
  const box = layer?.getBoundingClientRect();
  return box === undefined
    ? [0.0, 0.0]
    : [
        ((x - box.left) / Math.max(1.0, box.width)) * width,
        ((y - box.top) / Math.max(1.0, box.height)) * height,
      ];
};

/** A row of the card: a name, its value, and the colour that stands for it where one does. */
const cardRow = (
  name: string,
  value: string,
  colour: string | undefined,
  released: boolean,
): HTMLElement => {
  const row = element('div', 'fuaran-chart-card-row');
  if (!released) row.setAttribute('data-fuaran-empty', '');
  if (colour !== undefined) {
    const swatch = element('span', 'fuaran-chart-card-swatch');
    swatch.style.background = colour;
    row.append(swatch);
  }
  row.append(
    element('span', 'fuaran-chart-card-name', name),
    element('span', 'fuaran-chart-card-value', value),
  );
  return row;
};

/** Open the card beside a place on the page, clear of a stretch of it from top to bottom. */
const openCard = (steps: Steps, card: HTMLElement, x: number, y: number, clearOf: Span): void => {
  showCard(card, true);
  const box = card.getBoundingClientRect();
  const [left, top] = steps.placeCard(
    [window.innerWidth, window.innerHeight],
    [box.width, box.height],
    x,
    y,
    clearOf,
  );
  card.style.left = `${left}px`;
  card.style.top = `${top}px`;
};

/** The card and what is said aloud, which React creates and leaves empty. */
const CardAndLive = ({ card, live }: { readonly card: Host; readonly live: Host }) => (
  <>
    <div ref={card} className="fuaran-chart-card" popover="manual" aria-hidden="true" />
    <div ref={live} className="fuaran-chart-live" aria-live="polite" />
  </>
);

/** What the plot says it is and how it is read. */
const plotNamed = (name: string, shortcuts: string) =>
  ({
    role: 'application',
    'aria-roledescription': 'chart',
    'aria-label': `${name}. Use the arrow keys to read its values.`,
    'aria-keyshortcuts': shortcuts,
    tabIndex: 0,
  }) as const;

// ─── The navigator ───────────────────────────────────────────────────────────

/** The places a navigator's lines run through, in the order they run: the rows' own, as
 * the chart's line has it, so rows out of order are joined as they are in the plot (D93).
 * A scatter's points have no line, and run along the axis. */
const joined = ({ stops, planar }: ChartReadout): readonly (readonly [number, number?])[] => {
  const places: (readonly [number, number?])[] = planar
    ? stops.map((_, k) => [k])
    : stops
        .flatMap((stop, k) => stop.rows.map((row) => [k, row] as const))
        .sort(([, a], [, b]) => a - b);
  const every = Math.max(1, Math.floor(places.length / NAVIGATOR_POINTS));
  return places.filter((_, n) => n % every === 0);
};

/** Each shown series as one path over the whole axis, broken where it has no value. */
export const navigatorPaths = (
  whole: ChartReadout,
  muted: readonly number[],
): (string | undefined)[] => {
  const { stops, series, y0, y1 } = whole;
  const written = series.map(() => '');
  const broken = series.map(() => true);
  const tall = Math.max(1.0, y1 - y0);
  for (const [k, row] of joined(whole)) {
    const entries = whole.entries(k);
    // A stop of a scatter may hold several rows; the first stands for them.
    const here =
      row === undefined
        ? entries.slice(0, series.length)
        : entries.filter((entry) => entry.row === row);
    for (const { series: j, y } of here) {
      if (y !== undefined) {
        const at = Math.floor(((y - y0) / tall) * NAVIGATOR_HEIGHT * 10.0 + 0.5) / 10.0;
        written[j] += `${broken[j] ? 'M' : 'L'}${stops[k]!.at} ${at}`;
      }
      broken[j] = y === undefined;
    }
  }
  return written.map((path, j) => (muted.includes(j) || path === '' ? undefined : path));
};

interface NavigatorProps {
  readonly steps: Steps;
  readonly whole: ChartReadout;
  readonly muted: readonly number[];
  readonly span: Span;
  readonly width: number;
  readonly moveTo: (span: Span, now: boolean) => void;
}

/** The whole axis, small, with the window on it. */
const Navigator = ({ steps, whole, muted, span, width, moveTo }: NavigatorProps): ReactElement => {
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointer: number; from: number; span: Span } | undefined>(undefined);
  const total = whole.stops.length;
  const wide = Math.max(1.0, whole.x1 - whole.x0);
  const paths = useMemo(() => navigatorPaths(whole, muted), [whole, muted]);

  const stopAt = (ev: PointerEvent): number | undefined => {
    const box = track.current?.getBoundingClientRect();
    return box === undefined
      ? undefined
      : steps.nearestStop(
          whole,
          whole.x0 + ((ev.clientX - box.left) / Math.max(1.0, box.width)) * wide,
        );
  };
  const along = (x: number): number => (100.0 * (x - whole.x0)) / wide;
  const move = (from: Span, part: ChartNavigatorPart, by: number): void => {
    const next = steps.navigated(total, from, part, by);
    if (!same(next, span)) moveTo(next, false);
  };
  const [first, last] = span;
  const left = along(whole.stops[first]!.at - whole.band / 2.0);
  const right = along(whole.stops[last]!.at + whole.band / 2.0);

  const slider = (
    part: ChartNavigatorPart,
    label: string,
    className: string,
    now: number,
    words: string,
    style: CSSProperties,
  ): ReactElement => {
    const done = (ev: PointerEvent): void => {
      releaseCapture(ev.currentTarget, ev.pointerId);
      drag.current = undefined;
    };
    return (
      <div
        className={className}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={total - 1}
        aria-valuenow={now}
        aria-valuetext={words}
        style={style}
        onKeyDown={(ev) => {
          const by = steps.navigatorKey(total, ev.key);
          if (by === undefined || ev.altKey || ev.ctrlKey || ev.metaKey) return;
          ev.preventDefault();
          move(span, part, by);
        }}
        onPointerDown={(ev) => {
          ev.stopPropagation();
          ev.preventDefault();
          focusNoScroll(ev.currentTarget);
          setCapture(ev.currentTarget, ev.pointerId);
          const from = stopAt(ev);
          drag.current = from === undefined ? undefined : { pointer: ev.pointerId, from, span };
        }}
        onPointerMove={(ev) => {
          const at = stopAt(ev);
          const held = drag.current;
          if (held?.pointer === ev.pointerId && at !== undefined)
            move(held.span, part, at - held.from);
        }}
        onPointerUp={done}
        onPointerCancel={done}
      />
    );
  };

  return (
    <div className="fuaran-chart-navigator" role="group" aria-label="Zoomed range">
      <div
        ref={track}
        className="fuaran-chart-navigator-track"
        style={{
          marginLeft: percent((100.0 * whole.x0) / width),
          marginRight: percent((100.0 * (width - whole.x1)) / width),
        }}
      >
        <svg
          className="fuaran-chart-navigator-lines"
          viewBox={`${whole.x0} 0 ${whole.x1 - whole.x0} ${NAVIGATOR_HEIGHT}`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {paths.map((path, j) =>
            path === undefined ? null : (
              <path
                key={j}
                d={path}
                fill="none"
                stroke={whole.series[j]!.colour}
                vectorEffect="non-scaling-stroke"
              />
            ),
          )}
        </svg>
        {slider(
          'Window',
          'Zoomed range',
          'fuaran-chart-navigator-window',
          first,
          steps.spanWords(whole, span),
          { left: percent(left), width: percent(right - left) },
        )}
        {slider(
          'Start',
          'Start of the zoomed range',
          'fuaran-chart-navigator-end',
          first,
          whole.stops[first]!.words,
          { left: percent(left) },
        )}
        {slider(
          'End',
          'End of the zoomed range',
          'fuaran-chart-navigator-end',
          last,
          whole.stops[last]!.words,
          { left: percent(right) },
        )}
      </div>
    </div>
  );
};

// ─── The chart ───────────────────────────────────────────────────────────────

/** The chart's picture with everything a reader explores it by over it. */
export const ChartExploration = (props: ChartExplorationProps): ReactElement => {
  const { steps, whole, width, height, viewportKey, brushKey, scope } = props;
  const total = whole.stops.length;
  const zooms = viewportKey !== undefined && total > 1;
  const selects = brushKey !== undefined && total > 0;

  const [mutedFields, setMutedFields] = useState<readonly string[]>([]);
  const [windowDraft, setWindowDraft] = useState<Draft<ChartWindow>>();
  const [selectionDraft, setSelectionDraft] = useState<Draft<Selected>>();

  const hostRef = useRef<HTMLDivElement>(null);
  const frame = useFrame(hostRef);
  const layerRef = useRef<HTMLDivElement>(null);
  const plotRef = useRef<HTMLDivElement>(null);
  const ruleRef = useRef<HTMLDivElement>(null);
  const dotsRef = useRef<HTMLDivElement>(null);
  const spanRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const liveRef = useRef<HTMLDivElement>(null);

  const mutedKey = JSON.stringify(mutedFields);
  const muted = useMemo(() => {
    const held = whole.series.flatMap(({ field }, j) => (mutedFields.includes(field) ? [j] : []));
    // The rows may have changed under a mute: a chart always shows something.
    return held.length >= whole.series.length ? [] : held;
  }, [whole, mutedKey]);

  // Once state moves, whatever was drafted over the old one is spent.
  const heldWindow = JSON.stringify([props.window]);
  const heldSelection = JSON.stringify([props.selection, props.selectedValues]);
  useEffect(() => setWindowDraft(undefined), [heldWindow]);
  useEffect(() => setSelectionDraft(undefined), [heldSelection]);

  const windowDrawn = windowDraft?.over === heldWindow ? windowDraft.is : props.window;
  const from = zooms ? windowDrawn?.from : undefined;
  const to = zooms ? windowDrawn?.to : undefined;
  const heldValues = JSON.stringify(props.held);
  const view: ChartView = useMemo(
    () => ({
      muted,
      ...(from === undefined || to === undefined ? {} : { window: { from, to } }),
      held: props.held,
    }),
    [muted, from, to, heldValues],
  );

  const readout = props.readout(view) ?? whole;
  const zoomed = readout.window !== undefined;

  /** The stops drawn, among the whole chart's. */
  const first = useMemo(() => {
    const place = zoomed ? readout.stops[0]?.place : undefined;
    return place === undefined
      ? 0
      : Math.max(
          0,
          whole.stops.findIndex((stop) => stop.place === place),
        );
  }, [zoomed, readout, whole]);
  const span: Span = [first, first + Math.max(0, readout.stops.length - 1)];

  const selection: Selected | undefined = useMemo(() => {
    if (selectionDraft?.over === heldSelection) return selectionDraft.is;
    const held = props.selection && steps.stopsOf(whole, props.selection);
    return held && { span: held, values: whole.planar ? props.selectedValues : undefined };
  }, [selectionDraft, heldSelection, whole, steps]);

  const reading = useRef<Reading>(undefined);
  const gesture = useRef<Gesture>(NO_GESTURE);
  const fingers = useRef(new Map<number, readonly [number, number]>());
  const anchor = useRef(0);
  const wheeled = useRef(0.0);
  const settling = useRef<{ timer: number; write: () => void }>(undefined);

  // ── Writing the rule, its dots and its card ───────────────────────────────

  const say = (words: string): void => {
    if (liveRef.current !== null) liveRef.current.textContent = words;
  };

  const paintCard = (
    el: HTMLElement,
    stop: number,
    active: number,
    entries: readonly ChartReadoutEntry[],
  ): void => {
    el.replaceChildren(element('div', 'fuaran-chart-card-title', readout.stops[stop]!.words));
    const [begin, end] = steps.cardEntries(entries.length, active);
    for (let k = begin; k <= end; k++) {
      const entry = entries[k]!;
      const { colour, name } = readout.series[entry.series]!;
      const row = cardRow(name, entry.words, colour, entry.state === 'released');
      if (k === active) row.setAttribute('data-fuaran-active', '');
      el.append(row);
    }
    const left = entries.length - (end - begin + 1);
    if (left > 0) el.append(element('div', 'fuaran-chart-card-more', `and ${left} more`));
  };

  /** Draw what is being read, or put it away. */
  const paint = (): void => {
    const [rule, dots, card, layer] = [
      ruleRef.current,
      dotsRef.current,
      cardRef.current,
      layerRef.current,
    ];
    if (rule === null || dots === null || card === null || layer === null) return;
    const held = reading.current;
    const at =
      held !== undefined && held.stop >= first && held.stop - first < readout.stops.length
        ? held
        : undefined;
    rule.style.display = at === undefined ? 'none' : '';
    dots.textContent = '';
    if (at === undefined) return showCard(card, false);
    const stop = at.stop - first;
    const entries = readout.entries(stop);
    const x = readout.stops[stop]!.at;
    rule.style.left = percent((100.0 * x) / width);
    entries.forEach(({ y, series }, k) => {
      if (y === undefined || (k !== at.entry && entries.length > DOTTED_ENTRIES)) return;
      const dot = element('span', 'fuaran-chart-dot');
      if (k === at.entry && !at.linked) dot.setAttribute('data-fuaran-active', '');
      dot.style.left = percent((100.0 * x) / width);
      dot.style.top = percent((100.0 * y) / height);
      dot.style.background = readout.series[series]!.colour;
      dots.append(dot);
    });
    if (at.linked || entries.length === 0) return showCard(card, false);
    paintCard(card, stop, at.entry, entries);
    const page = layer.getBoundingClientRect();
    const down = (y: number): number => page.top + (page.height * y) / height;
    openCard(
      steps,
      card,
      page.left + (page.width * x) / width,
      at.near ?? down(entries[at.entry]?.y ?? (readout.y0 + readout.y1) / 2.0),
      [down(readout.y0), down(readout.y1)],
    );
  };

  // The one listener this chart joins its group with, and is not told of its own by.
  const [listener] = useState<{ current: Listener }>(() => ({ current: () => undefined }));
  const hear = useCallback<Listener>((stop) => listener.current(stop), [listener]);

  /** Read an entry, or nothing, and tell the charts that share the window. */
  const read = (next: Reading | undefined): void => {
    const moved = next?.stop !== reading.current?.stop;
    reading.current = next;
    paint();
    if (!moved || viewportKey === undefined) return;
    const stop = next && whole.stops[next.stop]!.from;
    for (const show of linked.get(scope)?.get(viewportKey) ?? []) if (show !== hear) show(stop);
  };

  // ── Windows and selections ────────────────────────────────────────────────

  const settle = (write: () => void): void => {
    window.clearTimeout(settling.current?.timer);
    settling.current = {
      timer: window.setTimeout(() => {
        settling.current = undefined;
        write();
      }, SETTLE_MS),
      write,
    };
  };
  /** Write what is waiting to be, now. */
  const settled = (): void => {
    const waiting = settling.current;
    if (waiting === undefined) return;
    window.clearTimeout(waiting.timer);
    settling.current = undefined;
    waiting.write();
  };

  /** Draw the axis over a span of the whole chart's stops, the whole of it being no
   * window; write it now, or once the reader pauses. */
  const zoomTo = (asked: Span, now: boolean): void => {
    const wide = steps.widened(total, asked);
    const next = same(wide, [0, total - 1]) ? undefined : wide;
    setWindowDraft({ over: heldWindow, is: next && steps.windowOf(whole, next) });
    const write = (): void => {
      if (viewportKey !== undefined)
        props.write(viewportKey, steps.windowHeld(whole, next, undefined));
      say(
        next === undefined ? 'Showing the whole axis' : `Showing ${steps.spanWords(whole, next)}`,
      );
    };
    if (now) write();
    else settle(write);
  };

  const select = (next: Selected | undefined, now: boolean): void => {
    setSelectionDraft({ over: heldSelection, is: next });
    const write = (): void => {
      if (brushKey !== undefined)
        props.write(brushKey, steps.windowHeld(whole, next?.span, next?.values));
      say(
        next === undefined
          ? 'Selection cleared'
          : `Selected ${steps.selectionWords(whole, next.span, next.values)}`,
      );
    };
    if (now) write();
    else settle(write);
  };

  const mute = (next: readonly number[]): void => {
    setMutedFields(next.map((j) => whole.series[j]!.field));
    const shown = props.readout({ ...view, muted: next });
    say((shown && steps.shownWords(shown)) || 'All series shown');
  };

  // ── Pointers ──────────────────────────────────────────────────────────────

  /** A point of the page in the drawing's units. */
  const drawingPoint = (x: number, y: number): Span =>
    pointWithin(layerRef.current, [width, height], x, y);
  const stopAt = (x: number, among = readout): number | undefined =>
    steps.nearestStop(among, drawingPoint(x, 0)[0]);

  const readAt = (x: number, y: number): void => {
    const stop = stopAt(x);
    if (stop === undefined) return;
    const entry = steps.nearestEntry(readout.entries(stop), drawingPoint(x, y)[1]);
    read({ stop: first + stop, entry, near: y });
  };

  /** The stretch being drawn, before it is anything. */
  const showSpan = (press: Press, x: number, y: number): void => {
    const el = spanRef.current;
    if (el === null) return;
    const [ax, ay] = drawingPoint(press.x, press.y);
    const [bx, by] = drawingPoint(x, y);
    const { x0, x1, y0, y1 } = readout;
    const planar = press.drag === 'Select' && readout.planar;
    const left = clamp(x0, x1, Math.min(ax, bx));
    const right = clamp(x0, x1, Math.max(ax, bx));
    const top = planar ? clamp(y0, y1, Math.min(ay, by)) : y0;
    const bottom = planar ? clamp(y0, y1, Math.max(ay, by)) : y1;
    Object.assign(el.style, { display: '' }, boxStyle(left, top, right, bottom));
  };

  const endGesture = (): void => {
    if (gesture.current.kind === 'Touching') window.clearTimeout(gesture.current.timer);
    gesture.current = NO_GESTURE;
    if (spanRef.current !== null) spanRef.current.style.display = 'none';
  };

  const finish = (press: Press, x: number, y: number): void => {
    if (press.drag === undefined) return;
    if (press.drag === 'Pan') return settled();
    const drawn = steps.stopsBetween(
      readout,
      drawingPoint(press.x, press.y)[0],
      drawingPoint(x, y)[0],
    );
    if (press.drag === 'Zoom') {
      if (drawn !== undefined) zoomTo([first + drawn[0], first + drawn[1]], true);
      return;
    }
    const held =
      drawn === undefined
        ? undefined
        : readout.planar
          ? steps.valuesBetween(readout, drawn, [
              drawingPoint(press.x, press.y)[1],
              drawingPoint(x, y)[1],
            ])
          : { span: drawn, values: undefined };
    const next = held && {
      span: [first + held.span[0], first + held.span[1]] as const,
      values: held.values,
    };
    if (next !== undefined) anchor.current = next.span[0];
    select(next, true);
  };

  const dragOf = (shift: boolean, alt: boolean): Drag | undefined =>
    shift && zooms
      ? 'Pan'
      : alt && zooms
        ? 'Zoom'
        : selects
          ? 'Select'
          : zooms
            ? 'Zoom'
            : undefined;

  const pressAt = (ev: PointerEvent, drag: Drag | undefined): Press => ({
    pointer: ev.pointerId,
    x: ev.clientX,
    y: ev.clientY,
    drag,
    moved: false,
    began: readout,
    span,
  });

  /** The two fingers' distance apart along the axis, and the point between them. */
  const pinch = (): Span | undefined => {
    const [a, b, more] = [...fingers.current.values()];
    return a === undefined || b === undefined || more !== undefined
      ? undefined
      : [Math.max(1.0, Math.abs(a[0] - b[0])), (a[0] + b[0]) / 2.0];
  };

  const onDown = (ev: PointerEvent<HTMLDivElement>): void => {
    const { clientX: x, clientY: y, pointerId } = ev;
    if (ev.pointerType === 'touch') {
      endGesture();
      fingers.current.set(pointerId, [x, y]);
      const two = pinch();
      if (two !== undefined && zooms) {
        const about = first + (stopAt(two[1]) ?? 0);
        gesture.current = { kind: 'Pinching', span, about, distance: two[0] };
        return;
      }
      const press = pressAt(ev, dragOf(false, false));
      const timer = window.setTimeout(() => {
        if (press.drag === undefined) return;
        gesture.current = { kind: 'Pressed', press };
        showSpan(press, x, y);
      }, HOLD_MS);
      gesture.current = { kind: 'Touching', press, timer };
    } else if (ev.button === 0) {
      focusNoScroll(ev.currentTarget);
      setCapture(ev.currentTarget, pointerId);
      // Otherwise the drag selects the page's text.
      ev.preventDefault();
      gesture.current = { kind: 'Pressed', press: pressAt(ev, dragOf(ev.shiftKey, ev.altKey)) };
    }
  };

  const onMove = (ev: PointerEvent): void => {
    const { clientX: x, clientY: y, pointerId } = ev;
    if (fingers.current.has(pointerId)) fingers.current.set(pointerId, [x, y]);
    const now = gesture.current;
    if (now.kind === 'None') return readAt(x, y);
    if (now.kind === 'Pinching') {
      const factor = now.distance / (pinch()?.[0] ?? now.distance);
      if (Math.abs(factor - 1.0) > 0.05)
        zoomTo(steps.zoomSpan(total, now.span, now.about, factor), false);
      return;
    }
    const { press } = now;
    if (press.pointer !== pointerId) return;
    if (!press.moved && Math.abs(x - press.x) + Math.abs(y - press.y) <= DRAG_THRESHOLD) return;
    if (now.kind === 'Touching') {
      // It moved before it was held, and the page did not take it: the rule follows.
      window.clearTimeout(now.timer);
      gesture.current = { kind: 'Pressed', press: { ...press, drag: undefined, moved: true } };
      return readAt(x, y);
    }
    gesture.current = { kind: 'Pressed', press: { ...press, moved: true } };
    if (press.drag !== 'Pan') {
      readAt(x, y);
      if (press.drag !== undefined) showSpan(press, x, y);
      return;
    }
    read(undefined);
    const a = stopAt(press.x, press.began);
    const b = stopAt(x, press.began);
    if (a === undefined || b === undefined) return;
    const next = steps.shiftSpan(total, press.span, a - b);
    if (!same(next, span)) zoomTo(next, false);
  };

  const onUp = (ev: PointerEvent<HTMLDivElement>): void => {
    const { clientX: x, clientY: y, pointerId } = ev;
    const now = gesture.current;
    fingers.current.delete(pointerId);
    endGesture();
    releaseCapture(ev.currentTarget, pointerId);
    if (now.kind === 'Pressed' && now.press.moved) return finish(now.press, x, y);
    // A finger held and let go again drew nothing.
    if (now.kind === 'Touching' || (now.kind === 'Pressed' && ev.pointerType !== 'touch')) {
      readAt(x, y);
      if (hostRef.current !== null) clickThrough(hostRef.current, x, y);
    }
  };

  const onCancel = (ev: PointerEvent): void => {
    fingers.current.delete(ev.pointerId);
    endGesture();
    read(undefined);
  };

  // ── Keys ──────────────────────────────────────────────────────────────────

  /** Grow the selection from its anchor, or move the whole of it. */
  const grow = (stops: number, values: number, all: boolean): void => {
    let start = selection;
    if (start === undefined) {
      const at = reading.current?.stop ?? first;
      anchor.current = at;
      start = { span: [at, at], values: undefined };
    }
    const next = all
      ? steps.shiftSpan(total, start.span, stops)
      : steps.growSpan(total, anchor.current, start.span, stops);
    if (all) anchor.current = next[0];

    let held: Span | undefined;
    const ladder = whole.planar ? steps.valueLadder(whole) : [];
    if (ladder.length > 0) {
      const top = ladder.length - 1;
      const place = (v: number): number => {
        const k = ladder.findIndex((rung) => rung >= v);
        return k < 0 ? top : k;
      };
      const [lo, hi] =
        start.values === undefined ? [0, top] : [place(start.values[0]), place(start.values[1])];
      const [a, b] = all
        ? steps.shiftSpan(top + 1, [lo, hi], values)
        : [lo, Math.max(lo, Math.min(top, hi + values))];
      held = [ladder[a]!, ladder[b]!];
    }
    select({ span: next, values: held }, false);
    if (stops !== 0)
      read({ stop: anchor.current === next[1] && !all ? next[0] : next[1], entry: 0 });
  };

  const onKey = (ev: KeyboardEvent): void => {
    const held = reading.current;
    const at =
      held !== undefined && !held.linked && held.stop >= span[0] && held.stop <= span[1]
        ? held
        : undefined;
    const step = steps.keyStep(readout, zooms, selects, at && [at.stop - first, at.entry], ev.key, {
      shift: ev.shiftKey,
      control: ev.ctrlKey || ev.metaKey,
      alt: ev.altKey,
    });
    if (step === undefined) return;
    switch (step.kind) {
      case 'Read':
        read({ stop: first + step.stop, entry: step.entry });
        say(steps.entryWords(readout, step.stop, readout.entries(step.stop)[step.entry]!));
        break;
      case 'Pan': {
        const next = steps.shiftSpan(total, span, step.by);
        if (same(next, span)) break;
        const stop = step.by > 0 ? next[1] : next[0];
        const entry = at?.entry ?? 0;
        zoomTo(next, false);
        read({ stop, entry });
        const landed = whole.entries(stop)[entry];
        if (landed !== undefined) say(steps.entryWords(whole, stop, landed));
        break;
      }
      case 'Click': {
        const entry = at && readout.entries(at.stop - first)[at.entry];
        if (entry?.state === 'released') props.pick(entry.markId);
        break;
      }
      case 'Dismiss':
        if (gesture.current.kind === 'Pressed' || gesture.current.kind === 'Pinching') {
          endGesture();
          read(undefined);
        } else if (at !== undefined) read(undefined);
        else if (selects && selection !== undefined) select(undefined, true);
        // Escape with nothing to put away is the page's.
        else return;
        break;
      case 'Zoom': {
        const about = at?.stop ?? Math.floor((span[0] + span[1]) / 2);
        zoomTo(steps.zoomSpan(total, span, about, step.factor), false);
        break;
      }
      case 'WholeAxis':
        zoomTo([0, total - 1], true);
        break;
      case 'Grow':
      case 'Shift':
        grow(step.stops, step.values, step.kind === 'Shift');
        break;
      case 'ClearSelection':
        select(undefined, true);
    }
    ev.preventDefault();
    ev.stopPropagation();
  };

  // ── Effects ───────────────────────────────────────────────────────────────

  const onWheel = (ev: WheelEvent): void => {
    const host = hostRef.current;
    const armed = isWheelArmed(
      host !== null && containsActiveElement(host),
      ev.ctrlKey,
      ev.metaKey,
      ev.altKey,
    );
    // Anything else is the page's to scroll, and is left uncancelled.
    if (!armed) return;
    ev.preventDefault();
    const [by, left] = steps.wheelSteps(wheeled.current, ev.deltaY, ev.deltaMode);
    wheeled.current = left;
    if (by === 0) return;
    const about = first + (stopAt(ev.clientX) ?? 0);
    const factor = by < 0 ? steps.CHART_ZOOM_STEP : 1.0 / steps.CHART_ZOOM_STEP;
    const next = steps.zoomSpan(total, span, about, factor);
    if (!same(next, span)) zoomTo(next, false);
  };

  // The listeners below are attached once; what they do is this render's.
  const latest = useRef(onWheel);
  useLayoutEffect(() => {
    latest.current = onWheel;
    listener.current = (stop) => {
      const place = stop === undefined ? undefined : whole.placeOf(stop);
      // On a continuous axis the nearest place; on categories the same one.
      const near =
        place === undefined
          ? undefined
          : readout.axis === 'category'
            ? Math.trunc(place) - first
            : steps.nearestStop(readout, readout.xAt(place));
      reading.current =
        near !== undefined && near >= 0 && near < readout.stops.length
          ? { stop: first + near, entry: 0, linked: true }
          : undefined;
      paint();
    };
    paint();
  });

  useEffect(() => {
    const host = hostRef.current;
    if (host === null || !zooms) return undefined;
    // React listens for a wheel passively, and an armed one has to be cancelled.
    const turned = (ev: WheelEvent): void => latest.current(ev);
    host.addEventListener('wheel', turned, { passive: false });
    return () => host.removeEventListener('wheel', turned);
  }, [zooms]);

  useEffect(
    () => (viewportKey === undefined ? undefined : join(scope, viewportKey, hear)),
    [scope, viewportKey, hear],
  );

  // What a reader did last is written even if the chart leaves the page first.
  const flush = useRef(settled);
  useEffect(() => {
    flush.current = settled;
  });
  useEffect(() => () => flush.current(), []);

  // ── Markup ────────────────────────────────────────────────────────────────

  const boxStyle = (x0: number, y0: number, x1: number, y1: number) =>
    boxWithin([width, height], x0, y0, x1, y1);

  const selectionBox = (): ReactNode => {
    if (selection === undefined || !selects) return null;
    const a = Math.max(span[0], selection.span[0]) - first;
    const b = Math.min(span[1], selection.span[1]) - first;
    if (a > b) return null;
    const pad = readout.band > 0.0 ? readout.band / 2.0 : 5.0;
    const { values } = selection;
    return (
      <div
        className="fuaran-chart-selection"
        style={boxStyle(
          Math.max(readout.x0, readout.stops[a]!.at - pad),
          values === undefined ? readout.y0 : Math.max(readout.y0, readout.yAt(values[1]) - pad),
          Math.min(readout.x1, readout.stops[b]!.at + pad),
          values === undefined ? readout.y1 : Math.min(readout.y1, readout.yAt(values[0]) + pad),
        )}
      />
    );
  };

  const shortcuts = [
    'ArrowLeft ArrowRight ArrowUp ArrowDown Home End Escape',
    ...(selects
      ? ['Shift+ArrowLeft Shift+ArrowRight Control+ArrowLeft Control+ArrowRight Delete']
      : []),
    ...(zooms ? ['+ - 0'] : []),
  ].join(' ');

  const status = [
    steps.shownWords(readout),
    zoomed ? `Showing ${steps.spanWords(whole, span)}` : '',
    selection !== undefined && selects
      ? `Selected ${steps.selectionWords(whole, selection.span, selection.values)}`
      : '',
  ].filter((words) => words !== '');

  const tool = (words: string, run: () => void): ReactElement => (
    <button
      type="button"
      className="fuaran-chart-tool"
      onClick={() => {
        run();
        // The button goes with what it undid; the plot takes its focus.
        if (plotRef.current !== null) focusNoScroll(plotRef.current);
      }}
    >
      {words}
    </button>
  );

  const grips = props.handles(view);

  return (
    <div ref={hostRef} className="fuaran-chart-explore">
      {props.picture(view)}
      <div ref={layerRef} className="fuaran-chart-explore-layer" style={overPicture(frame)}>
        {selectionBox()}
        <div
          ref={spanRef}
          className="fuaran-chart-selection"
          data-fuaran-drawing="true"
          style={{ display: 'none' }}
        />
        <div
          ref={ruleRef}
          className="fuaran-chart-rule"
          style={{
            top: percent((100.0 * readout.y0) / height),
            height: percent((100.0 * (readout.y1 - readout.y0)) / height),
          }}
        />
        <div ref={dotsRef} className="fuaran-chart-dots" />
        {readout.stops.length === 0 ? null : (
          <div
            ref={plotRef}
            className="fuaran-chart-plot"
            data-fuaran-drags={selects || zooms ? 'true' : 'false'}
            style={boxStyle(readout.x0, readout.y0, readout.x1, readout.y1)}
            {...plotNamed(props.name, shortcuts)}
            onKeyDown={onKey}
            onBlur={() => read(undefined)}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onCancel}
            onPointerLeave={(ev) => {
              if (gesture.current.kind === 'None' && ev.pointerType !== 'touch') read(undefined);
            }}
            // A long press on glass is a gesture here, not a menu.
            onContextMenu={(ev) => {
              if (gesture.current.kind !== 'None') ev.preventDefault();
            }}
          />
        )}
        {whole.series.length < 2
          ? null
          : readout.legend.map((box) => {
              const { name, shown } = readout.series[box.series]!;
              const last = shown && muted.length + 1 >= whole.series.length;
              return (
                <button
                  key={box.series}
                  type="button"
                  className="fuaran-chart-legend-button"
                  style={boxStyle(box.x, box.y, box.x + box.width, box.y + box.height)}
                  aria-pressed={shown}
                  aria-label={name}
                  title={
                    last
                      ? `${name}: the last series shown`
                      : `${shown ? 'Hide' : 'Show'} ${name}. With Shift, show it alone.`
                  }
                  {...(last ? { 'aria-disabled': true } : {})}
                  onClick={(ev) =>
                    mute(
                      (ev.shiftKey ? steps.soloed : steps.toggled)(
                        whole.series.length,
                        muted,
                        box.series,
                      ),
                    )
                  }
                />
              );
            })}
        {/* Over the plot, so that a handle takes the pointer before the zoom and the
            crosshair under it do. */}
        {grips.length === 0 ? null : (
          <DrawingHandles
            viewBox={{ minX: 0, minY: 0, width, height }}
            handles={grips}
            readNum={readHeldHandles(
              grips.map((g) => g.handle),
              props.state,
            )}
            held={props.state}
            write={(values) => values.forEach(([key, value]) => props.write(key, value))}
          />
        )}
      </div>
      <CardAndLive card={cardRef} live={liveRef} />
      {!zooms && !selects && status.length === 0 ? null : (
        <div className="fuaran-chart-bar">
          <span className="fuaran-chart-status">{status.join('. ')}</span>
          {zoomed ? tool('Reset zoom', () => zoomTo([0, total - 1], true)) : null}
          {selects && selection !== undefined
            ? tool('Clear selection', () => select(undefined, true))
            : null}
        </div>
      )}
      {props.navigator && zooms ? (
        <Navigator
          steps={steps}
          whole={whole}
          muted={muted}
          span={span}
          width={width}
          moveTo={zoomTo}
        />
      ) : null}
    </div>
  );
};

// ─── A chart read mark by mark ───────────────────────────────────────────────

/** The edge of a mark, as an SVG path in the drawing's units. */
export const markOutline = ({ x0, y0, x1, y1, ribbon, rings }: ChartReadoutMark): string => {
  const place = (...values: readonly number[]): string => values.map(formatNum).join(' ');
  if (rings !== undefined) return rings.map((ring) => `M${place(...ring)}Z`).join('');
  if (ribbon === undefined) return `M${place(x0, y0)}H${place(x1)}V${place(y1)}H${place(x0)}Z`;
  const { fromY, intoY, thickness } = ribbon;
  const middle = (x0 + x1) / 2.0;
  return [
    `M${place(x0, fromY)}`,
    `C${place(middle, fromY, middle, intoY, x1, intoY)}`,
    `L${place(x1, intoY + thickness)}`,
    `C${place(middle, intoY + thickness, middle, fromY + thickness, x0, fromY + thickness)}Z`,
  ].join('');
};

export interface ChartMarksProps {
  readonly steps: Steps;
  /** The chart's name, for the plot's label. */
  readonly name: string;
  /** The drawing's own size. */
  readonly width: number;
  readonly height: number;
  readonly marks: readonly ChartReadoutMark[];
  readonly picture: ReactNode;
  /** Called with the id of the mark a reader chose. */
  readonly pick: (markId: string) => void;
}

/** Boxes, spans, tiles and flows (Phase 3130, D95) have no axis a reader steps along, so
 * the picture is one tab stop and its marks are walked in the order they are read. */
export const ChartMarks = (props: ChartMarksProps): ReactElement => {
  const { steps, marks, width, height } = props;
  const hostRef = useRef<HTMLDivElement>(null);
  const frame = useFrame(hostRef);
  const layerRef = useRef<HTMLDivElement>(null);
  const edgeRef = useRef<SVGPathElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const liveRef = useRef<HTMLDivElement>(null);

  /** The mark being read, by its identity, for the rows may change under it; and where on
   * the page the pointer is, when one is reading. */
  const reading = useRef<{ readonly markId: string; readonly near: Span | undefined }>(undefined);
  const pressed = useRef<Span>(undefined);

  const at = (): number | undefined => {
    const found = marks.findIndex((mark) => mark.markId === reading.current?.markId);
    return found < 0 ? undefined : found;
  };

  const paint = (): void => {
    const [edge, card, layer] = [edgeRef.current, cardRef.current, layerRef.current];
    if (edge === null || card === null || layer === null) return;
    const mark = marks[at() ?? -1];
    edge.setAttribute('d', mark === undefined ? '' : markOutline(mark));
    if (mark === undefined) return showCard(card, false);
    card.replaceChildren(
      element('div', 'fuaran-chart-card-title', mark.title),
      ...mark.lines.map(([name, words]) =>
        cardRow(name, words, undefined, mark.state === 'released'),
      ),
    );
    const page = layer.getBoundingClientRect();
    const across = (x: number): number => page.left + (page.width * x) / width;
    const down = (y: number): number => page.top + (page.height * y) / height;
    const [x, y] = reading.current?.near ?? [
      across((mark.x0 + mark.x1) / 2.0),
      down((mark.y0 + mark.y1) / 2.0),
    ];
    openCard(steps, card, x, y, [down(mark.y0), down(mark.y1)]);
  };

  const read = (next: number | undefined, near?: Span): void => {
    reading.current = next === undefined ? undefined : { markId: marks[next]!.markId, near };
    paint();
  };
  const readAt = ({ clientX: x, clientY: y }: PointerEvent): void =>
    read(steps.markAt(marks, ...pointWithin(layerRef.current, [width, height], x, y)), [x, y]);
  const pick = (): void => {
    const mark = marks[at() ?? -1];
    if (mark?.state === 'released') props.pick(mark.markId);
  };

  useLayoutEffect(paint);

  const onKey = (ev: KeyboardEvent): void => {
    if (ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
    const step = steps.markStep(marks.length, at(), ev.key);
    if (step === undefined) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (step.kind === 'Click') return pick();
    if (step.kind === 'Dismiss') return read(undefined);
    read(step.mark);
    if (liveRef.current !== null) liveRef.current.textContent = steps.markWords(marks, step.mark);
  };

  const onUp = (ev: PointerEvent): void => {
    const from = pressed.current;
    pressed.current = undefined;
    if (from === undefined) return;
    if (Math.abs(ev.clientX - from[0]) + Math.abs(ev.clientY - from[1]) > DRAG_THRESHOLD) return;
    readAt(ev);
    pick();
  };

  return (
    <div ref={hostRef} className="fuaran-chart-explore">
      {props.picture}
      <div ref={layerRef} className="fuaran-chart-explore-layer" style={overPicture(frame)}>
        <svg
          className="fuaran-chart-mark"
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path ref={edgeRef} fill="none" vectorEffect="non-scaling-stroke" />
        </svg>
        <div
          className="fuaran-chart-plot"
          style={boxWithin([width, height], 0.0, 0.0, width, height)}
          {...plotNamed(props.name, 'ArrowLeft ArrowRight ArrowUp ArrowDown Home End Enter Escape')}
          onKeyDown={onKey}
          onBlur={() => read(undefined)}
          onPointerDown={(ev) => {
            pressed.current = [ev.clientX, ev.clientY];
          }}
          onPointerMove={readAt}
          onPointerUp={onUp}
          onPointerCancel={() => {
            pressed.current = undefined;
            read(undefined);
          }}
          onPointerLeave={(ev) => {
            if (ev.pointerType !== 'touch') read(undefined);
          }}
        />
      </div>
      <CardAndLive card={cardRef} live={liveRef} />
    </div>
  );
};
