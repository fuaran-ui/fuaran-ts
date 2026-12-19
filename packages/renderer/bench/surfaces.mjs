// The measured surfaces (Phase 3057), shared by the browser runner (`render.bench.mjs`) and the
// SSR runner (`../../renderer-server/bench/ssr.bench.mjs`). Every builder is deterministic, so two
// readings render the same bytes. They mirror the five surfaces of the .NET renderer benchmark
// (Phase 2529, `Fuaran.UI.Renderer.Benchmarks/Surfaces.fs` in the .NET tier):
//
//   - sites-24: one 2,000-row table feeding 24 Transform charts. Each chart reads exactly one of
//     four filter chips and declares all four, so one filter write reaches a quarter of them.
//   - catalog: every kind the reference catalog's matrix declares, once per tone.
//   - shell-40: a many-module shell, every module mounted at once.
//   - table-200 / table-200-text: 200 rows of two text cells and a button, the shape a host
//     rebuilds on every dispatch; the running text is Markdown on the first and plain Text on the
//     second, so the pair prices the Markdown parse.
//
// Each surface carries its tree, the same tree with one child appended at the root (the
// structural change), and the one write its operation performs: the bindings channel it lands
// in (`state`, `filters` or `selections`, the three host-written members of `BindingSources`),
// the key, and the two values a write alternates between.

import {
  agg,
  binding,
  buildTable,
  cell,
  column,
  expr,
  format,
  formFieldKind,
  fuaran,
  node,
  transform,
} from '@fuaran-ui/ui';

const lit = (value) => ({ kind: 'Literal', value });
const i18n = (key) => ({ kind: 'Bound', binding: binding.i18n(key) });
const chain = { kind: 'Chain', actions: [] };
const none = () => chain;
/** A `State` read declaring no default, as a decoded tree carries one. */
const stateRead = (key) => ({ kind: 'State', key, defaultValue: null, defaultDeclared: false });

const dashboard = (id, children) => fuaran.dashboard({ id, children });
const card = (id, heading, children) => fuaran.card({ id, heading, children });
const metric = (id, label, value) => fuaran.metric({ id, label, value });
const grownChild = metric('grown-child', 'Added', 1);
const fragmentDecl = (name, body) => fuaran.fragmentDecl({ id: `decl-${name}`, name, body });
/** Running text with no parse: the `Text` display kind (WIRE_FORMAT 3.6.38). */
const text = (id, value) => ({
  ...fuaran.markdown(id, ''),
  kind: { kind: 'Display', display: { kind: 'Text', spec: { text: lit(value) } } },
});
const styled = (tone, weight, emphasis, n) =>
  node.withEmphasis(emphasis, node.withWeight(weight, node.withTone(tone, n)));

// ─── The 24-site tree ──────────────────────────────────────────────────────

const MASK = (1n << 64n) - 1n;
const A = 6364136223846793005n;
const C = 1442695040888963407n;

/** The .NET surface's generator: a deterministic 64-bit LCG, so a reading replays. */
const rngOf = (seed) => ({ state: (BigInt(seed) * A + C) & MASK });
const intBelow = (bound, r) => {
  r.state = (r.state * A + C) & MASK;
  return Number((r.state >> 33n) % BigInt(bound));
};

const stringChips = [
  ['region', ['north', 'south', 'east', 'west']],
  ['genre', ['drama', 'docs', 'comedy']],
  ['month', ['jan', 'feb', 'mar', 'apr']],
];
const floorChip = 'floor';
const allChips = [...stringChips.map(([name]) => name), floorChip];

const tableOf = (rows, r) => {
  const columns = Object.fromEntries([...stringChips.map(([name]) => [name, []]), ['n', []]]);
  for (let i = 0; i < rows; i++) {
    for (const [name, domain] of stringChips)
      columns[name].push(cell.str(domain[intBelow(domain.length, r)]));
    columns.n.push(cell.float(intBelow(50, r)));
  }
  return buildTable([...stringChips.map(([name]) => [name, 'string']), ['n', 'float']], columns);
};

const readStep = (chip) =>
  chip === floorChip
    ? transform.filter(expr.ge(expr.col('n'), { kind: 'param', name: floorChip }))
    : transform.filter(expr.eq(expr.col(chip), { kind: 'param', name: chip }));

