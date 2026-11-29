// ============================================================================
//  Phase 2881 — the corpus `kept-member` family and the apply half of
//  `diff/keptMember` (WIRE_FORMAT.md §15.8; the ruling of 2026-11-28, D45).
//
//  A member an object's shape does not declare is KEPT on re-encode, at its
//  ordinal place, canonically; a member whose value holds a null is dropped.
//  Every section of `kept-member/kept-member-vectors.json` is run here, through
//  this host's own entry points:
//
//   - decode:   `decodeNode` then `encodeNode` reproduces `canonical`;
//   - ops:      `decodeOpKept` then `encodeOpKept` reproduces `canonical` (an
//               op's own kept members ride in its `KeptOp`, D46.2);
//   - apply:    the tree decoded, the op decoded kept, `applyKept`, and the
//               result re-encoded (or the refusal code);
//   - policy:   `decodeNode` under the named §23 policy — a kept member holding
//               a `$type` object is refused at the member's path under a
//               narrower policy, and kept under admit-all;
//   - reject:   the enumerated refusals stay refusals;
//   - validate: the pre-emit validator reports FUARAN175 once per kept member,
//               naming its node and its `$`-rooted path, and nothing on a tree
//               with none.
//
//  `diff/keptMember` is declared notApplicable on this host (it ships no
//  structural tree diff, the ground `diff/treeDiff` is declared on), so its
//  `Diff(before, after) == ops` half has no subject here. Its other half —
//  `Apply(ops, before) == after` — is this host's apply engine, and it runs.
//
//  Both families are self-enumerated (§27.7), outside the bundled snapshot, so
//  they are read from the workspace corpus.
// ============================================================================

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  applyKept,
  decodeNode,
  decodeOp,
  decodeOpKept,
  encodeNode,
  encodeOpKept,
  keptOp,
} from '@fuaran-ui/ops';
import {
  CLOSED_PROFILE,
  admitAll,
  pathExtends,
  type DecodePolicy,
  type Node,
} from '@fuaran-ui/schema';
import { fuaranCodeOf, preEmitValidate, type PreEmitDefect } from '@fuaran-ui/ui';
import { describe, expect, it } from 'vitest';

import { wireCorpusRoot } from '../../../dev-scripts/corpus-root.mjs';

interface RoundTrip {
  readonly id: string;
  readonly input: string;
  readonly canonical: string;
}

interface ApplyVector {
  readonly id: string;
  readonly tree: string;
  readonly op: string;
  readonly expected: { readonly verdict: string; readonly code?: string; readonly tree?: string };
}

interface PolicyVector {
  readonly id: string;
  readonly policy: string;
  readonly input: string;
  readonly outcome: 'refuse' | 'admit';
  readonly expectedErrorCode?: string;
  readonly expectedPath?: string;
  readonly canonical?: string;
}

interface RejectVector {
  readonly id: string;
  readonly document: string;
  readonly decoder?: string;
  readonly expectedErrorCode: string;
  readonly expectedPath: string;
}

interface ValidateVector {
  readonly id: string;
  readonly input: string;
  readonly expected: readonly {
    readonly severity: string;
    readonly nodeId: string;
    readonly path: string;
  }[];
}

interface KeptMemberFamily {
  readonly decode: readonly RoundTrip[];
  readonly ops: readonly RoundTrip[];
  readonly apply: readonly ApplyVector[];
  readonly policy: readonly PolicyVector[];
  readonly reject: readonly RejectVector[];
  readonly validate: readonly ValidateVector[];
}

interface DiffGolden {
  readonly id: string;
  readonly before: unknown;
  readonly after: unknown;
  readonly ops: readonly unknown[];
}

const corpus = wireCorpusRoot();
const familyDir = join(corpus, 'kept-member');
const family = JSON.parse(
  readFileSync(join(familyDir, 'kept-member-vectors.json'), 'utf8'),
) as KeptMemberFamily;
const diffGoldens = (
  JSON.parse(readFileSync(join(corpus, 'diff', 'kept-member-goldens.json'), 'utf8')) as {
    readonly goldens: readonly DiffGolden[];
  }
).goldens;

/** The §23 policies the vectors name, by their declared identity. */
const POLICIES: Readonly<Record<string, DecodePolicy>> = {
  'admit-all': admitAll,
  'closed-no-escape-hatches': CLOSED_PROFILE,
};

const decodeTree = (id: string, wire: string): Node<unknown> => {
  const r = decodeNode(wire);
  if (!r.ok) throw new Error(`${id}: the tree did not decode — ${JSON.stringify(r.error)}`);
  return r.value;
};

describe('kept-member — decode round trips (WIRE_FORMAT 15.8)', () => {
  it('the section is present', () => expect(family.decode.length).toBeGreaterThan(0));
  it.each(family.decode.map((v) => [v.id, v] as const))('%s', (_id, v) => {
    expect(encodeNode(decodeTree(v.id, v.input))).toBe(v.canonical);
  });
});

