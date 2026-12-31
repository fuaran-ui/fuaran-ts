// ============================================================================
//  The `Chart` node → chart-lowering bridge.
//
//  ONE statement of which declared `ChartSpec` fields cross into the lowering,
//  shared by the React client renderer (`render/Visualisation.tsx`) and the
//  string server renderer's twin — the same shape `drawingSvg` takes, and for
//  the same reason: two copies of this decision is exactly how a field comes to
//  be honoured on one surface and silently dropped on the other. It was two
//  copies until now, and they had already drifted — the client threaded five
//  fields, the server six, and `ChartSpec` declares twelve that belong here.
//
//  EVERY semantic field `ChartSpec` declares crosses. The lowering owns the
//  geometry; the spec owns the meaning, and a meaning the author declared but
//  the picture does not carry is a silent misdrawing, not a missing nicety —
//  `valueFormat: Currency GBP` renders an axis with no `£`, and
//  `xScale: Temporal` renders evenly-spaced category bands where dates belong.
//  A field that is NOT here is a style knob (`ChartLowerStyle`) or a host
//  concern (`source`, `onPointClick`); the per-field bridge test enumerates
//  `keyof ChartSpec` so a newly-declared field cannot join without a verdict.
//
//  ── The `TextSource` rule (Phase 1143)
//
//  The four `TextSource`-typed fields — `title` and Phase 878's `xTitle` /
//  `yTitle` / `subtitle` — cross UNRESOLVED, whichever arm they carry. The
//  lowering reaches its labels with the `TextSource` itself, and a `Bound` or
//  `I18n` arm resolves at RENDER time, where this renderer's binding sources
//  and catalogue are.
//
//  It is deliberately not resolved HERE, even though this renderer holds the
//  sources: whatever the bridge resolved would be BAKED INTO the lowered
//  geometry — measured for the axis margins, for truncation, and for the
//  legend-band overflow predicate — which would make a drawing's LAYOUT a
//  function of live binding state, and `I18n` could not be honest at all
//  because the lowering carries no catalogue. The lowering's own rules are
//  arranged so it never needs to be: space is reserved by the PRESENCE of these
//  fields, and truncation is confined to the `Literal` arm.
//
//  Until Phase 1143 the four fields crossed as a LITERAL ONLY and a `Bound` or
//  `I18n` arm was DROPPED here — an authored title vanishing from a localised
//  chart, an authored axis name silently replaced by a capitalised column name.
//  The Python host's bridge dropped them the same way; the F# and Rust hosts
//  already carried them. Same wire, two behaviours. The recorded contract is
//  the reference host's `docs/CHART-LOWERING-TEXT-CONTRACT.md`, and the
//  `chart-lowering/bar-bound-i18n-titles` corpus fixture pins it on every host.
// ============================================================================

import type { ChartSpec, ColumnSchema } from '@fuaran-ui/schema';
import type { ChartLowerSpec } from '@fuaran-ui/charts';

import { withAxisTitles } from './bindings.js';

/**
 * Project a tree-level `ChartSpec` onto the neutral `ChartLowerSpec` the
 * `@fuaran-ui/charts` lowering reads. Absent stays absent: an optional field is
 * omitted rather than passed as `undefined`, so the lowering's documented
 * default applies and a pre-field tree lowers byte-for-byte as before.
 */