/** Every site DECLARES every chip: the environment binds more than a pipeline reads. */
const declaredParams = allChips.map((name) => ({ name, from: binding.filter(name) }));

const siteChart = (table, i) => {
  const chip = allChips[i % allChips.length];
  // Two chart-worthy tails, alternated: a grouped count and a sorted top-N.
  const [tail, yField] =
    i % 2 === 0
      ? [[transform.groupBy(['region'], [agg('count', 'count', 'n')])], 'count']
      : [[transform.sort([['n', 'desc']]), transform.limit(5, 0)], 'n'];
  return fuaran.chart({
    id: `site-${i}-chart`,
    source: {
      kind: 'Transform',
      source: { kind: 'Data', source: { kind: 'Embedded', table } },
      pipeline: [readStep(chip), ...tail],
      params: declaredParams,
    },
    kind: 'Bar',
    xField: 'region',
    yFields: [yField],
    title: `Site ${i}`,
  });
};

const site = (chart, i) =>
  card(`site-${i}`, `Site ${i}`, [
    fuaran.fragmentRef({ id: `site-${i}-legend`, name: 'site-legend' }),
    chart,
  ]);

const sites24 = () => {
  const table = tableOf(2000, rngOf(20260927 + 24));
  const legend = fragmentDecl(
    'site-legend',
    fuaran.stack({
      id: 'site-legend-body',
      children: [metric('site-legend-a', 'Rows', 2000), metric('site-legend-b', 'Chips', 4)],
    }),
  );
  const sites = Array.from({ length: 24 }, (_, i) => site(siteChart(table, i), i));
  const root = (extra) => dashboard('sites', [legend, ...sites, ...extra]);
  return {
    name: 'sites-24',
    tree: root([]),
    grown: root([grownChild]),
    channel: 'filters',
    key: 'region',
    values: ['north', 'south'],
  };
};

// ─── The catalog surface ───────────────────────────────────────────────────

const tones = ['Default', 'Subdued', 'Brand', 'Success', 'Warning', 'Critical', 'Info'];
const idFor = (kind, tone, weight, emphasis) => `${kind}-${tone}-${weight}-${emphasis}`;
const layoutKids = () => [
  fuaran.markdown('_l1', 'First child.'),
  fuaran.markdown('_l2', 'Second child.'),
];
const textField = (id, label, extra = {}) => ({
  id,
  label: lit(label),
  required: false,
  kind: { kind: 'Text', value: binding.static(''), onChange: none },
  ...extra,
});
const segmentedOptions = (pairs) => pairs.map(([value, label]) => ({ value, label: lit(label) }));
const metricOptions = segmentedOptions([
  ['effective', 'Effective rate'],
  ['marginal', 'Marginal rate'],
  ['takeHome', 'Take-home %'],
]);
const tierOptions = segmentedOptions([
  ['free', 'Free'],
  ['pro', 'Pro'],
  ['team', 'Team'],
]);
const gridRows = [
  { row: 1, name: 'Search', value: 18.4 },
  { row: 2, name: 'Display', value: 12.1 },
  { row: 3, name: 'TV', value: 35.6 },
];
const rangedField = (id, label, help, init, min, max, step) => ({
  id,
  label: lit(label),
  required: false,
  help: lit(help),
  kind: formFieldKind.rangedNumber(binding.static(init), none, {
    ...(min !== undefined ? { min } : {}),
    ...(max !== undefined ? { max } : {}),
    ...(step !== undefined ? { step } : {}),
  }),
});
const segmentedField = (id, label, help, options, value, orientation) => ({
  id,
  label: lit(label),
  required: false,
  help: lit(help),
  kind: formFieldKind.segmentedChoice(
    binding.static(options),
    binding.static(value),
    none,
    orientation,
  ),
});

