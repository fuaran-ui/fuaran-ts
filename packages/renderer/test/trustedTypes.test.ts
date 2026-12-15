// ============================================================================
//  Phase 1546 - the `fuaran-renderer` Trusted Types policy.
//
//  The TypeScript twin of the F# tier's `TrustedTypesTests`, pinning the same
//  three claims for the same reasons.
//
//   1. EVERY raw-HTML sink in `@fuaran-ui/renderer` and `@fuaran-ui/react` mints
//      through the policy. The oracle is the source itself rather than a list
//      kept beside it, so a sink added tomorrow is red on the commit that adds
//      it. The react package holds no sink of its own today, and that is
//      asserted rather than assumed: one appearing there is exactly the case a
//      list would miss.
//
//   2. The policy's floor is INVARIANT over the renderer's own payloads. The
//      floor is `sanitizeMarkdownHtml`, written for markdown and now running over
//      drawing SVG and MathML too, on every host whether or not the browser
//      enforces Trusted Types. That uniformity is what keeps a server-rendered
//      document and the client hydration over it byte-identical, and it only
//      holds while the floor finds nothing to remove in those payloads.
//
//   3. The floor still refuses what it always refused, including at the
//      tag-name boundary the same change narrowed: `<metadata>` is not `<meta>`.
// ============================================================================

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import type { DrawingSpec, TextSource } from '@fuaran-ui/schema';

import { emptySources } from '../src/bindings.js';
import { drawingSvg } from '../src/drawingSvg.js';
import { mathMl } from '../src/mathMl.js';
import { toHtml } from '../src/markdown.js';
import {
  TRUSTED_TYPES_POLICY_NAME,
  createHtml,
  resetTrustedTypesPolicyForTests,
  trustedHtml,
} from '../src/trustedTypes.js';

const here = dirname(fileURLToPath(import.meta.url));
const rendererSrc = join(here, '..', 'src');
const reactSrc = join(here, '..', '..', 'react', 'src');

// ─── The seam scan ───────────────────────────────────────────────────────────

interface Sink {
  readonly file: string;
  readonly line: number;
  readonly value: string;
}

const sourceFiles = (root: string): string[] => {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) out.push(full);
    }
  };
  walk(root);
  return out.sort();
};

/** Is this occurrence inside a `//` or ` * ` comment? Both are common here. */
const inComment = (text: string, index: number): boolean => {
  const lineStart = text.lastIndexOf('\n', Math.max(0, index - 1)) + 1;
  const before = text.slice(lineStart, index);
  return before.includes('//') || before.trimStart().startsWith('*');
};

const lineOf = (text: string, index: number): number => text.slice(0, index).split('\n').length;

/** The text after `from`, with separating whitespace removed. */
const valueAfter = (text: string, from: number): string =>
  text.slice(from).replace(/^\s+/, '').slice(0, 60);

/**
 * Every raw-HTML sink in a source tree. Three shapes reach a DOM sink from this
 * renderer: React's prop, whose value sits behind `__html:`, a direct
 * `innerHTML` assignment, and a frame's `srcdoc` property assignment.
 */
const scan = (root: string): Sink[] => {
  const sinks: Sink[] = [];
  for (const path of sourceFiles(root)) {
    const text = readFileSync(path, 'utf8');
    const file = relative(root, path).replace(/\\/g, '/');

    for (const match of text.matchAll(/dangerouslySetInnerHTML/g)) {
      const at = match.index;
      if (inComment(text, at)) continue;
      const html = text.indexOf('__html:', at);
      sinks.push({
        file,
        line: lineOf(text, at),
        value: html < 0 ? '<no __html found>' : valueAfter(text, html + '__html:'.length),
      });
    }

    // An inline-document frame's `srcdoc` property, assigned from a ref: a
    // Trusted Types sink too, since a `srcDoc` React prop cannot carry a minted
    // value (React stringifies it before `setAttribute`).
    for (const match of text.matchAll(/\.(?:innerHTML|srcdoc)\s*=(?!=)/g)) {
      const at = match.index;
      if (inComment(text, at)) continue;
      sinks.push({
        file,
        line: lineOf(text, at),
        value: valueAfter(text, at + match[0].length),
      });
    }
  }
  return sinks;
};

