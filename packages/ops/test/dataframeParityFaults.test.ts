// ============================================================================
//  The evaluator faults fuaran-core#623 corrected in the reference, held to the
//  reference's own answers (fuaran#3232, fuaran#3233), the overflowing
//  aggregates it answers or refuses (fuaran#3265), the casts to int, float,
//  date and timestamp (fuaran#3266), the date text dateDiffDays and datePart
//  read (fuaran#3267), and the parts datePart refuses, the cuts substr refuses
//  and the units length counts (fuaran#3268), the order of text, by UTF-16 unit
//  (fuaran#3278), and the cast of an instant to a timestamp unit (fuaran#3294).
//
//  This host does not yet run the authored `laws/dataframeParity` family as a
//  whole (the conformance package's capability manifest names it pending). The
//  vectors below carry the corrected behaviour this host's evaluator now
//  shares with the reference — `round` reads the fraction exactly, a rolling
//  mean whose window total left the float range is summed again at a quarter,
//  `abs` of the least int32 is refused, `stddev` over very small values is
//  computed at a power of two, a total, a mean or a median past its range is
//  answered or refused, a cast reads a text, or refuses it, by the reference's
//  forms, and so does a day difference, a date part or a cut of a text — so they
//  are run here by id, from the corpus copy, and compared byte for byte (a
//  refusal as a refusal).
// ============================================================================

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { decodeDataSource, decodePipelineCore } from '../src/decode.js';
import { encodeDataSource } from '../src/encode.js';
import { evalPipeline } from '../src/dataframe.js';
import { parse } from '../src/parse.js';

import { wireCorpusRoot } from '../../../dev-scripts/corpus-root.mjs';

interface ParityVector {
  readonly id: string;
  readonly input: { readonly source: string; readonly pipeline: string };
  readonly expected: { readonly verdict: string; readonly table?: string };
}

const lawsRoot = join(wireCorpusRoot(), 'laws');
const manifest = JSON.parse(readFileSync(join(lawsRoot, 'manifest.json'), 'utf8')) as {
  readonly families: readonly { readonly id: string; readonly file: string }[];
};
const row = manifest.families.find((f) => f.id === 'dataframeParity');
if (row === undefined) throw new Error('laws/manifest.json declares no dataframeParity family');
const vectors = (
  JSON.parse(readFileSync(join(lawsRoot, row.file), 'utf8')) as {
    readonly vectors: readonly ParityVector[];
  }
).vectors;

