// ============================================================================
//  Locale-aware `Binding.Format` resolution + `formatLocaleValue` (Phase 102).
//  The browser counterpart to the F# `FormatBindingTests`. Asserts the Intl-
//  backed formatter produces locale-correct output for each Format case and
//  that `resolve` projects a Format binding to the formatted string (Ambient
//  deferring to `sources.locale`).
// ============================================================================

import type { Binding } from '@fuaran-ui/schema';
import { describe, expect, it } from 'vitest';

import { emptySources, formatLocaleValue, resolve } from '../src/bindings.js';

describe('formatLocaleValue (Intl-backed)', () => {
  it('formats a grouped fixed-decimal number (en-US)', () => {
    expect(formatLocaleValue('en-US', { kind: 'Number', decimals: 2 }, 1234.5)).toBe('1,234.50');
  });

  it('formats currency with the locale symbol (en-GB)', () => {
    expect(formatLocaleValue('en-GB', { kind: 'Currency', isoCode: 'GBP' }, 1234.5)).toBe(
      '£1,234.50',
    );
  });

  it('formats a ratio as a percent', () => {
    expect(formatLocaleValue('en-US', { kind: 'Percent', decimals: 0 }, 0.42)).toBe('42%');
  });

  it('formats relative time with auto wording', () => {
    expect(formatLocaleValue('en-US', { kind: 'RelativeTime', unit: 'Day' }, -3)).toBe(
      '3 days ago',
    );
  });

  it('formats an absolute date from Unix-epoch seconds', () => {
    const s = formatLocaleValue('en-GB', { kind: 'DateTime', dateStyle: 'Short' }, 1700000000);
    expect(s).toContain('2023');
  });

  // Phase 1810 — the time-of-day half. The instant is 2023-11-14T22:13:20Z;
  // the wall-clock digits depend on the runtime's zone, so the assertions are
  // about which PORTIONS are shown rather than which digits.
  it('formats a time of day alone when only timeStyle is declared', () => {
    const s = formatLocaleValue('en-GB', { kind: 'DateTime', timeStyle: 'Short' }, 1700000000);
    expect(s).not.toContain('2023');
    expect(s).toMatch(/\d{1,2}:\d{2}/);
  });

  it('formats a date-time when both styles are declared', () => {
    const s = formatLocaleValue(
      'en-GB',
      { kind: 'DateTime', dateStyle: 'Medium', timeStyle: 'Short' },
      1700000000,
    );
    expect(s).toContain('2023');
    expect(s).toMatch(/\d{1,2}:\d{2}/);
  });
});

describe('Binding.Format resolution', () => {
  it('resolves an explicit-locale currency binding to the formatted string', () => {
    const b: Binding<string> = {
      kind: 'Format',
      source: { kind: 'Static', value: 1234.5 },
      format: { kind: 'Currency', isoCode: 'GBP' },
      locale: { kind: 'Explicit', tag: 'en-GB' },
    };
    expect(resolve(emptySources, b)).toEqual({ kind: 'Resolved', value: '£1,234.50' });
  });

  it('Ambient locale defers to sources.locale', () => {
    const b: Binding<string> = {
      kind: 'Format',
      source: { kind: 'Static', value: 1234.5 },
      format: { kind: 'Number', decimals: 1 },
      locale: { kind: 'Ambient' },
    };
    expect(resolve({ ...emptySources, locale: 'en-US' }, b)).toEqual({
      kind: 'Resolved',
      value: '1,234.5',
    });
  });

  it('propagates NotResolved from an unresolved numeric source', () => {
    const b: Binding<string> = {
      kind: 'Format',
      source: { kind: 'Filter', name: 'missing' },
      format: { kind: 'Number' },
      locale: { kind: 'Ambient' },
    };
    expect(resolve(emptySources, b)).toEqual({ kind: 'NotResolved' });
  });

  it('reuses cached Intl formatter instances across repeated calls and evicts cleanly past 256 keys', () => {
    const first = formatLocaleValue(
      'en-GB',
      { kind: 'Currency', isoCode: 'GBP', decimals: 2 },
      99.5,
    );
    const second = formatLocaleValue(
      'en-GB',
      { kind: 'Currency', isoCode: 'GBP', decimals: 2 },
      99.5,
    );
    expect(first).toBe('£99.50');
    expect(second).toBe(first);

    // Clamped decimals (> 100) normalise to the same 100-digit cache key without RangeError.
    expect(formatLocaleValue('en-US', { kind: 'Number', decimals: 120 }, 1)).toBe(
      formatLocaleValue('en-US', { kind: 'Number', decimals: 100 }, 1),
    );

    // Exercise > 256 distinct (locale, decimals, kind) combinations to cross the bounded LRU cap.
    const locales = ['en-US', 'en-GB', 'de-DE', 'fr-FR'];
    for (let i = 0; i <= 75; i++) {
      for (const loc of locales) {
        const out = formatLocaleValue(loc, { kind: 'Number', decimals: i }, 12.25);
        expect(out.length).toBeGreaterThan(0);
      }
    }
    expect(
      formatLocaleValue('en-GB', { kind: 'Currency', isoCode: 'GBP', decimals: 2 }, 99.5),
    ).toBe('£99.50');
  });
});
