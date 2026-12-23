# @fuaran-ui/renderer

The React renderer for the Fuaran UI typed `Node` tree — the user-visible
surface of the TypeScript reference implementation. A conformant host of the
language-neutral wire-format contract (`fuaran-dotnet/docs/WIRE_FORMAT.md`): it renders
any tree `@fuaran-ui/ui` authors or `@fuaran-ui/ops` decodes, with **class-name
and ARIA parity** to the F# reference renderer (the packaged reference CSS keys
off those exact class names).

```bash
npm install @fuaran-ui/ui @fuaran-ui/ops @fuaran-ui/renderer react react-dom
```

```tsx
import { FuaranRenderer } from '@fuaran-ui/renderer';
import '@fuaran-ui/renderer/css';
import { fuaran, node } from '@fuaran-ui/ui';

const tree = node('root', fuaran.heading({ level: 1, text: { kind: 'Literal', value: 'Hello' } }));

export const App = () => <FuaranRenderer tree={tree} />;
```

## Charts — an optional peer

`Chart` and `Sparkline` draw through `@fuaran-ui/charts`, which is an **optional**
peer: neither this package nor `@fuaran-ui/renderer-server` imports it, so a host that
never charts need not install it. A host that charts installs it and registers it
once, before the first render; the one registration serves both renderers:

```ts
import * as charts from '@fuaran-ui/charts';
import { registerCharts } from '@fuaran-ui/renderer';

registerCharts(charts);
```

With nothing registered, a `Chart` renders the placeholder an unlowered chart kind
renders (`fuaran-chart-placeholder`) and a `Sparkline` the em-dash element
(`fuaran-sparkline-empty`), identically on the client and the server, so the page
still renders and hydrates. The standalone browser bundle registers charts itself. Upgrading from an earlier
version: see [`docs/migrations/2434-charts-registration.md`](../../docs/migrations/2434-charts-registration.md).

### A chart with many marks

A chart whose drawing holds more than 5,000 marks is painted on one `<canvas>` instead of being one SVG element a
mark. It keeps the chart's accessible name, its data table, its clicks and its tooltips. `markSurface` sets it:

```tsx
<FuaranRenderer tree={tree} markSurface={{ canvasAbove: 2000 }} /> // a lower threshold
<FuaranRenderer tree={tree} markSurface="SvgOnly" /> // never a canvas: this host styles the marks
```

A canvas makes a large chart cheap, not legible. For a long ordered series, reduce the rows before they reach the
chart: the `lttb` rule keeps the rows that carry a line's shape, and `envelopeBin` keeps the first, least, greatest and
last row of each span, so no spike is lost. Both are pipeline steps the wire declares and this package does not evaluate
yet, so run them where the data is prepared. Past 10,000 rows a series is refused.

A click on a mark runs the chart's `onPointClick` with the mark's row, or, for a chart without one, publishes the row
through `runtime.setSelection` under the chart's node id.

### Reading and exploring a chart

Once the page is live, a chart with an x axis is read by a rule that follows the pointer, a finger or the arrow keys,
with a card of every series at the nearest row, and a chart with several series mutes them by its legend's own entries
(Shift shows one alone). Neither needs anything from the document or the host.

A box plot, a range bar, a treemap, a flow diagram and a map have no such axis. Their picture is one tab stop: the arrow
keys walk its marks in reading order, Enter chooses the one being read as a click does, and its edge is drawn over it.

A document can also name two state slots, which the chart writes through `runtime.setState` and reads from
`sources.state`:

- `viewportStateKey`: the stretch of the x axis drawn. The wheel zooms once the chart has the focus, or with Ctrl; an
  unfocused, unmodified wheel is always the page's to scroll. Charts that name one key share their window and their rule.
- `brushStateKey`: the stretch selected, which a filter elsewhere in the document reads. A drag selects where this is
  declared, and Alt with a drag zooms.

Each is one object under its key, the one a range control keeps: `{ from, to }`, with `values` naming the categories
inside on a category axis, or `{ min, max }` on a scatter or a histogram, with `yMin` and `yMax` bounding a scatter's
selection. So a `DateTimeRange` or `Range` control given the same key moves the chart, and the chart moves it. A filter
reads one end by its parameter's `field`. Clearing writes `null` to the key. `showNavigator` draws the whole axis, small,
under a chart that zooms. The server draws a window that is in its sources' state.

### Dragging a value on a chart

