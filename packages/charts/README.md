# @fuaran-ui/charts

Render-time **lowering to `Drawing`** for the Fuaran UI wire format — the bounded,
deterministic layout engine that turns a semantic chart spec + data rows into a
canonical themed `Drawing` subtree (scales, ticks, axes, gridlines, legend, series
geometry), and the `Sparkline` lowering beside it. The TypeScript twin of the F#
reference lowerings.

A `Chart` stays a **semantic** wire kind; this module lowers it at render time to
the closed, typed `Shape` vocabulary of `@fuaran-ui/schema`, so a chart renders as
first-party inline SVG on every conformant host — no third-party charting engine.

```ts
import { lower, lowerNode } from '@fuaran-ui/charts';
import { encodeNode } from '@fuaran-ui/ops';

const spec = {
  kind: 'Bar',
  xField: 'quarter',
  yFields: ['revenue'],
  title: 'Revenue by quarter',
} as const;
const rows = [
  { quarter: 'Q1', revenue: 120 },
  { quarter: 'Q2', revenue: 150 },
];

const drawing = lower(spec, rows); // a DrawingSpec
const wire = encodeNode(lowerNode('chart-revenue', spec, rows)); // canonical JSON
```

## Layout diagnostics

`tryLowerWithDiagnostics(spec, rows, style?)` is `lower` with an account of the layout: the same drawing, and a
`ChartLayoutDiagnostics` whose `findings` name each legibility threshold the chart breached. An author, or a
model repairing its own chart, reads them instead of looking at the picture.

```ts
import { tryLowerWithDiagnostics } from '@fuaran-ui/charts';

const result = tryLowerWithDiagnostics(spec, rows);
if ('refusal' in result) {
  result.refusal; // { code: 'too-many-facets', limit: 12, observed: 13 }
} else {
  result.diagnostics.findings; // [{ code: 'x-labels-vertical', threshold: 30, value: 90 }]
}
```

## Sparkline

A `Sparkline` carries a bare bound series and nothing else, so every host that
draws one has to turn that series into geometry — and this is the ONE place this
repository does it. Both renderers (`@fuaran-ui/renderer` and
`@fuaran-ui/renderer-server`) call it, so they cannot draw a different picture;
before it landed they each carried a hand-written copy of the same algorithm.

```ts
import { tryLowerSparkline } from '@fuaran-ui/charts';

const drawing = tryLowerSparkline([1, 2, 3, 2, 4]); // a DrawingSpec, or null
```

`null` is the **nothing-to-draw** case: an empty (or unresolved, and so
array-coerced-to-empty) series has no polyline, and the fallback a renderer emits
instead — its own hook element carrying an em-dash — is a _host_ element rather
than a `Shape`, so the lowering cannot express it and must not pretend to by
returning an empty canvas. The goldens spell the same fact as the JSON literal
`null`.

The geometry, over a series of `n` values with `min` and `max`: a
`viewBox="0 0 100 30"` canvas; `range = max - min`, or `1.0` when
`max - min < 1e-9` so a constant series sits on its own line rather than dividing
by zero; `x = i / (n - 1) * 100`, and `50` when `n = 1` so a lone point is
centred; `y = 30 - (v - min) / range * 28 - 1`, one unit of inset at each edge so
a peak is not clipped by the stroke; round-half-up to 2 dp on both coordinates;
one `Polyline`, `stroke="currentColor"`, `stroke-width="1.5"`, no fill. No title
or description — a sparkline has no spec to generate an accessible summary from,
so it carries no accessible name of its own.

**Non-finite values are not special-cased.** They propagate through that
arithmetic, reach the wire as the canonical `"NaN"` / `"Infinity"` /
`"-Infinity"` string sentinels, and render as `0` through the drawing builder's
number form. The shared `wire-format-fixtures/sparkline-lowering/*` corpus pins
every case, this one included.

## Chart-kind coverage (this host)

`isLowered(kind)` is the dispatch authority — the render branch and the arm set
can never drift apart.