const RUN = [
  'apply-round-fraction-exact',
  'window-rollingmean-past-range',
  'apply-abs-least-int32',
  'stddev-small-values',
  'err-groupby-sum-float-past-greatest',
  'err-groupby-sum-float-past-least',
  'groupby-mean-past-range',
  'groupby-median-past-range',
  'err-groupby-sum-int-past-greatest',
  'err-groupby-sum-int-past-least',
  'groupby-sum-int-at-each-end',
  'groupby-sum-int-past-then-back',
  'derive-cast-float-int',
  'err-derive-cast-float-int-past-greatest',
  'err-derive-cast-float-int-past-least',
  'err-derive-cast-float-int-fraction-past-greatest',
  'err-derive-cast-float-int-fraction-past-least',
  'err-derive-cast-float-int-infinity',
  'err-derive-cast-float-int-negative-infinity',
  'err-derive-cast-float-int-nan',
  'derive-cast-decimal-int',
  'err-derive-cast-decimal-int-past-greatest',
  'err-derive-cast-decimal-int-past-least',
  'derive-cast-string-int',
  'err-derive-cast-string-int-past-greatest',
  'err-derive-cast-string-int-past-least',
  'err-derive-cast-string-int-underscore',
  'err-derive-cast-string-int-comma',
  'err-derive-cast-string-int-decimal-point',
  'err-derive-cast-string-int-exponent',
  'err-derive-cast-string-int-empty',
  'err-derive-cast-string-int-sign-alone',
  'err-derive-cast-string-int-space-after-sign',
  'err-derive-cast-string-int-no-break-space',
  'err-derive-cast-string-int-arabic-indic-digit',
  'derive-cast-string-date',
  'err-derive-cast-string-date-no-such-day',
  'err-derive-cast-string-date-unpadded',
  'err-derive-cast-string-date-trailing-space',
  'err-derive-cast-string-date-instant',
  'err-derive-cast-string-date-no-date',
  'derive-cast-string-timestamp',
  'err-derive-cast-string-timestamp-finer',
  'derive-cast-string-timestamp-ms',
  'err-derive-cast-string-timestamp-ms-finer',
  'derive-cast-string-timestamp-us',
  'err-derive-cast-string-timestamp-us-finer',
  'derive-cast-string-timestamp-ns',
  'err-derive-cast-string-timestamp-space-for-t',
  'err-derive-cast-string-timestamp-offset',
  'err-derive-cast-string-timestamp-no-instant',
  'derive-cast-timestamp-date',
  'derive-cast-timestamp-ms-date',
  'derive-cast-timestamp-us-date',
  'derive-cast-timestamp-ns-date',
  'derive-cast-string-float-decimal',
  'derive-cast-string-float-white-space',
  'derive-cast-string-float-nearest',
  'derive-cast-string-float-infinity',
  'derive-cast-string-float-negative-infinity',
  'derive-cast-string-float-nan',
  'err-derive-cast-string-float-underscore',
  'err-derive-cast-string-float-hexadecimal',
  'err-derive-cast-string-float-hexadecimal-float',
  'err-derive-cast-string-float-binary',
  'err-derive-cast-string-float-octal',
  'err-derive-cast-string-float-inf',
  'err-derive-cast-string-float-comma',
  'err-derive-cast-string-float-empty',
  'err-derive-cast-string-float-sign-alone',
  'err-derive-cast-string-float-space-after-sign',
  'err-derive-cast-string-float-exponent-empty',
  'err-derive-cast-string-float-point-alone',
  'err-derive-cast-string-float-no-break-space',
  'err-derive-cast-string-float-arabic-indic-digit',
  'err-derive-cast-string-float-nul-ending',
  'err-derive-cast-string-int-hexadecimal',
  'err-derive-cast-string-int-nul-ending',
  'derive-date-diff-days-date-date',
  'derive-date-diff-days-date-timestamp',
  'derive-date-diff-days-date-string',
  'derive-date-diff-days-timestamp-date',
  'derive-date-diff-days-timestamp-timestamp',
  'derive-date-diff-days-timestamp-string',
  'derive-date-diff-days-string-date',
  'derive-date-diff-days-string-timestamp',
  'derive-date-diff-days-string-string',
  'derive-date-diff-days-timestamp-ms-date',
  'derive-date-diff-days-timestamp-us-date',
  'derive-date-diff-days-timestamp-ns-date',
  'derive-date-diff-days-string-leap-day',
  'derive-date-diff-days-string-longer-than-a-day',
  'derive-date-diff-days-string-ends',
  'derive-date-diff-days-date-ends',
  'err-derive-date-diff-days-first-february-31',
  'err-derive-date-diff-days-second-february-31',
  'err-derive-date-diff-days-first-leap-february-30',
  'err-derive-date-diff-days-second-leap-february-30',
  'err-derive-date-diff-days-first-common-february-29',
  'err-derive-date-diff-days-second-common-february-29',
  'err-derive-date-diff-days-first-month-13',
  'err-derive-date-diff-days-second-month-13',
  'err-derive-date-diff-days-first-month-0',
  'err-derive-date-diff-days-second-month-0',
  'err-derive-date-diff-days-first-day-0',
  'err-derive-date-diff-days-second-day-0',
  'err-derive-date-diff-days-first-day-32',
  'err-derive-date-diff-days-second-day-32',
  'err-derive-date-diff-days-first-century-february-29',
  'err-derive-date-diff-days-first-april-31',
  'err-derive-date-diff-days-first-year-10000',
  'err-derive-date-diff-days-first-february-31-instant',
  'err-derive-date-diff-days-first-year-plus',
  'err-derive-date-diff-days-second-year-plus',
  'err-derive-date-diff-days-first-year-minus',
  'err-derive-date-diff-days-first-year-space',
  'err-derive-date-diff-days-first-month-plus',
  'err-derive-date-diff-days-first-month-minus',
  'err-derive-date-diff-days-first-month-space',
  'err-derive-date-diff-days-second-month-space',
  'err-derive-date-diff-days-first-day-plus',
  'err-derive-date-diff-days-first-day-minus',
  'err-derive-date-diff-days-first-day-space',
  'err-derive-date-diff-days-first-day-space-after',
  'err-derive-date-diff-days-first-leading-space',
  'err-derive-date-diff-days-first-empty',
  'err-derive-date-diff-days-first-year-alone',
  'err-derive-date-diff-days-first-day-unpadded',
  'err-derive-date-diff-days-second-day-unpadded',
  'err-derive-date-diff-days-first-month-day-unpadded',
  'err-derive-date-diff-days-first-no-separators',
  'err-derive-date-diff-days-first-slashes',
  'err-derive-date-diff-days-second-slashes',
  'err-derive-date-diff-days-first-second-slash',
  'err-derive-date-diff-days-first-first-slash',
  'err-derive-date-diff-days-first-no-break-hyphen',
  'err-derive-date-diff-days-first-arabic-indic-digit',
  'err-derive-date-diff-days-first-year-letter',
  'derive-date-part-year-two-byte',
  'err-derive-date-part-year-two-byte-before',
  'err-derive-date-part-year-two-byte-in-year',
  'err-derive-date-part-year-two-byte-for-two-year-digits',
  'derive-date-part-month-two-byte',
  'err-derive-date-part-month-two-byte-for-two-year-digits',
  'err-derive-date-part-month-two-byte-in-month',
  'err-derive-date-part-month-two-byte-for-month',
  'derive-date-part-day-two-byte',
  'err-derive-date-part-day-two-byte-for-two-year-digits',
  'err-derive-date-part-day-two-byte-for-month',
  'err-derive-date-part-day-two-byte-in-day',
  'err-derive-date-part-day-two-byte-for-day',
  'derive-date-part-year-three-byte',
  'err-derive-date-part-year-three-byte-before',
  'err-derive-date-part-year-three-byte-in-year',
  'err-derive-date-part-year-three-byte-for-two-year-digits',
  'derive-date-part-month-three-byte',
  'err-derive-date-part-month-three-byte-for-two-year-digits',
  'err-derive-date-part-month-three-byte-in-month',
  'err-derive-date-part-month-three-byte-for-month',
  'derive-date-part-day-three-byte',
  'err-derive-date-part-day-three-byte-for-two-year-digits',
  'err-derive-date-part-day-three-byte-for-month',
  'err-derive-date-part-day-three-byte-in-day',
  'err-derive-date-part-day-three-byte-for-day',
  'derive-date-part-year-astral',
  'err-derive-date-part-year-astral-before',
  'err-derive-date-part-year-astral-in-year',
  'err-derive-date-part-year-astral-for-two-year-digits',
  'derive-date-part-month-astral',
  'err-derive-date-part-month-astral-before',
  'err-derive-date-part-month-astral-for-first-separator',
  'err-derive-date-part-month-astral-in-month',
  'err-derive-date-part-month-astral-for-month',
  'derive-date-part-day-astral',
  'err-derive-date-part-day-astral-before',
  'err-derive-date-part-day-astral-for-second-separator',
  'err-derive-date-part-day-astral-in-day',
  'err-derive-date-part-day-astral-for-day',
  'derive-date-part-year-digits',
  'derive-date-part-month-digits',
  'derive-date-part-day-digits',
  'err-derive-date-part-year-plus-sign',
  'err-derive-date-part-year-minus-sign',
  'err-derive-date-part-month-minus-sign',
  'err-derive-date-part-month-plus-sign',
  'err-derive-date-part-month-space-before',
  'err-derive-date-part-month-tab-before',
  'err-derive-date-part-month-not-ascii-digit',
  'err-derive-date-part-day-space-after',
  'err-derive-date-part-month-two-byte-before',
  'err-derive-date-part-day-two-byte-before',
  'err-derive-date-part-month-three-byte-before',
  'err-derive-date-part-day-three-byte-before',
  'err-derive-date-part-month-astral-for-last-year-digit',
  'err-derive-date-part-day-astral-for-last-year-digit',
  'err-derive-date-part-day-astral-for-first-separator',
  'err-derive-date-part-day-astral-for-second-month-digit',
  'derive-substr-astral',
  'derive-substr-astral-past-an-end',
  'err-derive-substr-start-inside-astral',
  'err-derive-substr-end-inside-astral',
  'err-derive-substr-start-and-end-inside-astral',
  'err-derive-substr-start-inside-astral-of-no-length',
  'err-derive-substr-start-inside-astral-of-negative-length',
  'err-derive-substr-start-inside-astral-length-past-end',
  'err-derive-substr-start-below-zero-end-inside-astral',
  'derive-length-units',
  'derive-upper-recent-letters',
  'derive-lower-recent-letters',
  'derive-upper-letters',
  'derive-lower-letters',
  'derive-upper-i-letters',
  'derive-lower-i-letters',
  'sort-text-asc',
  'sort-text-desc',
  'sort-text-second-key',
  'derive-text-eq',
  'derive-text-ne',
  'derive-text-lt',
  'derive-text-le',
  'derive-text-gt',
  'derive-text-ge',
  'filter-text-lt-literal',
  'groupby-text-min-max',
  'groupby-text-min-max-by-key',
  'groupby-text-key-then-sort',
  'window-text-rank',
  'derive-cast-timestamp-ms-timestamp',
  'err-derive-cast-timestamp-ms-timestamp-finer',
  'derive-cast-timestamp-us-timestamp',
  'err-derive-cast-timestamp-us-timestamp-finer',
  'derive-cast-timestamp-us-timestamp-ms',
  'err-derive-cast-timestamp-us-timestamp-ms-finer',
  'derive-cast-timestamp-ns-timestamp',
  'err-derive-cast-timestamp-ns-timestamp-finer',
  'derive-cast-timestamp-ns-timestamp-ms',
  'err-derive-cast-timestamp-ns-timestamp-ms-finer',
  'derive-cast-timestamp-ns-timestamp-us',
  'err-derive-cast-timestamp-ns-timestamp-us-finer',
];

