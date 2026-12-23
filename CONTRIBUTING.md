# Contributing to fuaran-ts

`fuaran-ts` is the TypeScript reference implementation of the Fuaran UI language contract. It is a
conformant host of the same canonical wire format as the F#
[`fuaran-dotnet`](https://github.com/fuaran-ui/fuaran-dotnet) tier, and ships the `@fuaran-ui/*` npm-scoped
package set. Contributions are welcome under the repository licence (Apache-2.0).

## Wire-format conformance

The canonical Fuaran UI wire format is specified language-neutrally in the
[`fuaran-specification`](https://github.com/fuaran-ui/fuaran-specification) repository
(`WIRE_FORMAT.md` + `schema.json` + the executable conformance corpus). Every change to
`@fuaran-ui/schema` / `@fuaran-ui/ops` that touches the wire form is subject to the forward-coupling
rule (`WIRE_FORMAT.md` §11): the specification, the schema, the corpus, and every conformant host's
encoder/decoder move together — a wire-shape change here lands only alongside the matching
specification and corpus change.

### Running the conformance tests locally

The corpus-parity tests read the fixture corpus from a directory named `wire-format-fixtures`
**next to** this repository's checkout:

```sh
git clone https://github.com/fuaran-ui/fuaran-ui-specification wire-format-fixtures
git clone https://github.com/fuaran-ui/fuaran-ts
cd fuaran-ts && pnpm install && pnpm test
```

Without the corpus checkout, the corpus-driven suites (`@fuaran-ui/ops`, `@fuaran-ui/conformance`,
and the function-registry goldens) fail with a missing-file error; everything else runs standalone.

### A second corpus, for a second specification

`@fuaran-ui/spec-hash` (workspace-internal, not published) implements the
`canonical-json-sha256-v1` minting canonicalisation and certifies against the **model-execution wire
specification**'s corpus, resolved the same way — a directory named `fuaran-model-execution-spec`
next to this checkout. That specification's repository is **public**
(`Fuaran-Core/fuaran-model-execution-spec`), so the clone needs no credentials.

```sh
git clone https://github.com/Fuaran-Core/fuaran-model-execution-spec
```

As above, absence is a **loud failure naming the checkout**, never a skip — a conformance gate that
quietly does nothing leaves the build green, and everybody reads that as agreement.

## The Core-twin boundary

Some subsystems this host needs are twins of the `Fuaran.Core` reference: the DataFrame /
`Transform` evaluator with list-parameter substitution (and the canonical float layout it renders
with), the capability runtime (`invocationKey`, `validateArgs`, the typed registry), the function
registry (`findBySignature`), and the op-stream actor encoding. They live together in
`packages/core-twins` (`@fuaran-ui/core-twins`), a workspace-internal package that mirrors
`Fuaran.Core` and is **never published**. `@fuaran-ui/ops`, `@fuaran-ui/ui` and
`@fuaran-ui/op-stream` re-export the twins under the names they always exported, and bundle the code
into their own `dist`, so no public import path changes.

The boundary is held by a test, not a convention: `packages/core-twins/test/boundary.test.ts` fails if
anything in `packages/core-twins/src` imports from another `@fuaran-ui/*` package. The one admitted
edge is an erased `import type` of a pinned list of `@fuaran-ui/schema` types. The same suite fails if
a published package's built `dist` references the private package. A change to Core semantics
belongs in `packages/core-twins`, and a twin that needs a new host type extends the pinned list on
purpose.

The wire codecs and the wire-versioning envelope stay in `@fuaran-ui/ops`: in this host they share
the UI decode-error vocabulary and the wire resource limits, so they are not domain-free.

## Tooling

- **Node**: `>=22` (see `engines` in `package.json`).
- **pnpm**: `>=9` (the lockfile + workspaces protocol assumes this).
- **Prettier**: configured at the repo root via `.prettierrc`; `pnpm format` formats every tracked file; `pnpm format:check` is the CI gate.
- **TypeScript**: strict mode + `noUncheckedIndexedAccess` + `exactOptionalPropertyTypes` + `verbatimModuleSyntax` (see `tsconfig.base.json`). Per-package `tsconfig.json` files extend this base.
  `pnpm typecheck` is a CI gate alongside `pnpm format:check`, and it is the only one that covers the
  test trees and `samples/`: a package's `build` compiles `src/` alone, Vitest transpiles without
  checking types, and no gate builds the samples, so a type error in either is invisible to the rest.
  Run it after `pnpm build` — the workspace links resolve a sibling package through its `dist/` types.

## Licence

Apache 2.0. See [LICENSE](LICENSE). The Diametrical Ltd copyright header at the top of `LICENSE`
mirrors the attribution recorded in the F# `fuaran` tier.