const rendererSinks = scan(rendererSrc);

/**
 * Every `srcDoc` React prop in a source tree, in JSX (`srcDoc=`) or in a props
 * object (`srcDoc:`). On the client React stringifies the value before
 * `setAttribute`, so it reaches the sink as a plain string whatever was minted.
 */
const srcDocProps = (root: string): Sink[] => {
  const props: Sink[] = [];
  for (const path of sourceFiles(root)) {
    const text = readFileSync(path, 'utf8');
    const file = relative(root, path).replace(/\\/g, '/');
    for (const match of text.matchAll(/\bsrcDoc\s*[=:]/g)) {
      const at = match.index;
      if (inComment(text, at)) continue;
      const lineStart = text.lastIndexOf('\n', at) + 1;
      const lineEnd = text.indexOf('\n', at);
      props.push({
        file,
        line: lineOf(text, at),
        value: text.slice(lineStart, lineEnd < 0 ? undefined : lineEnd).trim(),
      });
    }
  }
  return props;
};
const reactSinks = scan(reactSrc);

const describeSink = (s: Sink): string => `${s.file}:${s.line} -> ${s.value}`;

// ─── Payload fixtures, built from the real emitters ──────────────────────────

const literal = (value: string): TextSource => ({ kind: 'Literal', value });

/** Hostile strings in every author-supplied slot, so the escaping is exercised. */
const hostileDrawing: DrawingSpec = {
  viewBox: { minX: 0.0, minY: 0.0, width: 200.0, height: 100.0 },
  shapes: [],
  style: {},
  handles: [],
  title: literal('Revenue & "growth" <script>alert(1)</script>'),
  description: literal("<meta http-equiv=refresh> and <link rel=stylesheet> '"),
};

const drawingPayload = drawingSvg(emptySources, hostileDrawing);

const mathPayload = mathMl('x^2 + y_1', 'Block');

const markdownPayload = toHtml(
  '# Heading <script>alert(1)</script>\n\nA [link](https://example.com) and `code` and one & another.\n\n- one\n- two\n',
);

// ─── Tests ───────────────────────────────────────────────────────────────────

describe('Phase 1546 - every raw-HTML sink mints through the policy', () => {
  it('finds the sinks it is meant to govern', () => {
    // Non-vacuity. A scan that matched nothing would satisfy every assertion
    // below while proving nothing at all.
    expect(rendererSinks.length).toBeGreaterThanOrEqual(6);
    const files = [...new Set(rendererSinks.map((s) => s.file))];
    expect(files).toContain('render/Display.tsx');
    expect(files).toContain('render/Visualisation.tsx');
    expect(files).toContain('enhanceMath.ts');
  });

  it('routes every renderer sink through trustedHtml', () => {
    const unrouted = rendererSinks.filter((s) => !s.value.startsWith('trustedHtml('));
    expect(unrouted.map(describeSink)).toEqual([]);
  });

  it("assigns an inline-document frame's srcdoc as a minted property, never a client React prop", () => {
    // The property assignment is in the inventory, so the routing check above
    // governs it.
    expect(rendererSinks.map(describeSink)).toContainEqual(
      expect.stringMatching(/^render\/Display\.tsx:\d+ -> trustedHtml\(document\)/),
    );
    // The one admitted `srcDoc` prop is the server pass's, where there is no DOM
    // sink; every other spelling would reach `setAttribute` on the client.
    const props = srcDocProps(rendererSrc);
    expect(props.length).toBeGreaterThanOrEqual(1);
    expect(
      props.filter((p) => !p.value.startsWith('{...(serverPass ? { srcDoc:')).map(describeSink),
    ).toEqual([]);
    expect(srcDocProps(reactSrc).map(describeSink)).toEqual([]);
  });

  it('leaves the react adapter with no raw-HTML sink of its own', () => {
    // The react package renders through @fuaran-ui/renderer and holds no sink.
    // Asserted rather than assumed: a sink appearing here would otherwise be the
    // one place the seam discipline had no reader.
    expect(reactSinks.map(describeSink)).toEqual([]);
  });
});