`handles` makes a value on a chart one the reader moves: a line across it, a marker on its x axis, or one plotted value,
which is a bar's cap, a line's knot or a point.

```ts
fuaran.chart({
  id: 'orders',
  kind: 'Bar',
  source,
  xField: 'day',
  yFields: ['orders'],
  handles: [fuaran.movableLine('Target', 'target', [0, 60], 25, 5)],
});
```

The number stands under `target` in state, and nothing else does, so a slider or a `Transform`'s parameter on that key
shares it: whichever the reader moves, the others follow. A marker's key holds a date as text. A key that holds nothing,
or nothing of the right kind, leaves the value where the document rests it, and one past an end is drawn at that end.
Each handle is a slider with a tab stop of its own: the arrow keys move it, Shift by ten steps, Home puts it back, and
Escape during a drag does too. A move is written as a control's change and a zoom are, through `runtime.setState`.

## Custom-renderer registry

`NodeKind.Custom` is the bounded escape hatch. Registries are **per-instance**
(never module-global) — the host threads one in via the `runtime` prop:

```tsx
import {
  createCustomRendererRegistry,
  registerCustomRenderer,
  FuaranRenderer,
} from '@fuaran-ui/renderer';

const registry = createCustomRendererRegistry();
registerCustomRenderer(registry, 'charts', 'sparkline', ({ props }) => (
  <MySparkline data={props.points} />
));

<FuaranRenderer tree={tree} runtime={{ registry }} />;
```

## Custom / Mount hardening posture — the named contract

`NodeKind.Custom` and `NodeKind.Mount` are the two surfaces that sit **outside**
the dispatch gate structurally, so `runtime.canDispatch` does not reach them.
Their posture is specified once, language-neutrally, in the
[sanitization contract](../../../fuaran-dotnet/SANITIZATION.md) — sections
_"What the registry scoping and `ContentHash` do and do NOT protect"_ and
_"The `Mount` boundary"_. **A new host ports from that contract, not by reading
another host's source**; what follows is only how this host binds it.

**`ContentHash` is drift detection, never authentication.** The tree supplies its
own hash record, so a match proves only that whoever wrote the tree knew the
registered renderer's hash. Strictness is therefore a **host floor a tree may
only tighten**. Under an enforcing floor a declared hash that DISAGREES with the
registered renderer's is a refusal rather than a render, and so is a declared hash
the registry recorded none for.

**Omitting `customHashFloor` means `'Enforced'`** (since 0.26.0, Phase 1856 — the
same default as the reference host): an unconfigured renderer refuses a mismatch.
The floor governs mismatch, not absence, so a `Custom` node declaring no hash —
the common legitimate case — still renders. The other two postures are named:

```tsx
// The permissive opt-back: a mismatch warns and renders, the pre-0.26.0 default.
<FuaranRenderer tree={tree} runtime={{ registry }} customHashFloor="AdvisoryWarning" />
// The strictest: additionally refuses a node that declares no hash at all.
<FuaranRenderer tree={tree} runtime={{ registry }} customHashFloor="StrictReplay" />
```

`classifyCustomHashUnder` is exported as the pure join, so the rule is testable
without a render. See [`docs/migrations/1856-custom-hash-floor-enforces.md`](../../docs/migrations/1856-custom-hash-floor-enforces.md).

**`Mount` is unprivileged by default.** `runtime.loadGuest` is the guest loader
seam; the renderer's `Mount` arm owns the only call to it and derives the guest's
privilege in the same expression, so a loader cannot construct a privileged guest
context. With no `runtime.guestSeam` wired the guest receives a **deny-all
runtime** — every capability refused through the host's `warn`, `canDispatch`
false, no custom-renderer registry, no nested guest loading. And because
`channel.direction` is a required wire field a decoded tree fills in itself, the
channel is **clamped to `OutOnly` before anything reads it**; `TwoWay` is a host
grant (`GuestSeam.grantTwoWay`) and a refused upgrade is warned, never dropped
silently. The clamp is at the renderer rather than the decoder, deliberately: the
decoder preserves what the wire said, so canonical round-trip and the shared
conformance corpus are untouched.

A `Mount` in a host that wires no loader renders an inert placeholder, exactly as
before.

## Theme bridge

```tsx
import { FuaranRenderer, defaultTheme } from '@fuaran-ui/renderer';

<FuaranRenderer tree={tree} theme={defaultTheme} />; // injects --fuaran-* vars at the root
```

## In-page introspection (`window.__fuaran`)

