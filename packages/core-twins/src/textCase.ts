// Upper and lower case from the reference's fixed table, one character to one character: no answer depends on a
// neighbour, a locale or this runtime's Unicode data, so `toUpperCase` and `toLowerCase` are not asked.
//
// `unicode/case-mapping.json` is a byte-for-byte copy of the table the reference released, and `unicode/pin.json`
// beside it gives its checksum. `caseTable.generated.ts` holds the same pairs as runs.

import { LOWER_RUNS, UPPER_RUNS } from './caseTable.generated.js';

/** What is added to each code point, by page: `pages[cp >>> 8][cp & 0xff]`. A page with no letter is shared. */
type Pages = readonly Int32Array[];

const pagesOf = (runs: readonly number[]): Pages => {
  const unmoved = new Int32Array(0x100);
  const pages = new Array<Int32Array>(0x1100).fill(unmoved);
  for (let r = 0; r < runs.length; r += 4) {
    const last = runs[r + 1]!;
    for (let cp = runs[r]!; cp <= last; cp += runs[r + 2]!) {
      if (pages[cp >>> 8] === unmoved) pages[cp >>> 8] = new Int32Array(0x100);
      pages[cp >>> 8]![cp & 0xff] = runs[r + 3]!;
    }
  }
  return pages;
};

/** `s` with each character moved by `pages`, or `s` itself where none moves. A surrogate pair is one character, and
 * half of one is in no page. A letter and the one it maps to are as long as each other in UTF-16. */
const byPages = (pages: Pages, s: string): string => {
  const units = new Array<number>(s.length);
  const basic = pages[0]!;
  let moved = false;
  for (let at = 0; at < s.length; at++) {
    const unit = s.charCodeAt(at);
    if (unit < 0x100) {
      const delta = basic[unit]!;
      if (delta !== 0) moved = true;
      units[at] = unit + delta;
      continue;
    }
    const cp = s.codePointAt(at)!;
    const delta = pages[cp >>> 8]![cp & 0xff]!;
    if (delta !== 0) moved = true;
    if (cp > 0xffff) {
      units[at++] = 0xd800 + ((cp + delta - 0x10000) >> 10);
      units[at] = 0xdc00 + ((cp + delta) & 0x3ff);
    } else units[at] = cp + delta;
  }
  if (!moved) return s;
  // In pieces, for a runtime bounds how many arguments a call takes.
  let out = '';
  for (let at = 0; at < units.length; at += 1024)
    out += String.fromCharCode.apply(
      null,
      units.length <= 1024 ? units : units.slice(at, at + 1024),
    );
  return out;
};

let upperPages: Pages | undefined;
let lowerPages: Pages | undefined;

export const upperText = (s: string): string => byPages((upperPages ??= pagesOf(UPPER_RUNS)), s);

export const lowerText = (s: string): string => byPages((lowerPages ??= pagesOf(LOWER_RUNS)), s);