/** The reference catalog's matrix: one builder per entry, over (tone, weight, emphasis). */
const catalogEntries = [
  [
    'Metric',
    'Metric',
    (t, w, e) =>
      styled(
        t,
        w,
        e,
        fuaran.metric({
          id: idFor('metric', t, w, e),
          label: i18n('catalog.metric.label'),
          value: 142_500,
          format: format.currency('GBP'),
          trend: 0.083,
          trendFormat: format.percent(1),
        }),
      ),
  ],
  [
    'Heading',
    'Heading',
    (t, w, e) =>
      fuaran.heading({ id: idFor('heading', t, w, e), level: 3, text: 'Section heading' }),
  ],
  [
    'Markdown',
    'Markdown',
    (t, w, e) =>
      fuaran.markdown(
        idFor('markdown', t, w, e),
        'Rendered **markdown** text — *italic*, `inline code`, and a short paragraph.',
      ),
  ],
  [
    'Badge',
    'Badge',
    (t, w, e) => styled(t, w, e, fuaran.badge({ id: idFor('badge', t, w, e), label: t })),
  ],
  [
    'Callout',
    'Callout',
    (t, w, e) =>
      node.withTone(
        t,
        fuaran.callout({
          id: idFor('callout', t, w, e),
          heading: i18n(`catalog.callout.heading.${t.toLowerCase()}`),
          body: i18n('catalog.callout.body'),
          dismissable: false,
        }),
      ),
  ],
  [
    'Progress',
    'Progress',
    (t, w, e) =>
      node.withTone(
        t,
        fuaran.progress({
          id: idFor('progress', t, w, e),
          fraction: 0.42,
          label: 'Loading channels…',
        }),
      ),
  ],
  [
    'Sparkline',
    'Sparkline',
    (t, w, e) =>
      styled(
        t,
        w,
        e,
        fuaran.sparkline({ id: idFor('sparkline', t, w, e), source: [1, 4, 2, 6, 3, 8, 5, 9] }),
      ),
  ],
  [
    'Skeleton',
    'Skeleton',
    (t, w, e) => styled(t, w, e, fuaran.skeleton(idFor('skeleton', t, w, e), 3)),
  ],
  [
    'LabelValueRow',
    'LabelValueRow',
    (t, w, e) =>
      node.withEmphasis(
        e,
        fuaran.labelValueRow({
          id: idFor('labelValueRow', t, w, e),
          label: i18n('catalog.labelValueRow.label'),
          value: 142_500,
          format: format.currency('GBP'),
          help: 'Year-to-date, gross.',
        }),
      ),
  ],
  [
    'Button',
    'Button',
    (t, w, e) => {
      const ctor =
        e === 'Loud'
          ? fuaran.primaryButton
          : e === 'Normal'
            ? fuaran.secondaryButton
            : fuaran.tertiaryButton;
      return ctor({
        id: idFor('button', t, w, e),
        label: i18n('catalog.button.label'),
        onClick: chain,
      });
    },
  ],
  [
    'Select',
    'Select',
    (t, w, e) =>
      fuaran.select({
        id: idFor('select', t, w, e),
        label: 'Contributor peer',
        source: binding.static(
          segmentedOptions([
            ['buyer-peer', 'Buyer peer'],
            ['seller-peer', 'Seller peer'],
            ['portal-peer', 'Portal peer'],
          ]),
        ),
        value: binding.static(undefined),
        onChange: none,
        placeholder: 'Choose a peer…',
        groups: [
          { label: 'Trading', values: ['buyer-peer', 'seller-peer'] },
          { label: 'Platform', values: ['portal-peer'] },
        ],
      }),
  ],
  [
    'Form',
    'Form',
    (t, w, e) =>
      fuaran.form({
        id: idFor('form', t, w, e),
        submitLabel: 'Submit',
        onSubmit: chain,
        fields: [
          textField('form-text', 'Cohort name', { required: true }),
          {
            id: 'form-number',
            label: lit('Sample size'),
            required: false,
            kind: { kind: 'Number', value: binding.static(100), onChange: none },
          },
        ],
      }),
  ],
  [
    'FormRangedNumber',
    'Form — Number constraints',
    (t, w, e) =>
      fuaran.form({
        id: idFor('formRangedNumber', t, w, e),
        submitLabel: 'Submit',
        onSubmit: chain,
        fields: [
          rangedField(
            'min-max-step',
            'Year (min + max + step)',
            'min=1979, max=2028, step=1',
            2024,
            1979,
            2028,
            1,
          ),
          rangedField('min-max', 'Year (min + max)', 'min=1979, max=2028', 2024, 1979, 2028),
          rangedField(
            'min-step',
            'Above floor (min + step)',
            'min=0, step=0.5',
            1,
            0,
            undefined,
            0.5,
          ),
          rangedField(
            'max-step',
            'Below ceiling (max + step)',
            'max=100, step=5',
            50,
            undefined,
            100,
            5,
          ),
          rangedField('min-only', 'Non-negative (min only)', 'min=0', 10, 0),
          rangedField('max-only', 'Capped (max only)', 'max=100', 50, undefined, 100),
          rangedField(
            'step-only',
            'Stepped (step only)',
            'step=0.25',
            1,
            undefined,
            undefined,
            0.25,
          ),
          rangedField('no-bounds', 'Unconstrained', 'no min/max/step', 0),
        ],
      }),
  ],
  [
    'FormSegmentedChoice',
    'Form — Segmented choice',
    (t, w, e) =>
      fuaran.form({
        id: idFor('formSegmentedChoice', t, w, e),
        submitLabel: 'Apply',
        onSubmit: chain,
        fields: [
          segmentedField(
            'metric-horizontal',
            'Metric (horizontal)',
            '3-way segmented control — no initial selection',
            metricOptions,
            undefined,
            'Horizontal',
          ),
          segmentedField(
            'tier-vertical',
            'Tier (vertical)',
            'Native radio-button list — browser handles arrow-key nav',
            tierOptions,
            undefined,
            'Vertical',
          ),
          segmentedField(
            'metric-active',
            'Metric (horizontal, active)',
            'Initial selection — exercises active-state styling',
            metricOptions,
            'marginal',
            'Horizontal',
          ),
        ],
      }),
  ],
  [
    'Filters',
    'Filters',
    (t, w, e) =>
      fuaran.filters({
        id: idFor('filters', t, w, e),
        filters: [
          {
            name: 'text-filter',
            label: lit('Search'),
            field: { kind: 'Text', value: binding.static(''), onChange: none },
          },
        ],
      }),
  ],
  [
    'FileUpload',
    'FileUpload',
    (t, w, e) =>
      fuaran.fileUpload({
        id: idFor('fileUpload', t, w, e),
        label: 'Upload fitted-parameters file',
        accept: ['.csv', '.json'],
        multiple: false,
        onSelect: none,
      }),
  ],
  [
    'Grid',
    'Grid',
    (t, w, e) =>
      fuaran.grid({
        id: idFor('grid', t, w, e),
        source: binding.static(gridRows),
        rowKey: (r) => String(r.row),
        columns: [
          column.text('Channel', (r) => r.name),
          column.withFormat(
            format.number(1),
            column.numeric('GRPs', (r) => r.value),
          ),
          column.withPill(
            (r) => (r.value >= 15 ? 'Success' : 'Subdued'),
            column.text('Status', (r) => (r.value >= 15 ? 'High' : 'Low')),
          ),
        ],
      }),
  ],
  [
    'Chart',
    'Chart',
    (t, w, e) =>
      fuaran.chart({
        id: idFor('chart', t, w, e),
        source: binding.static([]),
        kind: 'Bar',
        xField: 'x',
        yFields: ['y'],
        title: 'Sample chart',
      }),
  ],
  [
    'Table',
    'Table',
    (t, w, e) =>
      fuaran.table({
        id: idFor('table', t, w, e),
        headers: ['Tier', 'Description', 'Status'],
        rows: [
          ['Tier 0', 'Plaintext federation', 'Default'],
          ['Tier 1', 'HMAC pseudonymisation', 'Available'],
        ],
      }),
  ],
  [
    'Map',
    'Map',
    (t, w, e) =>
      fuaran.map({
        id: idFor('map', t, w, e),
        source: binding.static([
          { latitude: 51.5074, longitude: -0.1278, label: lit('London') },
          { latitude: 40.7128, longitude: -74.006, label: lit('New York') },
        ]),
        centreLatitude: 30,
        centreLongitude: -30,
        zoom: 3,
      }),
  ],
  ['Dashboard', 'Dashboard', (t, w, e) => dashboard(idFor('dashboard', t, w, e), layoutKids())],
  [
    'Stack',
    'Stack',
    (t, w, e) =>
      fuaran.stack({
        id: idFor('stack', t, w, e),
        orientation: 'Horizontal',
        children: layoutKids(),
        wrap: e === 'Loud',
      }),
  ],
  [
    'GridLayout',
    'GridLayout',
    (t, w, e) =>
      fuaran.gridLayout({ id: idFor('gridLayout', t, w, e), cols: 2, children: layoutKids() }),
  ],
  [
    'GridLayoutIrregular',
    'GridLayout (irregular)',
    (t, w, e) =>
      fuaran.gridLayoutTemplated({
        id: idFor('gridLayoutIrregular', t, w, e),
        templateColumns: '100px repeat(3, minmax(30px, 1fr))',
        children: layoutKids(),
      }),
  ],
  [
    'SplitPanel',
    'SplitPanel',
    (t, w, e) =>
      fuaran.splitPanel({ id: idFor('splitPanel', t, w, e), weight: 0.6, children: layoutKids() }),
  ],
  [
    'Tabs',
    'Tabs',
    (t, w, e) =>
      fuaran.tabs({
        id: idFor('tabs', t, w, e),
        activeIndex: binding.static(0),
        children: [
          card('_tab1', 'Overview', [fuaran.markdown('_tabM1', 'Overview pane.')]),
          card('_tab2', 'Details', [fuaran.markdown('_tabM2', 'Details pane.')]),
        ],
      }),
  ],
  ['Card', 'Card', (t, w, e) => card(idFor('card', t, w, e), 'Card heading', layoutKids())],
  [
    'Stepper',
    'Stepper',
    (t, w, e) =>
      fuaran.stepper({
        id: idFor('stepper', t, w, e),
        activeStep: binding.static(1),
        children: [
          fuaran.markdown('_s1', 'Step 1 — define cohort.'),
          fuaran.markdown('_s2', 'Step 2 — choose dimensions.'),
          fuaran.markdown('_s3', 'Step 3 — review.'),
        ],
      }),
  ],
  [
    'SummaryList',
    'SummaryList',
    (t, w, e) =>
      fuaran.summaryList({
        id: idFor('summaryList', t, w, e),
        heading: 'Year-to-date stats',
        children: [
          fuaran.labelValueRow({
            id: '_lvr1',
            label: 'Revenue',
            value: 142_500,
            format: format.currency('GBP'),
          }),
          node.withEmphasis(
            'Loud',
            fuaran.labelValueRow({
              id: '_lvr2',
              label: 'Total',
              value: 158_900,
              format: format.currency('GBP'),
            }),
          ),
        ],
      }),
  ],
  [
    'Disclosure',
    'Disclosure',
    (t, w, e) =>
      fuaran.disclosure({
        id: idFor('disclosure', t, w, e),
        heading: 'Additional details',
        defaultOpen: true,
        children: [
          fuaran.markdown('_d1', 'Body content for the outer disclosure.'),
          fuaran.disclosure({
            id: '_dnested',
            heading: 'Nested disclosure',
            children: [fuaran.markdown('_d2', 'Inner body — closed by default.')],
          }),
        ],
      }),
  ],
  [
    'Custom',
    'Custom',
    (t, w, e) =>
      styled(
        t,
        w,
        e,
        fuaran.custom({
          id: idFor('custom', t, w, e),
          moduleId: 'catalog-sample',
          componentId: 'PlaceholderWidget',
          props: { label: 'Custom component sample' },
        }),
      ),
  ],
];