describe('Phase 1546 - the floor is invariant over the renderer own payloads', () => {
  it('leaves rendered markdown unchanged', () => {
    expect(createHtml(markdownPayload)).toBe(markdownPayload);
  });

  it('leaves drawing SVG unchanged', () => {
    expect(createHtml(drawingPayload)).toBe(drawingPayload);
  });

  it('leaves MathML unchanged', () => {
    expect(mathPayload).not.toBeNull();
    expect(createHtml(mathPayload as string)).toBe(mathPayload);
  });

  it('the markdown fixture really does exercise the escaping upstream', () => {
    // Non-vacuity for the markdown case: the floor rests on the GFM renderer
    // escaping raw HTML by construction, so the fixture must prove it did.
    expect(markdownPayload).not.toContain('<script');
    expect(markdownPayload).toContain('&lt;script');
  });
});

describe('Phase 1546 - the floor still refuses what it always refused', () => {
  it('strips a script element', () => {
    const clean = createHtml('<p>ok</p><script>alert(1)</script>');
    expect(clean).not.toContain('<script');
    expect(clean).toContain('<p>ok</p>');
  });

  it('strips a meta refresh', () => {
    const clean = createHtml('<meta http-equiv="refresh" content="0;url=//evil"><p>ok</p>');
    expect(clean).not.toContain('<meta ');
    expect(clean).toContain('<p>ok</p>');
  });

  it('strips an inline event handler', () => {
    expect(createHtml('<a href="#" onclick="alert(1)">x</a>')).not.toContain('onclick');
  });

  it('neutralises a javascript: URL', () => {
    const clean = createHtml('<a href="JaVaScRiPt:alert(1)">x</a>');
    expect(clean.toLowerCase()).not.toContain('javascript:');
    expect(clean).toContain('about:blank');
  });
});

describe('Phase 1546 - a dangerous element name matches only at a tag-name boundary', () => {
  it('leaves an SVG metadata element intact', () => {
    // `<metadata>` is not `<meta>`. Before Phase 1546 the sweep stripped its
    // opening tag, which mattered the moment this floor started running over SVG.
    const svg = '<svg><metadata data-fuaran-provenance="v1">{"a":1}</metadata><rect /></svg>';
    expect(createHtml(svg)).toBe(svg);
  });

  it('leaves an SVG linearGradient element intact', () => {
    const svg = '<svg><defs><linearGradient id="g"><stop /></linearGradient></defs></svg>';
    expect(createHtml(svg)).toBe(svg);
  });

  it('admits no real dangerous element', () => {
    // The go-red half: each spelling below IS the element, so each must still be
    // refused. A boundary rule that let any through would be a weakening.
    for (const payload of [
      '<meta http-equiv=refresh>',
      '<meta/>',
      '<link rel=stylesheet href=evil>',
      '<script>x</script>',
      '<script\n>x</script>',
      '<iframe src=evil></iframe>',
    ]) {
      const clean = createHtml(payload);
      expect(clean).not.toContain('<meta');
      expect(clean).not.toContain('<link');
      expect(clean).not.toContain('<script');
      expect(clean).not.toContain('<iframe');
    }
  });

  it('still strips a truncated open tag at end of input', () => {
    expect(createHtml('<p>ok</p><script')).not.toContain('<script');
  });
});

