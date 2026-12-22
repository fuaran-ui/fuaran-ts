import { describe, expect, it } from 'vitest';

import {
  action,
  binding,
  column,
  formFieldKind,
  fuaran,
  node,
  nodeId,
  preEmitValidate,
  type Binding,
  type FilterSpec,
  type Node,
  type NodeId,
  type PreEmitDefect,
} from '../src/index.js';

type Msg = 'noop';

const id = (s: string): NodeId => nodeId(s);

const codesOf = (n: Node<Msg>): readonly PreEmitDefect['code'][] => {
  const r = preEmitValidate(n);
  return r.ok ? [] : r.error.map((d) => d.code);
};

describe('preEmitValidate', () => {
  it('returns ok with a branded ValidatedNode for a clean tree', () => {
    const tree = fuaran.dashboard<Msg>({
      id: id('root'),
      children: [fuaran.metric<Msg>({ id: id('sales'), label: 'Sales', value: 1 })],
    });
    const r = preEmitValidate(tree);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.id).toBe('root');
  });

  it('surfaces EMPTY_NODE_ID', () => {
    const tree = fuaran.metric<Msg>({ id: id(''), label: 'x', value: 1 });
    expect(codesOf(tree)).toContain('EMPTY_NODE_ID');
  });

  it('surfaces DUPLICATE_NODE_ID with the offending id and count', () => {
    const dup = fuaran.metric<Msg>({ id: id('twin'), label: 'x', value: 1 });
    const tree = fuaran.dashboard<Msg>({ id: id('root'), children: [dup, dup] });
    const r = preEmitValidate(tree);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      const dupDefect = r.error.find((d) => d.code === 'DUPLICATE_NODE_ID');
      expect(dupDefect).toMatchObject({ code: 'DUPLICATE_NODE_ID', id: 'twin', count: 2 });
    }
  });

  it('surfaces EMPTY_CUSTOM_KIND_IDENTIFIER', () => {
    const tree = fuaran.custom<Msg>({ id: id('c'), moduleId: '', componentId: 'comp' });
    expect(codesOf(tree)).toContain('EMPTY_CUSTOM_KIND_IDENTIFIER');
  });

  it('surfaces TAB_HEADER_COUNT_MISMATCH', () => {
    const tree = fuaran.tabs<Msg>({
      id: id('t'),
      children: [fuaran.card<Msg>({ id: id('c1') }), fuaran.card<Msg>({ id: id('c2') })],
      tabHeaders: [{ label: { kind: 'Literal', value: 'only-one' } }],
    });
    expect(codesOf(tree)).toContain('TAB_HEADER_COUNT_MISMATCH');
  });

  it('surfaces TAB_TAG_COUNT_MISMATCH', () => {
    const tree = fuaran.tabs<Msg>({
      id: id('t'),
      children: [fuaran.card<Msg>({ id: id('c1') })],
      tabTags: ['one', 'two'],
    });
    expect(codesOf(tree)).toContain('TAB_TAG_COUNT_MISMATCH');
  });

  it('surfaces TAB_ACTIVE_TAG_WITHOUT_TAGS', () => {
    const tree = fuaran.tabs<Msg>({
      id: id('t'),
      children: [fuaran.card<Msg>({ id: id('c1') })],
      activeTag: { kind: 'Static', value: 'one' },
    });
    expect(codesOf(tree)).toContain('TAB_ACTIVE_TAG_WITHOUT_TAGS');
  });

  it('collects every defect in one pass rather than short-circuiting', () => {
    const dup = fuaran.custom<Msg>({ id: id('dup'), moduleId: '', componentId: '' });
    const tree = fuaran.dashboard<Msg>({ id: id('dup'), children: [dup] });
    const codes = codesOf(tree);
    expect(codes).toContain('DUPLICATE_NODE_ID');
    expect(codes).toContain('EMPTY_CUSTOM_KIND_IDENTIFIER');
  });

  it('recurses through ErrorBoundary child and fallback', () => {
    const tree = fuaran.errorBoundary<Msg>({
      id: id('eb'),
      child: fuaran.metric<Msg>({ id: id('shared'), label: 'x', value: 1 }),
      fallback: fuaran.metric<Msg>({ id: id('shared'), label: 'y', value: 2 }),
    });
    expect(codesOf(tree)).toContain('DUPLICATE_NODE_ID');
  });

  it('uses action helpers without affecting validation outcome', () => {
    const tree = fuaran.button<Msg>({
      id: id('b'),
      label: 'go',
      onClick: action.dispatch<Msg>('noop'),
    });
    expect(preEmitValidate(tree).ok).toBe(true);
  });

  // ── FUARAN069 — inert-control check (Phase 426 write-back default) ──

  it('surfaces INERT_CONTROL for a handler-free form field over a non-writable binding', () => {
    const tree = fuaran.form<Msg>({
      id: id('frm'),
      onSubmit: action.chain<Msg>([]),
      fields: [
        {
          id: 'inert-name',
          label: { kind: 'Literal', value: 'Name' },
          kind: { kind: 'Text', value: { kind: 'Static', value: '' } },
          required: false,
        },
      ],
    });
    const r = preEmitValidate(tree);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toContainEqual({
        code: 'INERT_CONTROL',
        nodeId: 'frm',
        control: 'FormField(inert-name)',
      });
    }
  });

  it('passes a handler-free form field whose value is State-bound (write-back target)', () => {
    const tree = fuaran.form<Msg>({
      id: id('frm'),
      onSubmit: action.chain<Msg>([]),
      fields: [
        {
          id: 'profile-name',
          label: { kind: 'Literal', value: 'Name' },
          kind: {
            kind: 'Text',
            value: { kind: 'State', key: 'profileName', defaultValue: '' },
          },
          required: false,
        },
      ],
    });
    expect(preEmitValidate(tree).ok).toBe(true);
  });

  it('surfaces INERT_CONTROL for a dismissable modal with no onDismiss and a static open', () => {
    const tree = fuaran.modal<Msg>({ id: id('confirm'), dismissable: true });
    expect(codesOf(tree)).toContain('INERT_CONTROL');
  });

  it('surfaces INERT_CONTROL for fully-static handler-free tabs, and passes State-bound ones', () => {
    const inert = fuaran.tabs<Msg>({
      id: id('t'),
      children: [fuaran.card<Msg>({ id: id('c1') })],
    });
    expect(codesOf(inert)).toContain('INERT_CONTROL');

    const live = fuaran.tabs<Msg>({
      id: id('t'),
      children: [fuaran.card<Msg>({ id: id('c1') })],
      activeIndex: { kind: 'State', key: 'activePane', defaultValue: 0 },
    });
    expect(preEmitValidate(live).ok).toBe(true);
  });

  // ── FUARAN090 — the inert editable grid (Phase 663, widened by Phase 863) ──
  //
  // Ported from the reference host's rule, and asked through the same two-step
  // the renderer's `editDestination` resolves: a declared `editStateKey` wins,
  // else the grid's own `source` when that source is directly a `State`
  // binding. The four tests below are the four corners of that condition — the
  // one shape with no destination fires, and each of the two destinations,
  // separately, silences it.

  type Row = { readonly month: string; readonly revenue: number };

  const rows: readonly Row[] = [
    { month: 'Jan', revenue: 980 },
    { month: 'Feb', revenue: 1105 },
  ];

  const planColumns = [
    column.text<Row, Msg>('Month', (r) => r.month),
    column.numeric<Row, Msg>('Revenue', (r) => r.revenue),
  ];

  const planGrid = (source: Binding<readonly Row[]>, editable: boolean): Node<Msg> =>
    fuaran.grid<Row, Msg>({
      id: id('plan'),
      source,
      rowKey: (r) => r.month,
      columns: planColumns,
      editable,
    });

  // `editStateKey` has no author-surface option (the field exists for a DECODED
  // grid to say where its writes land), so a tree carrying one is built by
  // patching the erased spec — the same shape the decoder produces.
  const withEditStateKey = (n: Node<Msg>, key: string): Node<Msg> => {
    if (n.kind.kind !== 'Visualisation' || n.kind.visualisation.kind !== 'Grid') return n;
    return {
      ...n,
      kind: {
        ...n.kind,
        visualisation: {
          ...n.kind.visualisation,
          spec: { ...n.kind.visualisation.spec, editStateKey: key },
        },
      },
    };
  };

  it('surfaces INERT_EDITABLE_GRID for an editable grid over a Static source', () => {
    const tree = planGrid({ kind: 'Static', value: rows }, true);
    const r = preEmitValidate(tree);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toContainEqual({ code: 'INERT_EDITABLE_GRID', nodeId: 'plan' });
    }
  });

  it('passes an editable grid whose source IS a State binding (the Phase 663 floor)', () => {
    const tree = planGrid({ kind: 'State', key: 'planRows', defaultValue: rows }, true);
    expect(codesOf(tree)).not.toContain('INERT_EDITABLE_GRID');
  });

  it('passes an editable grid carrying a declared editStateKey over a Static source', () => {
    // Phase 863's widening: the declared destination is a destination, so the
    // rule that exists to name "nowhere to commit" must not fire on it.
    const tree = withEditStateKey(planGrid({ kind: 'Static', value: rows }, true), 'planRows');
    expect(codesOf(tree)).not.toContain('INERT_EDITABLE_GRID');
  });

  it('stays silent on a NON-editable grid over the same unwritable source', () => {
    // The flag is what makes the shape a defect — a read-only grid over Static
    // rows is the ordinary case and says nothing that cannot happen.
    const tree = planGrid({ kind: 'Static', value: rows }, false);
    expect(codesOf(tree)).not.toContain('INERT_EDITABLE_GRID');
  });

  // ── The accessibility family (FUARAN109/110/111) ──────────────────────────
  //
  // Ported alongside the reference host's rules. Every fixture is built through
  // the real smart constructors, so each node carries the language's own
  // per-kind `defaults.accessibility.*` value — which is the rules' input, not
  // a detail of the fixture.

  const a11yCodesOf = (n: Node<Msg>): readonly PreEmitDefect['code'][] =>
    codesOf(n).filter(
      (c) =>
        c === 'INTERACTIVE_WITHOUT_ACCESSIBLE_NAME' ||
        c === 'DANGLING_ACCESSIBILITY_REFERENCE' ||
        c === 'EMPTY_ACCESSIBILITY_DECLARATION',
    );

  it('surfaces INTERACTIVE_WITHOUT_ACCESSIBLE_NAME for a button with no name at all', () => {
    const tree = fuaran.button<Msg>({ id: id('save'), label: '' });
    const r = preEmitValidate(tree);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.find((d) => d.code === 'INTERACTIVE_WITHOUT_ACCESSIBLE_NAME')).toMatchObject({
        nodeId: 'save',
        kind: 'Button',
        slot: 'label',
      });
    }
  });

  it('go-red: a named button is silent, and a whitespace-only name is still no name', () => {
    expect(a11yCodesOf(fuaran.button<Msg>({ id: id('save'), label: 'Save' }))).toEqual([]);
    expect(a11yCodesOf(fuaran.button<Msg>({ id: id('save'), label: '   ' }))).toEqual([
      'INTERACTIVE_WITHOUT_ACCESSIBLE_NAME',
    ]);
  });

  it('go-red: a BOUND label is never judged — an unresolvable name is not an absent one', () => {
    const tree = fuaran.button<Msg>({
      id: id('save'),
      label: { kind: 'Bound', binding: { kind: 'State', key: 'caption', defaultValue: '' } },
    });
    expect(a11yCodesOf(tree)).toEqual([]);
  });

  it('trap: a blank label WITH a declared accessibility.label is not flagged', () => {
    // The browser's name computation is trait label → aria-labelledby target →
    // text content, and the first arm is satisfied. Flagging it would be
    // exactly the false positive an audit cannot afford.
    const tree = node.withAccessibility<Msg>(
      { label: { kind: 'Static', value: 'Save' } },
      fuaran.button<Msg>({ id: id('save'), label: '' }),
    );
    expect(a11yCodesOf(tree)).toEqual([]);
  });

  it('a Link is not audited — it carries no interactive default and is not an Input kind', () => {
    // Two independent reasons, and both are the design: `fuaran.link` passes no
    // accessibility default, and a Link is a Display kind so the naming table
    // never reaches it. It has a structural label slot that is just as empty,
    // and the rule stays silent — the one-directional lock in action.
    const tree = fuaran.link<Msg>({ id: id('docs'), href: 'https://example.invalid', label: '' });
    expect(a11yCodesOf(tree)).toEqual([]);
  });

  it('the interactivity verdict comes from the default, not from being an Input kind', () => {
    // `Filters` is an Input kind the language pairs with no accessibility
    // default. It reaches the naming table and is turned away there, which is
    // the discriminator this test exists to pin: the table says WHICH slot
    // names a kind, the default says WHETHER the kind is audited at all.
    const tree = fuaran.filters<Msg>({ id: id('chips'), filters: [] });
    expect(a11yCodesOf(tree)).toEqual([]);
  });

  it('surfaces DANGLING_ACCESSIBILITY_REFERENCE, and stays silent when the target exists', () => {
    const dangling = fuaran.dashboard<Msg>({
      id: id('root'),
      children: [
        node.withAccessibility<Msg>(
          { labelledBy: id('no-such-node') },
          fuaran.button<Msg>({ id: id('save'), label: 'Save' }),
        ),
      ],
    });
    const r = preEmitValidate(dangling);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.find((d) => d.code === 'DANGLING_ACCESSIBILITY_REFERENCE')).toMatchObject({
        nodeId: 'save',
        slot: 'labelledBy',
        target: 'no-such-node',
      });
    }

    const resolving = fuaran.dashboard<Msg>({
      id: id('root'),
      children: [
        fuaran.metric<Msg>({ id: id('caption'), label: 'Save the document', value: 1 }),
        node.withAccessibility<Msg>(
          { describedBy: id('caption') },
          fuaran.button<Msg>({ id: id('save'), label: 'Save' }),
        ),
      ],
    });
    expect(a11yCodesOf(resolving)).toEqual([]);
  });

  it('surfaces EMPTY_ACCESSIBILITY_DECLARATION for a declared-and-empty label', () => {
    const empty = node.withAccessibility<Msg>(
      { label: { kind: 'Static', value: '' } },
      fuaran.button<Msg>({ id: id('save'), label: 'Save' }),
    );
    expect(a11yCodesOf(empty)).toEqual(['EMPTY_ACCESSIBILITY_DECLARATION']);

    // A `Static` binding whose `value` is absent cannot be spelled in TypeScript
    // — the field is `string`. The validator guards it anyway
    // (`isEmptyStaticText` tests `b.value === undefined`) because the shape
    // reaches it all the same: from JavaScript callers the types never see, and
    // from a decoded tree whose slot was omitted. So the cast is the POINT of
    // this case, not a way around the type — deleting it deletes the only
    // coverage that guard has.
    const valueless = node.withAccessibility<Msg>(
      { label: { kind: 'Static', value: undefined as unknown as string } },
      fuaran.button<Msg>({ id: id('save'), label: 'Save' }),
    );
    expect(a11yCodesOf(valueless)).toEqual(['EMPTY_ACCESSIBILITY_DECLARATION']);
  });

  it('EMPTY_ACCESSIBILITY_DECLARATION is what closes the hole the declared-name escape opens', () => {
    // An empty declared label SILENCES the missing-name rule — the defect
    // suppresses its own detection — while the renderer drops the empty
    // aria-label and the element is named by nothing. Exactly one code fires,
    // and it is the right one.
    const tree = node.withAccessibility<Msg>(
      { label: { kind: 'Static', value: ' ' } },
      fuaran.button<Msg>({ id: id('save'), label: '' }),
    );
    expect(a11yCodesOf(tree)).toEqual(['EMPTY_ACCESSIBILITY_DECLARATION']);
  });

  it('an EMPTY reference slot is one finding, not two', () => {
    const tree = node.withAccessibility<Msg>(
      { labelledBy: id('') },
      fuaran.button<Msg>({ id: id('save'), label: 'Save' }),
    );
    expect(a11yCodesOf(tree)).toEqual(['EMPTY_ACCESSIBILITY_DECLARATION']);
  });

  it('go-red: a non-Static label binding is never judged', () => {
    const tree = node.withAccessibility<Msg>(
      { label: { kind: 'State', key: 'caption', defaultValue: '' } },
      fuaran.button<Msg>({ id: id('save'), label: 'Save' }),
    );
    expect(a11yCodesOf(tree)).toEqual([]);
  });
});