describe('kept-member — op round trips (a decoded op keeps its own members)', () => {
  it('the section is present', () => expect(family.ops.length).toBeGreaterThan(0));
  it.each(family.ops.map((v) => [v.id, v] as const))('%s', (_id, v) => {
    const r = decodeOpKept(v.input);
    expect(r.ok, JSON.stringify(r)).toBe(true);
    if (!r.ok) return;
    expect(encodeOpKept(r.value)).toBe(v.canonical);
  });
});

describe('kept-member — apply (no op names a kept member; D45 q4)', () => {
  it('the section is present', () => expect(family.apply.length).toBeGreaterThan(0));
  it.each(family.apply.map((v) => [v.id, v] as const))('%s', (_id, v) => {
    const tree = decodeTree(v.id, v.tree);
    const op = decodeOpKept(v.op);
    expect(op.ok, JSON.stringify(op)).toBe(true);
    if (!op.ok) return;
    const r = applyKept(tree, op.value);
    if (v.expected.verdict === 'reject') {
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe(v.expected.code);
      return;
    }
    expect(r.ok, JSON.stringify(r)).toBe(true);
    if (r.ok) expect(encodeNode(r.value.newTree)).toBe(v.expected.tree);
  });
});

describe('kept-member — the §23 policy refusal', () => {
  it('the section is present', () => expect(family.policy.length).toBeGreaterThan(0));
  it.each(family.policy.map((v) => [v.id, v] as const))('%s', (_id, v) => {
    const policy = POLICIES[v.policy];
    expect(policy, `no policy named ${v.policy} on this host`).toBeDefined();
    const r = decodeNode(v.input, policy);
    if (v.outcome === 'refuse') {
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.error.code).toBe(v.expectedErrorCode);
      expect(r.error.path).toBe(v.expectedPath);
      // Attributable (§23.4): the refusal names the policy that refused.
      expect(r.error.message).toContain(policy!.identity);
      return;
    }
    expect(r.ok, JSON.stringify(r)).toBe(true);
    if (r.ok) expect(encodeNode(r.value)).toBe(v.canonical);
  });
});

describe('kept-member — the enumerated refusals stay refusals', () => {
  it('the section is present', () => expect(family.reject.length).toBeGreaterThan(0));
  it.each(family.reject.map((v) => [v.id, v] as const))('%s', (_id, v) => {
    const doc = readFileSync(join(familyDir, v.document), 'utf8');
    const r = v.decoder === 'op' ? decodeOp(doc) : decodeNode(doc);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.code).toBe(v.expectedErrorCode);
    expect(pathExtends(r.error.path, v.expectedPath), `${r.error.path}`).toBe(true);
  });
});

describe('kept-member — FUARAN175, one warning per kept member', () => {
  const keptFindings = (d: readonly PreEmitDefect[]) =>
    d.flatMap((x) => (x.code === 'KEPT_MEMBER' ? [x] : []));

  it('the section is present', () => expect(family.validate.length).toBeGreaterThan(0));
  it.each(family.validate.map((v) => [v.id, v] as const))('%s', (_id, v) => {
    const r = preEmitValidate(decodeTree(v.id, v.input));
    const found = keptFindings(r.ok ? [] : r.error);
    for (const f of found) expect(fuaranCodeOf(f)).toBe('FUARAN175');
    // This host's finding carries no severity member; FUARAN175 is a warning
    // in the vocabulary, and every expected entry says so.
    for (const e of v.expected) expect(e.severity).toBe('Warning');
    const key = (x: { readonly nodeId: string; readonly path: string }) => `${x.nodeId} ${x.path}`;
    expect(found.map(key).sort()).toEqual(v.expected.map(key).sort());
  });
});

describe('diff/keptMember — Apply(ops, before) == after (the diff half is notApplicable here)', () => {
  it('the family is present', () => expect(diffGoldens.length).toBeGreaterThan(0));
  it.each(diffGoldens.map((g) => [g.id, g] as const))('%s', (_id, g) => {
    let tree = decodeTree(g.id, JSON.stringify(g.before));
    const after = encodeNode(decodeTree(g.id, JSON.stringify(g.after)));
    for (const raw of g.ops) {
      const op = decodeOpKept(JSON.stringify(raw));
      expect(op.ok, JSON.stringify(op)).toBe(true);
      if (!op.ok) return;
      const r = applyKept(tree, op.value);
      expect(r.ok, JSON.stringify(r)).toBe(true);
      if (!r.ok) return;
      tree = r.value.newTree;
    }
    expect(encodeNode(tree)).toBe(after);
    // The ops re-encode to the golden's bytes, kept members included.
    for (const raw of g.ops) {
      const op = decodeOpKept(JSON.stringify(raw));
      if (op.ok) expect(JSON.parse(encodeOpKept(op.value))).toEqual(raw);
    }
  });

  it('an op carried without a slot applies as a plain op', () => {
    const tree = decodeTree('plain', '{"id":"a","kind":{"$type":"Heading","level":2,"text":"Hi"}}');
    const op = decodeOp('{"$type":"RemoveNode","target":"a"}');
    expect(op.ok).toBe(true);
    if (op.ok) expect(applyKept(tree, keptOp(op.value)).ok).toBe(false);
  });
});