| `ChartKind`  | Lowered? | Geometry                                                                                                                                                                                                                                                                      |
| ------------ | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Bar`        | ✅ yes   | grouped bars; `stacked: true` stacks segments by per-category cumulative sum                                                                                                                                                                                                  |
| `Line`       | ✅ yes   | one polyline per series over band centres                                                                                                                                                                                                                                     |
| `Area`       | ✅ yes   | translucent baseline-closed bands + full-strength series edge; `stacked: true` stacks cumulative bands                                                                                                                                                                        |
| `Scatter`    | ✅ yes   | fixed-radius point marks on a linear (non-zero-anchored) numeric x-domain                                                                                                                                                                                                     |
| `Pie`        | ✅ yes   | polar single-series wedges (cubic-Bézier arcs, 12-o'clock start, clockwise); zero-value categories keep their legend row; a lone 100% category degenerates to a `Circle`. Several series, negative values, no rows and no released value above zero are each refused in words |
| `Donut`      | ✅ yes   | the pie's wedges, each closed along a hole; `innerRadius` is the hole as a share of the radius, and `centreLabel` names the total written in it                                                                                                                               |
| `Histogram`  | ✅ yes   | one bar per row over the bin `xField`–`binEndField`, on a linear axis; the rows are binned already, and bins out of order, overlapping or of unequal width are refused in words                                                                                               |
| `Heatmap`    | ✅ yes   | a cell grid under a declared colour scale                                                                                                                                                                                                                                     |
| `BoxPlot`    | ✅ yes   | one box a group in the frame of a bar, either way up; `yFields` is the minimum, the first quartile, the median, the third quartile and the maximum, and `outlierField` names the column of the points beyond them. Nothing is computed from raw observations                  |
| `RangeBar`   | ✅ yes   | a span from `yFields[0]` to `yFields[1]` in a lane named by `xField`; rows with one name share a lane, a span of no length is a diamond, and `yScale` `Temporal` or `Instant` makes the ends dates                                                                            |
| `Treemap`    | ✅ yes   | one tile a row, its area `yFields[0]`, in the groups `groupField` names; a negative value is refused in words                                                                                                                                                                 |
| `Sankey`     | ✅ yes   | a ribbon from `xField` to `yFields[0]` as thick as `yFields[1]`; rows of one pair are one ribbon, and flows in a circle are refused in words                                                                                                                                  |
| `Choropleth` | ✅ yes   | a map: each region of `regions` filled by its row's value on the heatmap's ramp, matched by key; no value, withheld and no row each have a look of their own, and rows no region matches are counted                                                                          |

`stacked: true` on a kind where stacking is meaningless (`Line`, `Scatter`,
`Pie`) is ignored — the flag only changes `Bar` / `Area` geometry.

## Analytical forms

- **Value scales.** `yScale` and `y2Scale` take `IncludeZero` (the default), `FitData`, `Log10`
  or `SymLog`. Every one but the default needs an axis whose marks are lines or points: a bar's
  or an area's length is its value, so it starts at zero. A value a logarithmic axis has no place
  for refuses the chart in words; it is never dropped or drawn at the edge. The axis's title and
  the accessible summary both name the scale.
- **Instants.** `xScale: 'Instant'` places each row at its UTC millisecond. An offset is
  converted, and a time without one is read as UTC. Below a day the ticks are clock times, with
  the day written under them where it changes.
- **Curves and markers.** `curve` runs a line or an area through its points as `linear`, `step`
  or `monotoneCubic`; the last never passes a point it joins and never crosses a gap. `markers`
  marks every point. A point with no neighbour is always marked.
- **Names beside lines.** `legendPosition: 'EndsWithSeries'` writes each name at its line's last
  point. Where they do not all fit, the legend has them and `tryLowerWithDiagnostics` says so
  (`series-labels-unplaced`).

## Data-addressed annotations

`ChartLowerSpec.annotations` carries the closed `ChartAnnotation` union — a
horizontal `ReferenceLine` at a value, a vertical `EventMarker` at an x address,
and a shaded `RangeBand` over a pair on either axis. An annotation names a place
in the **data's** coordinates and, optionally, a label; it carries no geometry and
no style at all, so it survives a data change, a theme flip, a restyle and a
resize.

Three rules the lowering applies, each pinned by the shared goldens:

- **An address participates in the domain it addresses**, before the axis is
  nice-d. A target above every bar still draws and the axis moves to say so;
  clamping it would draw a line at a value that is not the value declared.
- **Draw order is part of the lowering, not the stylesheet.** Bands sit behind
  everything (the grid included), lines and markers sit in front of the series,
  and every annotation label is painted last. In inline SVG z-order **is**
  emission order, so a host that reordered these would still emit a valid
  document showing a different picture.
- **A label is fit-gated and suppressed, never clipped** — and the gate is asked
  only of a `Literal`, because the text behind a `Bound` or `I18n` arm is not
  known at lowering time. A suppressed label never suppresses its annotation.

`Pie` is neutralised for all three members: a polar arm has neither axis for an
address to name.

## A reader's view

`stage(spec, rows)` reads a chart once. Its `lower(style, view)` draws it with some series muted, over a stretch of its x
axis, or both, by the same lowering: the axis is stepped for the stretch, marks are cut at the plot's edges, and a share
is of what is shown. Its `readout(style, view)` is what a client reads that drawing by: the plot's box, a stop for each
place that has a row, and each series' value there in the words the lowering wrote.

```ts
import { chartExploration, stage } from '@fuaran-ui/charts';

const chart = stage(spec, rows);
const view = { muted: [1], window: { from: '2026-01-05', to: '2026-02-01' } };
const drawing = chart.lower(undefined, view);
const readout = chart.readout(undefined, view);
if (readout) chartExploration.nearestStop(readout, 240); // the stop nearest x = 240 in the drawing
```

A chart with `handles` has values a reader drags. `held` in the view gives them, by place in `handles` and in the axis's
own units; the chart is drawn with them, and `Drawing.handles` says where each stands, between what ends, and on what
scale, so that a client turns a place back into a value (`scaleValueAt` in `@fuaran-ui/schema`).

`chartExploration` holds the steps a reader takes over a readout. The corpus pins both:
`wire-format-fixtures/chart-lowering/exploration/*`.

## Mark identity

Every **data-bearing** shape carries a derivation-based `markId` on its
`DrawStyle` (`series-field|category-key`, or the series field alone for
one-shape-per-series geometry such as `Line` / `Area`), stable under row
reorder and data refresh (object constancy). Renderers emit it as
`data-fuaran-mark` on the corresponding SVG element. Chrome (axes, gridlines,
labels, legend) deliberately stays unstamped — its identity is structural, not
data-borne.

## Determinism (R2)

The layout is a **byte-for-byte** port of the F# reference lowering: a fixed pixel
viewBox, a `{1,2,5}·10ⁿ` nice-tick rule, and round-half-up coordinate rounding to
2 dp, so the output depends only on the spec + data. The shared
`wire-format-fixtures/chart-lowering/*` corpus certifies parity across the F#,
TypeScript, Python and Rust hosts — every golden, the annotation family included.

## Theme

Chrome + text ink is **surface-relative** (`currentColor` at a per-role opacity),
never a spec wire field — a lowered chart inherits the surface's own text colour and
is legible on a light or dark surface with no CSS override. Series (categorical data)
colours stay hex so they read distinctly on both surfaces.

Apache-2.0.
