# @fuaran-ui/renderer-server

Server-HTML renderer for the [Fuaran UI](https://github.com/fuaran-ui/fuaran-ts) typed `Node` tree — the TypeScript twin of the F# `Fuaran.UI.Renderer.Server` tier.

A **pure-string renderer** — no React, no DOM. It walks a typed tree and emits a body-fragment HTML string carrying the reference `fuaran-*` class vocabulary, so a non-React Node/edge server can render Fuaran chrome end-to-end for a fast first paint, a crawlable / no-JavaScript page, and an isomorphic-hydration handoff to `@fuaran-ui/renderer` on the client. The emitted class + node-id vocabulary is **parity-locked** to both the React client renderer and the F# reference renderer (see `test/parity.test.tsx`).

## Install

```sh
npm install @fuaran-ui/renderer-server
```

`@fuaran-ui/schema`, `@fuaran-ui/ops`, and `@fuaran-ui/renderer` are peer dependencies (the latter solely for its React-free `/sanitize`, `/egress`, `/markdown`, `/bindings`, `/classNames`, `/accessibility`, and `/treeModel` subpaths + the packaged reference CSS). `react` / `react-dom` are **not** required at runtime (verified by `test/reactAbsent.test.ts` over both built bundles), and this package has **no runtime dependencies of its own** — markdown renders through the same deterministic renderer the client uses, so the server and the client cannot disagree about a markdown body.

`@fuaran-ui/charts` is an **optional** peer. A host that renders `Chart` or `Sparkline` pictures installs it and registers it once with `registerCharts` from `@fuaran-ui/renderer/treeModel` (or `@fuaran-ui/renderer` on a React host — both entries share the same registration slot); without it, both kinds render their placeholder elements below. Upgrading from an earlier version: see [`docs/migrations/2434-charts-registration.md`](../../docs/migrations/2434-charts-registration.md).

## Server semantics

Mirroring the F# SSR precedent — render the tree inert, never blank:

- **Interactivity renders inert.** A `Button` is a real `<button>`, dead until hydration; no event handlers are emitted.
- **A `Link` is a real, sanitised `<a href>`** — the crawlable, no-JavaScript navigation path.
- **Bindings resolve server-side.** `Static` bindings resolve to their value; `Query` / `Filter` / `Selection` / … resolve from host-supplied `sources` or fall back to the loading slot / em-dash placeholder.
- **Client-library visualisations render a deterministic placeholder** (`Chart` / `Map`), never a blank; `Table` / `Grid` render structural HTML.
- **A `Sparkline` renders REAL GEOMETRY, not a placeholder**, once charts is registered, from the same `@fuaran-ui/charts` lowering and `drawingSvg` builder the client renderer calls — so the two tiers emit identical bytes by construction, and the picture is pinned cross-host by the shared `sparkline-lowering/*` goldens. An unresolved or empty series, or one rendered with no charts registered, keeps the em-dash element (`fuaran-sparkline-empty`): a readable, deterministic stand-in rather than a blank.
- **`Custom` renders the inert labelled placeholder** the client emits when no renderer is registered.

## Usage

```ts
import { renderToHtml } from '@fuaran-ui/renderer-server';
import { decodeNode } from '@fuaran-ui/ops';

const decoded = decodeNode(wireJson);
if (!decoded.ok) throw new Error('bad tree');

const bodyFragment = renderToHtml(decoded.value, {
  sources: { queryResults: { totalRevenue: 42 } },
});

// The host owns the document shell + the <link> to the packaged reference CSS:
const page = `<!doctype html><html><head>
  <link rel="stylesheet" href="/fuaran.css">
</head><body><div id="app">${bodyFragment}</div></body></html>`;
```

Serve the packaged reference stylesheet from `@fuaran-ui/renderer/css` (the same artefact the client renderer ships), so the server-rendered fragment and the hydrated client render byte-for-byte identical chrome.

## Hydration

Because the emitted class names + `data-fuaran-node-id` attributes match what `@fuaran-ui/renderer` produces, a server-rendered fragment can be handed to the client renderer's `hydrate` / `hydrateEmbedded` entry points (`@fuaran-ui/renderer`) — the React reconciler attaches in place rather than re-rendering.

## Strict CSP — a nonce instead of `'unsafe-inline'`

Seven slots carry a genuinely continuous value (a grid track list, a masonry column count, a flex gap, a split-pane weight, a scroll-area ceiling, a progress width, a grid cell's progress fill), and this renderer has always emitted them as an inline `style` attribute — so a host has had to allow `style-src 'unsafe-inline'`, which is the remaining CSS exfiltration channel under a policy that otherwise forbids everything.

Pass a nonce and it emits none:

```ts
import { renderToHtml, strictCsp, styleSrcDirective } from '@fuaran-ui/renderer-server';

const nonce = crypto.randomUUID(); // your own, minted per response
const body = renderToHtml(tree, { csp: strictCsp(nonce) });

res.setHeader('Content-Security-Policy', `default-src 'self'; ${styleSrcDirective(nonce)}`);
// → style-src 'self' 'nonce-…' — no 'unsafe-inline'
```

The returned string leads with one `<style nonce="…">` element carrying every rule the walk generated, under class names derived from the node id, the slot and the declarations themselves — so two renders of one tree are byte-identical, and the names are the same ones the F# reference renderer derives for the same tree. Omit `csp` (or pass `permissiveCsp`) and the output is exactly what it has always been, byte for byte. A tree with no continuous value generates no element at all.

Nothing here mints a nonce: the host does, because a nonce the document could derive is a nonce an attacker can derive.

## Parity

The package carries a render-parity corpus (the rendering analogue of the wire-format corpus). Over the whole node fixture set it asserts the server renderer emits the **same `fuaran-*` class set and `data-fuaran-node-id` set** as the React client renderer, and that every emitted class is in the **F# reference renderer's vocabulary**. A drift in either direction is a build failure. The `StyleObservation` /class shapes are declared stable in [`STABILITY.md`](../../STABILITY.md).

Apache-2.0.