const catalog = () => {
  const key = 'bench.catalog';
  const reader = metric('catalog-reader', 'State reader', stateRead(key));
  const cards = catalogEntries.flatMap(([id, label, build]) =>
    tones.map((tone) => card(`catalog-${id}-${tone}`, label, [build(tone, 'Standard', 'Normal')])),
  );
  const root = (extra) => dashboard('catalog', [reader, ...cards, ...extra]);
  return {
    name: 'catalog',
    tree: root([]),
    grown: root([grownChild]),
    channel: 'state',
    key,
    values: [1, 2],
  };
};

// ─── The many-module shell ─────────────────────────────────────────────────

const moduleCount = 40;
const moduleKey = (m, k) => `module.${m}.metric.${k}`;

const shellModule = (m) => {
  const metrics = Array.from({ length: 6 }, (_, k) =>
    metric(`m${m}-metric-${k}`, `Metric ${k}`, stateRead(moduleKey(m, k))),
  );
  const table = fuaran.table({
    id: `m${m}-table`,
    headers: ['Item', 'State'],
    rows: Array.from({ length: 20 }, (_, r) => [`Item ${r}`, r % 2 === 0 ? 'Open' : 'Closed']),
  });
  const form = fuaran.form({
    id: `m${m}-form`,
    submitLabel: 'Save',
    onSubmit: chain,
    fields: Array.from({ length: 3 }, (_, f) => textField(`m${m}-field-${f}`, `Field ${f}`)),
  });
  const chart = fuaran.chart({
    id: `m${m}-chart`,
    source: binding.static(
      Array.from({ length: 12 }, (_, p) => ({ x: `p${p}`, y: (p * 7 + m) % 13 })),
    ),
    kind: 'Line',
    xField: 'x',
    yFields: ['y'],
    title: `Module ${m}`,
  });
  return card(`module-${m}`, `Module ${m}`, [
    fuaran.fragmentRef({ id: `m${m}-toolbar`, name: 'module-toolbar' }),
    ...metrics,
    table,
    form,
    chart,
  ]);
};