export const chartLowerSpecOf = <TMsg>(
  declared: ChartSpec<TMsg>,
  // Phase 2209 — the schema the chart's rows were read from
  // (`resolveRowsWithFields`). An axis title the tree leaves absent is filled
  // from its bound field's column title (WIRE_FORMAT §3.6.27) and then crosses
  // as a stated `Literal`; with no fields — a source that is not a `Transform`,
  // or a caller that has none — the spec crosses exactly as before.
  fields: ColumnSchema = [],
): ChartLowerSpec => {
  const spec = withAxisTitles(fields, declared);
  return {
    kind: spec.kind,
    xField: spec.xField,
    yFields: spec.yFields,
    stacked: spec.stacked,
    // Phase 1143 — every arm crosses, unresolved (the `TextSource` rule above).
    ...(spec.title !== undefined ? { title: spec.title } : {}),
    // Phase 876 — the declared value-axis number format (the axis UNIT MODE is
    // a style selector, not a wire field, and is never read here).
    ...(spec.valueFormat !== undefined ? { valueFormat: spec.valueFormat } : {}),
    // Phase 878 — the axis names + the muted subtitle. The field-name fallback
    // is the lowering's, not the bridge's, so absent must stay absent.
    ...(spec.xTitle !== undefined ? { xTitle: spec.xTitle } : {}),
    ...(spec.yTitle !== undefined ? { yTitle: spec.yTitle } : {}),
    ...(spec.subtitle !== undefined ? { subtitle: spec.subtitle } : {}),
    // Phase 880 — the legend edge. Absent means the host default (`Right`);
    // suppression is the explicit `'None'`.
    ...(spec.legendPosition !== undefined ? { legendPosition: spec.legendPosition } : {}),
    // Phase 881 — whether the values are written onto the picture. Absent means
    // `'Off'`, which is also the default.
    ...(spec.dataLabels !== undefined ? { dataLabels: spec.dataLabels } : {}),
    // Phase 882 — what the x column MEANS. Absent means `'Category'`, which is
    // also the default, so a pre-882 chart lowers unchanged.
    ...(spec.xScale !== undefined ? { xScale: spec.xScale } : {}),
    // Phase 1490 — the data-addressed annotations (§4l). Semantic through and
    // through: WHERE in the data a threshold, an episode or a shock sits is the
    // author's meaning, and the lowering owns every pixel that draws it. Each
    // annotation's LABEL crosses UNRESOLVED, whichever arm it carries, on exactly
    // the `TextSource` rule above — the lowering's fit gate is confined to the
    // `Literal` arm precisely so it never has to measure text it cannot know.
    ...(spec.annotations !== undefined ? { annotations: spec.annotations } : {}),
    // Phase 2655 — a heatmap's declared colour scale, carried as declared: the
    // lowering resolves its bounds against the rows and picks the ramp stop.
    ...(spec.scale !== undefined ? { scale: spec.scale } : {}),
    // Phase 2809 — the withheld flag column, carried as declared: the lowering
    // reads each row's flag and never a withheld row's values.
    ...(spec.withheldField !== undefined ? { withheldField: spec.withheldField } : {}),
    // Phase 2654 — the mark channels, carried as declared: the lowering reads each
    // only on the kinds that admit it.
    ...(spec.interval !== undefined ? { interval: spec.interval } : {}),
    ...(spec.sizeField !== undefined ? { sizeField: spec.sizeField } : {}),
    ...(spec.sortBy !== undefined
      ? { sortBy: { field: spec.sortBy.field, direction: spec.sortBy.direction } }
      : {}),
    ...(spec.pathField !== undefined ? { pathField: spec.pathField } : {}),
    // Phase 2843 — the layout members, carried as declared: the lowering reads
    // each only on the kinds that admit it. The orientation crosses only off its
    // default, as the wire omits it there.
    ...(spec.orientation === 'Horizontal' ? { orientation: spec.orientation } : {}),
    ...(spec.facetField !== undefined ? { facetField: spec.facetField } : {}),
    // Phase 3126 — the series stated one by one, the right axis's title and format,
    // the shares and the fact column, carried as declared: the lowering settles
    // the list, and a label crosses unresolved as every other text does.
    ...(spec.series !== undefined ? { series: spec.series } : {}),
    ...(spec.normalized === true ? { normalized: true } : {}),
    ...(spec.y2Title !== undefined ? { y2Title: spec.y2Title } : {}),
    ...(spec.y2Format !== undefined ? { y2Format: spec.y2Format } : {}),
    ...(spec.factField !== undefined ? { factField: spec.factField } : {}),
    // Phase 3127 — the scales, the curve, the markers, a donut's hole and where a bin
    // ends, carried as declared: the lowering neutralises what the chart cannot draw.
    ...(spec.yScale !== undefined ? { yScale: spec.yScale } : {}),
    ...(spec.y2Scale !== undefined ? { y2Scale: spec.y2Scale } : {}),
    ...(spec.curve !== undefined ? { curve: spec.curve } : {}),
    ...(spec.markers === true ? { markers: true } : {}),
    ...(spec.innerRadius !== undefined ? { innerRadius: spec.innerRadius } : {}),
    ...(spec.centreLabel !== undefined ? { centreLabel: spec.centreLabel } : {}),
    ...(spec.binEndField !== undefined ? { binEndField: spec.binEndField } : {}),
    // Phase 3130 — a box plot's outliers and a treemap's groups, carried as declared.
    ...(spec.outlierField !== undefined ? { outlierField: spec.outlierField } : {}),
    ...(spec.groupField !== undefined ? { groupField: spec.groupField } : {}),
    ...(spec.regions.length > 0 ? { regions: spec.regions } : {}),
    // Phase 2656 (D106) — six statistical and comparison chart kinds, carried as declared.
    ...(spec.series2 !== undefined ? { series2: spec.series2 } : {}),
    ...(spec.stages !== undefined ? { stages: spec.stages } : {}),
    ...(spec.funnelBase !== undefined ? { funnelBase: spec.funnelBase } : {}),
    ...(spec.steps !== undefined ? { steps: spec.steps } : {}),
    ...(spec.moverThreshold !== undefined ? { moverThreshold: spec.moverThreshold } : {}),
    ...(spec.rowField !== undefined ? { rowField: spec.rowField } : {}),
    ...(spec.columnField !== undefined ? { columnField: spec.columnField } : {}),
    ...(spec.inertia !== undefined ? { inertia: spec.inertia } : {}),
    // Phase 3129 — the values a reader drags, and the two keys none of them may take.
    ...(spec.handles.length > 0
      ? {
          handles: spec.handles,
          ...(spec.viewportStateKey !== undefined
            ? { viewportStateKey: spec.viewportStateKey }
            : {}),
          ...(spec.brushStateKey !== undefined ? { brushStateKey: spec.brushStateKey } : {}),
        }
      : {}),
    // Phase 2976 — not a `ChartSpec` field: the column order the rows' source
    // states, read off the schema they were read from (WIRE_FORMAT §3.6.29). It
    // crosses only where the chart derives its series and a schema was read, so a
    // chart naming its series, or one over row objects, lowers as before.
    ...(spec.series === undefined && spec.yFields.length === 0 && fields.length > 0
      ? { columns: fields.map((field) => field.name) }
      : {}),
  };
};
