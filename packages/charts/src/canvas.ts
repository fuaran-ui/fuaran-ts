// @fuaran-ui/charts — the canvas a chart is laid out on: its title, and the drawing it is.

import type { DrawingHandle, DrawingSpec, Shape, TextSource } from '@fuaran-ui/schema';

import {
  H,
  LABEL_OPACITY,
  MARGIN_BOTTOM,
  MARGIN_RIGHT,
  MARGIN_TOP,
  SUBTITLE_BASELINE_Y,
  SUBTITLE_FONT_SIZE,
  TITLE_BASELINE_Y,
  TITLE_FONT_SIZE,
  W,
  r2,
} from './layout.js';
import { label, literal, textStyle } from './shapes.js';
import { textWidth, truncateToWidth } from './textMetrics.js';

/** Phase 2843 (D86) — the canvas a chart is laid out on and its title's metrics:
 * the reference host's `ChartStyle` fields a facet panel overrides. Every chart
 * but a facet panel is laid out on {@link DEFAULT_CANVAS}. */
export interface Canvas {
  readonly width: number;
  readonly height: number;
  readonly marginTop: number;
  readonly marginRight: number;
  readonly marginBottom: number;
  readonly titleBaselineY: number;
  readonly titleSize: number;
  readonly titleCentred: boolean;
}

export const DEFAULT_CANVAS: Canvas = {
  width: W,
  height: H,
  marginTop: MARGIN_TOP,
  marginRight: MARGIN_RIGHT,
  marginBottom: MARGIN_BOTTOM,
  titleBaselineY: TITLE_BASELINE_Y,
  titleSize: TITLE_FONT_SIZE,
  titleCentred: false,
};

/** `t` bounded to the extent it runs along, a `suffix` after it kept whole. Only a
 * `Literal` can be cut: the text of another arm is not known here, and it may overrun
 * (the text contract, clause 4). */
export const boundText = (
  fontSize: number,
  extent: number,
  t: TextSource,
  suffix = '',
): TextSource =>
  t.kind === 'Literal'
    ? literal(
        truncateToWidth(fontSize, Math.max(0.0, extent - textWidth(fontSize, suffix)), t.value) +
          suffix,
      )
    : t;

/**
 * The visible title and, under it, the subtitle (Phase 878), over a plot from `plotX0`
 * to `plotX1`.
 *
 * The subtitle is MUTED (label-role opacity, not the title's full strength) and SMALLER,
 * sharing the title's x and anchor so the pair reads as one block. It draws independently
 * of the title: the top margin has already reserved the line either way.
 */
export const titleBlock = (
  title: TextSource | undefined,
  subtitle: TextSource | undefined,
  plotX0: number,
  plotX1: number,
  canvas: Canvas = DEFAULT_CANVAS,
): { readonly titleShapes: readonly Shape[]; readonly subtitleShapes: readonly Shape[] } => ({
  titleShapes:
    title === undefined
      ? []
      : [
          label(
            canvas.titleCentred ? r2((plotX0 + plotX1) / 2.0) : r2(plotX0),
            canvas.titleBaselineY,
            title,
            textStyle(
              undefined,
              canvas.titleCentred ? 'Middle' : 'Start',
              canvas.titleSize,
              'Loud',
            ),
          ),
        ],
  subtitleShapes:
    subtitle === undefined
      ? []
      : [
          label(
            r2(plotX0),
            SUBTITLE_BASELINE_Y,
            boundText(SUBTITLE_FONT_SIZE, plotX1 - plotX0, subtitle),
            textStyle(LABEL_OPACITY, 'Start', SUBTITLE_FONT_SIZE, 'Normal'),
          ),
        ],
});

/** A chart's drawing: `shapes` on the canvas, in the order they are painted, under the
 * chart's title and with `summary` as its description. */
export const onCanvas = (
  title: TextSource | undefined,
  summary: string | undefined,
  shapes: readonly Shape[],
  handles: readonly DrawingHandle[] = [],
  { width, height }: Canvas = DEFAULT_CANVAS,
): DrawingSpec => ({
  viewBox: { minX: 0.0, minY: 0.0, width, height },
  shapes,
  style: {},
  handles,
  ...(title !== undefined ? { title } : {}),
  ...(summary !== undefined ? { description: literal(summary) } : {}),
});