const shell = () => {
  const toolbar = fragmentDecl(
    'module-toolbar',
    fuaran.stack({
      id: 'module-toolbar-body',
      orientation: 'Horizontal',
      children: Array.from({ length: 4 }, (_, b) =>
        fuaran.button({ id: `module-toolbar-${b}`, label: `Action ${b}`, onClick: chain }),
      ),
    }),
  );
  const modules = Array.from({ length: moduleCount }, (_, m) => shellModule(m));
  const root = (extra) => dashboard('shell', [toolbar, ...modules, ...extra]);
  return {
    name: 'shell-40',
    tree: root([]),
    grown: root([grownChild]),
    channel: 'state',
    key: moduleKey(0, 0),
    values: [1, 2],
  };
};

// ─── The 200-row table ─────────────────────────────────────────────────────

const tableRow = (words, i) => {
  const id = `r${i}`;
  return fuaran.card({
    id,
    children: [
      words(`${id}-label`, `Row ${i}`),
      words(`${id}-value`, String(i * 7)),
      fuaran.button({ id: `${id}-bump`, label: '+', onClick: { kind: 'Print' } }),
    ],
  });
};

const table200Of = (name, words) => {
  const key = 'table-tick';
  const tick = metric('tick', 'Tick', binding.state(key, 0));
  const rows = Array.from({ length: 200 }, (_, i) => tableRow(words, i));
  const root = (extra) => dashboard('table', [tick, ...rows, ...extra]);
  return { name, tree: root([]), grown: root([grownChild]), channel: 'state', key, values: [1, 2] };
};

