#!/usr/bin/env node
// Writes `packages/core-twins/src/caseTable.generated.ts` from the copy of the reference's case table in
// `packages/core-twins/src/unicode/` (Phase 3269). The evaluator is bundled for the browser, so it carries the
// table as runs, a small part of its size, rather than the copy itself.
//
//   node dev-scripts/generate-case-table.mjs
//
// `packages/core-twins/test/textCase.test.ts` holds the runs to the copy, pair for pair, and the copy to the
// checksum of the released table. The copy is never written or edited by hand: take the released file.

import { readFileSync, writeFileSync } from 'node:fs';

const src = new URL('../packages/core-twins/src/', import.meta.url);
const table = JSON.parse(readFileSync(new URL('unicode/case-mapping.json', src), 'utf8'));

/** The pairs as runs: neighbouring pairs `step` (one or two) apart that move by the same distance. */
const runsOf = (pairs) => {
  const runs = [];
  for (let at = 0; at < pairs.length; ) {
    const [first, to] = pairs[at];
    const held = (step) => {
      let n = 1;
      while (pairs[at + n]?.[0] === first + step * n && pairs[at + n][1] === to + step * n) n++;
      return n;
    };
    const step = held(2) > held(1) ? 2 : 1;
    const n = held(step);
    runs.push([first, first + step * (n - 1), step, to - first]);
    at += n;
  }
  return runs;
};

const constant = (name, pairs) =>
  `export const ${name}: readonly number[] = [\n${runsOf(pairs)
    .map((run) => `  ${run.join(', ')},\n`)
    .join('')}];\n`;

writeFileSync(
  new URL('caseTable.generated.ts', src),
  `// Generated from unicode/case-mapping.json by dev-scripts/generate-case-table.mjs: do not edit.
// Made from Unicode data; see NOTICE. Four numbers a run, \`first, last, step, delta\`: every \`step\`th code point
// from \`first\` to \`last\` maps to the one \`delta\` away.

${constant('UPPER_RUNS', table.upper)}
${constant('LOWER_RUNS', table.lower)}`,
);
