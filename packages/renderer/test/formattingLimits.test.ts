// ============================================================================
//  A format whose digit count or value is past what the platform takes shows a
//  text instead of throwing (Phase 3306). `toFixed`, `toPrecision` and `Intl`
//  throw a RangeError past their digit range, and the time formats throw on a
//  number that is not finite or is no instant.
// ============================================================================

import type { Binding } from '@fuaran-ui/schema';
import { describe, expect, it } from 'vitest';

import { emptySources, formatLocaleValue, formatNumber, tryResolve } from '../src/bindings.js';

const HUGE = 2147483647;

describe('a digit count past the platform range is held to it', () => {
  it('in a cell format', () => {
    expect(formatNumber({ kind: 'Number', decimals: HUGE }, 0.5)).toBe((0.5).toFixed(100));
    expect(formatNumber({ kind: 'Number', decimals: -1 }, 12.6)).toBe('13');
    expect(formatNumber({ kind: 'Currency', code: 'GBP', decimals: -1 }, 12.6)).toBe('GBP 13');
    expect(formatNumber({ kind: 'Percent', decimals: -1 }, 0.126)).toBe('13%');
    expect(formatNumber({ kind: 'SignificantDigits', digits: 0 }, 12.6)).toBe('10');
    expect(formatNumber({ kind: 'SignificantDigits', digits: HUGE }, 12.5)).toBe('12.5');
  });

  it('in a locale format', () => {
    const at = (decimals: number) => [
      formatLocaleValue('en-GB', { kind: 'Number', decimals }, 12.6),
      formatLocaleValue('en-GB', { kind: 'Currency', isoCode: 'GBP', decimals }, 12.6),
      formatLocaleValue('en-GB', { kind: 'Percent', decimals }, 0.126),
    ];
    expect(at(-1)).toEqual(['13', '£13', '13%']);
    expect(at(HUGE)).toEqual(at(100));
  });
});

describe('a time format over a number that is no time', () => {
  for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    it(`reads ${value} as its own word, or as no instant`, () => {
      expect(formatLocaleValue('en-GB', { kind: 'RelativeTime', unit: 'Day' }, value)).toBe(
        String(value),
      );
      expect(formatLocaleValue('en-GB', { kind: 'Since' }, value)).toBe(String(value));
      expect(formatLocaleValue('en-GB', { kind: 'DateTime' }, value)).toBe(
        '(error: not a representable instant)',
      );
    });
  }

  it('reads a finite number past the last instant as no instant', () => {
    expect(formatLocaleValue('en-GB', { kind: 'DateTime' }, 1e300)).toBe(
      '(error: not a representable instant)',
    );
  });

  // A float slot spells a value that is not finite as a quoted word.
  it('reads the quoted word of the wire as that number, and other text as nothing', () => {
    const shown = (value: string): string | undefined =>
      tryResolve(emptySources, {
        kind: 'Format',
        source: { kind: 'Static', value: value as unknown as number },
        format: { kind: 'RelativeTime', unit: 'Day' },
        locale: { kind: 'Explicit', tag: 'en-GB' },
      } as Binding<string>);
    expect(shown('NaN')).toBe('NaN');
    expect(shown('-Infinity')).toBe('-Infinity');
    expect(shown('red')).toBeUndefined();
  });
});