/** Every surface, in the .NET benchmark's order. Built on each call, so a caller owns its trees. */
export const buildSurfaces = () => [
  sites24(),
  catalog(),
  shell(),
  table200Of('table-200', (id, body) => fuaran.markdown(id, body)),
  table200Of('table-200-text', text),
];

/** `sources` with `surface`'s key set to `value` in the surface's channel. */
export const written = (sources, surface, value) => ({
  ...sources,
  [surface.channel]: { ...(sources[surface.channel] ?? {}), [surface.key]: value },
});

/** The surfaces a comma-separated name list selects; every surface for an empty list. */
export const selectSurfaces = (surfaces, only) => {
  const names = (only ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  const unknown = names.filter((n) => !surfaces.some((s) => s.name === n));
  if (unknown.length > 0) throw new Error(`no such surface: ${unknown.join(', ')}`);
  return names.length === 0 ? surfaces : surfaces.filter((s) => names.includes(s.name));
};

/** Nearest-rank quantile summary of one column of samples, in the .NET runner's shape. */
export const summarise = (values) => {
  const sorted = values.filter((v) => v !== null && !Number.isNaN(v)).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const at = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  const round = (x) => Math.round(x * 1000) / 1000;
  return { median: round(at(0.5)), p95: round(at(0.95)), min: round(sorted[0]) };
};