Pass `debug` to register a DEBUG-only console global that exposes the running
UI's **typed layer** — so the browser DevTools console answers _"which node is
this, what did this binding resolve to, where is it on screen?"_ instead of
handing back an untyped post-projection DOM node.

```tsx
// Gate on the bundler's dev flag so it never registers in a production build.
<FuaranRenderer tree={tree} sources={sources} debug={import.meta.env.DEV} />
```

Then, in the DevTools console of the running app:

```js
__fuaran.help(); // method reference
__fuaran.inspectTree(); // recursive structural snapshot (every node id)
__fuaran.getNodeState('submit-btn'); // kind + bound binding slots + child ids
__fuaran.getBindingValue('counter-kpi', 'Source'); // resolved value vs the live sources
__fuaran.getRenderedDom('counter-kpi'); // live geometry (x/y/size + overflow/hidden)
__fuaran.findNodes('Button'); // ids of every node of a kind
__fuaran.apply(op); // policy-gated TreeOp mutation (default-deny)
__fuaran.getBindingState('counter-kpi', 'Source'); // as getBindingValue, tagged with the binding's identity
__fuaran.treeRevision(); // opaque token identifying the current tree state
__fuaran.subscribe((c) => console.log(c)); // committed-tree-change signal → unsubscribe fn
__fuaran.hatches(); // runtime escape-hatch report: open / closed / undecided, never two
__fuaran.getWiring(); // wiring graph: controls, consumers, filter/transform/state edges, unresolved
console.log(__fuaran.describeWiring()); // the same graph as text, edges first
```

### The wiring graph (`getWiring()` / `describeWiring()`)

When a chip, a multi-select or a `SetState` button "does nothing", the question
is which consumer it drives — and that is the **wiring graph**: every control
(a `Filters` chip's declaration, a control whose write-back commits to a filter,
a `SetState`, a `Call into:`, a selection-producing grid), every consumer, and
every edge between them — including the filter and transform edges a
`Query.dependsOn` name or a `Transform` / `Expr` param sourced from a filter
declares. An edge's `controlKinds` says what drives it (`filter-write-back`
marks a write-back position); `unresolved` lists every control that drives
nothing (`undriven`) and every declared read of something nothing produces
(`ungrounded`) — the relation the validator's wiring rules decide on.

```text
wiring (fuaran-wiring-introspection/1): 1 edges, 2 controls, 2 consumers, 0 unresolved
edges:
  filter depts: dept-chip -> dept-grid [declared-edge] via filter-write-back
controls:
  filter depts @ dept-chip (filter-write-back)
  selection dept-grid @ dept-grid (selection-producer)
unresolved:
  (none)
untagged state reads: (none)
opaque reader: no; opaque writer: no
```

**This host reads the graph; it does not derive it.** The graph has one
derivation — the reference .NET host's binding walk — and a second walk here
would be a second answer to "what drives what". So the DTO
(`fuaran-wiring-introspection/1`) is supplied by the host, typically by the
server that emitted the tree: `<FuaranRenderer debug wiring={dto} />`, or
`DebugGlobalOptions.wiring` returning the current tree's DTO. It is decoded
strictly on every call; without one, both methods return an error saying so
rather than an empty graph, which would read as "nothing is wired". For the
same DTO, `encodeWiringIntrospection` and `describeWiringIntrospection` produce
the reference host's bytes exactly — the vectors under
`test/fixtures/wiring-introspection/` hold both hosts to it.

The global tracks the live tree + sources (it re-registers on each render), so
a value read after a state change reflects the new state. Its shape is
**DEBUG-only and unstable** (excluded from semver), and it is `undefined` unless
`debug` is set — leave it on `import.meta.env.DEV` and a production build never
registers it. `<FuaranRenderer debug>` loads the surface by dynamic import, so
the global appears once that load resolves, and a page that never sets `debug`
never downloads it. `buildDebugGlobal(tree, sources, options?)` /
`registerDebugGlobal(global)` are exported for hosts that want to wire the
global on their own terms — from the `@fuaran-ui/renderer/debug` subpath, not
the package root:

```ts
import { buildDebugGlobal, registerDebugGlobal } from '@fuaran-ui/renderer/debug';
```

### Policy-gated `apply(op)`

`apply` decodes a canonical `TreeOp` and applies it to the live tree — but only
when the host's policy gate permits, so an in-page mutation obeys the same
default-deny contract as every other dispatch path. Wire it by passing
`onApply` (the host's "re-render with this tree" callback, typically a
`setState`) alongside `debug`; the apply consults `runtime.canDispatch` first:

