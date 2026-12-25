// ============================================================================
//  The evaluator faults fuaran-core#623 corrected in the reference, held to the
//  reference's own answers (fuaran#3232, fuaran#3233), the overflowing
//  aggregates it answers or refuses (fuaran#3265), and the casts to int, float,
//  date and timestamp (fuaran#3266).
//
//  This host does not yet run the authored `laws/dataframeParity` family as a
//  whole (the conformance package's capability manifest names it pending). The
//  vectors below carry the corrected behaviour this host's evaluator now
//  shares with the reference — `round` reads the fraction exactly, a rolling
//  mean whose window total left the float range is summed again at a quarter,
//  `abs` of the least int32 is refused, `stddev` over very small values is
//  computed at a power of two, a total, a mean or a median past its range is
//  answered or refused, and a cast reads a text, or refuses it, by the reference's
//  forms — so they are run here by id, from the corpus copy, and compared byte for
//  byte (a refusal as a refusal).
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