describe('dataframeParity — the vectors this host runs by id', () => {
  for (const id of RUN) {
    it(id, () => {
      const v = vectors.find((x) => x.id === id);
      if (v === undefined) throw new Error(`the corpus carries no dataframeParity vector ${id}`);
      const srcAst = parse(v.input.source);
      const pipeAst = parse(v.input.pipeline);
      if (!srcAst.ok || !pipeAst.ok)
        throw new Error(`vector ${id}: an input is not well-formed JSON`);
      const src = decodeDataSource(srcAst.value);
      const pipeline = decodePipelineCore(pipeAst.value);
      if (!src.ok || src.value.kind !== 'Embedded') throw new Error(`vector ${id}: source refused`);
      if (!pipeline.ok) throw new Error(`vector ${id}: pipeline refused — ${pipeline.error}`);
      const result = evalPipeline(pipeline.value, src.value.table);
      if (v.expected.verdict === 'error') {
        expect(result.ok, 'the reference refused this pipeline; this host accepted it').toBe(false);
        return;
      }
      if (!result.ok)
        throw new Error(`vector ${id}: this host refused — ${JSON.stringify(result.error)}`);
      expect(encodeDataSource({ kind: 'Embedded', table: result.value })).toBe(v.expected.table);
    });
  }
});