// ============================================================================
//  Phase 1800 — FUARAN075, the dangling-filter-reference rule.
//
//  The reference host has had this rule since Phase 1568; the reference
//  IMPLEMENTATION — the one every later host ports its semantics from — did
//  not, so a resolver here returned the unfiltered set on an undeclared chip
//  and passed every fixture the corpus carries.
//
//  These are the hand-built go-red assertions: both arms of the rule, in both
//  directions. The corpus-bound twins are asserted in `@fuaran-ui/conformance`,
//  where the fixture bytes live.
// ============================================================================

describe('preEmitValidate — FUARAN075 dangling filter reference', () => {
  const chip = (name: string, label: string): FilterSpec<Msg> => ({
    name,
    label: { kind: 'Literal', value: label },
    field: formFieldKind.textDeclarative<Msg>(binding.filter<string>(name)),
  });

  /** A `Query` carrying the Phase 421 `dependsOn` edge; `binding.query` has no slot for it. */
  const queryDependingOn = (name: string, dependsOn: readonly string[]): Binding<number> => ({
    kind: 'Query',
    name,
    accessor: () => 0,
    dependsOn,
  });

  const dependsOnDoc = (chips: readonly FilterSpec<Msg>[]): Node<Msg> =>
    fuaran.dashboard<Msg>({
      id: id('root'),
      children: [
        fuaran.filters<Msg>({ id: id('edge-chips'), filters: chips }),
        fuaran.metric<Msg>({
          id: id('scoped-metric'),
          label: 'Revenue',
          value: queryDependingOn('orders', ['region', 'genre']),
        }),
      ],
    });

  const paramSourceDoc = (chips: readonly FilterSpec<Msg>[]): Node<Msg> =>
    fuaran.dashboard<Msg>({
      id: id('root'),
      children: [
        fuaran.filters<Msg>({ id: id('edge-chips'), filters: chips }),
        fuaran.metric<Msg>({
          id: id('scoped-metric'),
          label: 'Revenue',
          value: {
            kind: 'Expr',
            expr: { kind: 'param', name: 'genre' },
            params: [{ name: 'genre', from: binding.filter<string>('genre') }],
          } as Binding<number>,
        }),
      ],
    });

  const danglingOf = (n: Node<Msg>): readonly { nodeId: string; name: string }[] => {
    const r = preEmitValidate(n);
    return r.ok
      ? []
      : r.error
          .filter((d) => d.code === 'DANGLING_FILTER_REFERENCE')
          .map((d) => ({ nodeId: d.nodeId, name: d.name }));
  };

  it('dependsOn arm: the control declares both names and raises nothing', () => {
    expect(danglingOf(dependsOnDoc([chip('region', 'Region'), chip('genre', 'Genre')]))).toEqual(
      [],
    );
  });

  it('dependsOn arm: the negative names the undeclared chip and its reader', () => {
    expect(danglingOf(dependsOnDoc([chip('region', 'Region')]))).toEqual([
      { nodeId: 'scoped-metric', name: 'genre' },
    ]);
  });

  it('param-source arm: the control declares the name and raises nothing', () => {
    expect(danglingOf(paramSourceDoc([chip('genre', 'Genre')]))).toEqual([]);
  });

  it('param-source arm: the negative names the undeclared chip and its reader', () => {
    expect(danglingOf(paramSourceDoc([chip('region', 'Region')]))).toEqual([
      { nodeId: 'scoped-metric', name: 'genre' },
    ]);
  });

  it("go-red: a chip's OWN self-read is a declaration, never a dangling edge", () => {
    // Every chip above reads `$filters.<own name>`. If a plain `Filter` binding
    // counted as a declared EDGE, the controls would report their own chips and
    // the two arms' assertions would pass for the wrong reason.
    const chipsOnly = fuaran.dashboard<Msg>({
      id: id('root'),
      children: [
        fuaran.filters<Msg>({ id: id('edge-chips'), filters: [chip('region', 'Region')] }),
      ],
    });
    expect(danglingOf(chipsOnly)).toEqual([]);
  });

  const tableSource: Binding<readonly Record<string, unknown>[]> = {
    kind: 'Transform',
    source: {
      kind: 'Data',
      source: {
        kind: 'Embedded',
        table: {
          schema: [
            { name: 'month', type: 'string' },
            { name: 'region', type: 'string' },
            { name: 'surplus', type: 'float' },
          ],
          columns: [],
        },
      },
    },
    pipeline: [],
  };

  // ── FUARAN087 on Heatmap: yFields[0] is categorical rowField, yFields[1] is numeric valueField ──

  it('FUARAN087 allows a string row field at yFields[0] on Heatmap while requiring a numeric yFields[1]', () => {
    const validHeatmap = fuaran.chart<Msg>({
      id: id('hm-valid'),
      kind: 'Heatmap',
      source: tableSource,
      xField: 'month',
      yFields: ['region', 'surplus'],
    });
    expect(codesOf(validHeatmap)).toEqual([]);

    const ungroundedRow = fuaran.chart<Msg>({
      id: id('hm-missing-row'),
      kind: 'Heatmap',
      source: tableSource,
      xField: 'month',
      yFields: ['ghost', 'surplus'],
    });
    expect(codesOf(ungroundedRow)).toEqual(['CHART_FIELD_UNGROUNDED']);

    const badValue = fuaran.chart<Msg>({
      id: id('hm-bad-value'),
      kind: 'Heatmap',
      source: tableSource,
      xField: 'month',
      yFields: ['region', 'month'],
    });
    expect(codesOf(badValue)).toEqual(['CHART_FIELD_TYPE_MISMATCH']);
  });

  it('reads a histogram’s x as a number and an instant’s as a date (Phase 3127)', () => {
    const histogram = fuaran.chart<Msg>({
      id: id('hg'),
      kind: 'Histogram',
      source: tableSource,
      xField: 'month',
      yFields: ['surplus'],
      binEndField: 'surplus',
    });
    expect(codesOf(histogram)).toEqual(['CHART_FIELD_TYPE_MISMATCH']);

    const instants = fuaran.chart<Msg>({
      id: id('in'),
      kind: 'Line',
      source: tableSource,
      xField: 'surplus',
      yFields: ['surplus'],
      xScale: 'Instant',
    });
    expect(codesOf(instants)).toEqual(['CHART_TEMPORAL_X_NOT_DATE']);
  });
});