```tsx
<FuaranRenderer
  tree={tree}
  runtime={runtime}
  debug={import.meta.env.DEV}
  onApply={setTree}
  validate={(candidate) => {
    const r = preEmitValidate(candidate); // @fuaran-ui/ui — optional
    return r.ok ? [] : r.error;
  }}
/>
```

The op may be a **JSON string** (paste it into the console) or a **structured
object** — the same edit, and the host serialises the object canonically rather
than asking the caller to.

`apply` returns a structured envelope, never a silent no-op: `{ ok: true,
status: 'applied', treeRevision }` on success; `{ ok: false, status: 'denied',
denied: true, error }` when the gate refuses (the tree is unchanged);
`'decodeFailed'` (carrying the codec's `DecodeError`) / `'rejected'` (carrying
the diagnostic `code`) for a malformed or inapplicable op; and `'unwired'` when
no `onApply` was supplied (a read-only surface). A host that omits `runtime` (or
its `canDispatch`) allows by default, matching every other dispatch path.

The optional `validate` prop runs the host's tree validator on the **candidate**
tree and folds the edit only when it introduces no defect the tree did not
already carry — a pre-existing defect is not the edit's fault and does not block
it.

### Change subscription

`__fuaran.subscribe(cb)` reports **committed tree changes** and returns an
unsubscribe handle. It pushes — there is nothing to poll — and rapid changes
coalesce into one notification carrying the latest `treeRevision`, because a
change is a staleness signal rather than a change log: re-read what you need.
The subscription lives on a page-wide hub, so it survives the surface rebuild
that every tree change causes.

```js
const off = __fuaran.subscribe(({ treeRevision, cause }) => refresh(treeRevision, cause));
off(); // stop
```

`treeRevision` is **opaque**: compare it for equality to notice a cached read
has gone stale; never parse or order it.

### DevTools relay (`relay`) — off by default

`relay` installs a same-origin `postMessage` endpoint that carries the surface
above across the page/extension boundary, so a browser extension (or any other
same-page script) can inspect — and, where `onApply` is wired, edit — the live
tree. It implements the `relay@1.0` contract (`DEVTOOLS_RELAY.md` in the
specification repository) and is pinned against that contract's fixture family.

```tsx
<FuaranRenderer
  tree={tree}
  debug={import.meta.env.DEV}
  relay={import.meta.env.DEV}
  onApply={setTree}
/>
```

Three properties are deliberate and worth knowing before you enable it:

- **Off by default, and absent rather than inert.** Without `relay`, no listener
  is installed at all, so a probe gets no answer whatsoever. Gate it on the same
  dev flag as `debug`; it is a debugging affordance, not a feature flag.
- **No side door.** Every relayed mutation crosses this host's own decode →
  validate → policy path, in the page. The relay contributes no apply engine, no
  validator, and no policy — a relay client's reach is exactly the set of legal,
  permitted ops, and no message can widen it.
- **Origin discipline.** Messages are accepted only from this same window at this
  same origin, replies are posted at `window.origin` (never `"*"`), and anything
  failing those checks is ignored in silence — a refusal would itself disclose
  that a Fuaran host is present.

`createRelayPeer` / `installRelayPeer` are exported for hosts wiring the peer on
their own terms — from the `@fuaran-ui/renderer/relay` subpath, not the package
root; both are **not opted in unless told to be**. `<FuaranRenderer debug relay>`
loads the peer by dynamic import, so a production bundle does not carry it.

## Math (KaTeX) enhancement

`enhanceMath(root)` is the client-only KaTeX pass over rendered `Math` nodes
and inline `$…$` in markdown. It is published at its own subpath — **not** from
the package root, because it imports `katex` and the root entry would otherwise
put KaTeX in every page's bundle:

```ts
import { enhanceMath } from '@fuaran-ui/renderer/enhance-math';
import 'katex/dist/katex.min.css';

enhanceMath(document.getElementById('app')!);
```

The subpath is React-free, so a server-rendered page can run the pass without
the React renderer.

## Sanitisation

Every string→DOM seam (`href`, `dangerouslySetInnerHTML`, custom attributes)
routes through `@fuaran-ui/renderer/sanitize`. Custom-registered React
components are a host trust boundary — they are expected to do their own
escaping.

Apache-2.0. Part of the `@fuaran-ui/*` package set.