describe('Phase 1546 - the policy handle', () => {
  const factoryHolder = globalThis as { trustedTypes?: unknown };

  it('names the policy a host pins in its trusted-types directive', () => {
    expect(TRUSTED_TYPES_POLICY_NAME).toBe('fuaran-renderer');
  });

  it('falls back to the floor alone where the API is absent', () => {
    resetTrustedTypesPolicyForTests();
    delete factoryHolder.trustedTypes;
    expect(trustedHtml(drawingPayload)).toBe(createHtml(drawingPayload));
  });

  it('mints through the policy where the API is present', () => {
    const minted: string[] = [];
    const names: string[] = [];
    factoryHolder.trustedTypes = {
      createPolicy: (name: string, rules: { createHTML(input: string): string }) => {
        names.push(name);
        return {
          createHTML: (input: string) => {
            minted.push(input);
            return rules.createHTML(input);
          },
        };
      },
    };
    try {
      resetTrustedTypesPolicyForTests();
      const out = trustedHtml('<p>ok</p><script>alert(1)</script>');

      expect(names).toEqual([TRUSTED_TYPES_POLICY_NAME]);
      expect(minted).toEqual(['<p>ok</p><script>alert(1)</script>']);
      // The policy's own rule is what sanitised it, not a second call beside it.
      expect(out).not.toContain('<script');

      // The handle is memoised: a repeat createPolicy under the same name throws
      // unless the host allows duplicates, so calling twice must not create twice.
      trustedHtml('<p>again</p>');
      expect(names).toEqual([TRUSTED_TYPES_POLICY_NAME]);
    } finally {
      delete factoryHolder.trustedTypes;
      resetTrustedTypesPolicyForTests();
    }
  });

  it('falls back to the floor when the host directive does not name the policy', () => {
    factoryHolder.trustedTypes = {
      createPolicy: () => {
        throw new TypeError('refused by the trusted-types directive');
      },
    };
    try {
      resetTrustedTypesPolicyForTests();
      const out = trustedHtml('<p>ok</p><script>alert(1)</script>');
      expect(out).not.toContain('<script');
      expect(out).toContain('<p>ok</p>');
    } finally {
      delete factoryHolder.trustedTypes;
      resetTrustedTypesPolicyForTests();
    }
  });
});

describe('Phase 2804 - the handler strip reads attribute NAMES, never attribute values or text', () => {
  // The floor used to strip any whitespace-led `on<letter>` run anywhere inside a
  // `<...>` interior, so a chart series named "online" lost its name from the
  // SVG's accessible summary: ` online` inside `aria-label="..."` read as a
  // boolean `online` attribute and was deleted.
  const survivors = ['online', 'Ontario', 'on sale', 'Users online', 'series: once, only, onto'];

  for (const label of survivors) {
    it(`keeps "${label}" inside an aria-label, a title attribute and element text`, () => {
      const svg =
        `<svg role="img" aria-label="Weekly users: ${label}">` +
        `<title>Chart of ${label}</title>` +
        `<g data-series='by ${label}'><text x="1"> ${label}</text></g></svg>`;
      expect(createHtml(svg)).toBe(svg);
    });
  }

  it('keeps on-text in a value that also holds a > character', () => {
    const svg = '<svg aria-label="a > b online"><rect /></svg>';
    expect(createHtml(svg)).toBe(svg);
  });

  it('keeps text that merely follows a < which opens no tag', () => {
    const html = '<p>1 <2 online</p>';
    expect(createHtml(html)).toBe(html);
  });

  it('still removes every event-handler attribute NAME, in any case and spacing', () => {
    const cases: ReadonlyArray<readonly [string, string]> = [
      ['<svg onload=alert(1)><rect /></svg>', '<svg><rect /></svg>'],
      ['<g ONCLICK="alert(1)">x</g>', '<g>x</g>'],
      ['<g OnMouseOver = \'alert(1)\' class="c">x</g>', '<g class="c">x</g>'],
      ['<svg onload>x</svg>', '<svg>x</svg>'],
      ['<svg/onload=alert(1)>x</svg>', '<svg>x</svg>'],
      ['<a href="#"onclick="alert(1)">x</a>', '<a href="#">x</a>'],
      ['<a onclick="alert(1)"href="#">x</a>', '<a href="#">x</a>'],
      ['<svg aria-label="online" onload="alert(1)" />', '<svg aria-label="online" />'],
      ['<img src=x\nonerror\n=\nalert(1)>', '<img src=x>'],
      ['<svg onload=alert(1) onfocus=alert(2) id=k>', '<svg id=k>'],
    ];
    for (const [input, expected] of cases) {
      expect(createHtml(input)).toBe(expected);
    }
  });

  it('a quoted value cannot hide a real tag from the strip', () => {
    // A value that runs into a `<` is not trusted to be a value: whatever the
    // browser would parse as a tag after it is scanned as a tag.
    for (const payload of [
      '<a title="<img onerror=alert(1)>">x</a>',
      '<textarea><a title="</textarea><img onerror=alert(1)>">',
      '<!-- <a title=" --><img onerror=alert(1)>"',
      '<a title="never closed <svg onload=alert(1)>',
    ]) {
      expect(createHtml(payload).toLowerCase()).not.toContain('onerror');
      expect(createHtml(payload).toLowerCase()).not.toContain('onload');
    }
  });
});
