import { describe, expect, it } from 'vitest';
import type { Binding, JsonValue, TextSource } from '@fuaran-ui/schema';
import {
  emptySources,
  formatI18nTemplate,
  makeI18nResolver,
  pseudoI18nResolver,
  pseudoLocalize,
  pseudoLocalizeRtl,
  pseudoRtlI18nResolver,
  renderText,
  resolve,
  type BindingSources,
} from '../src/index.js';

const staticArg = (value: JsonValue): Binding<JsonValue> => ({ kind: 'Static', value });

describe('Phase 3351 — i18n plural/select formatting and pseudo-localisation (.NET parity)', () => {
  it('resolves Binding.I18n args through the binding pipeline before invoking i18nResolver', () => {
    const catalog = {
      welcome: 'Hello, {name}! You have {count} messages.',
      tab: 'Tab {n}',
    };
    const sources: BindingSources = {
      ...emptySources,
      state: { currentTab: 7 },
      i18nResolver: makeI18nResolver(catalog),
    };

    const welcomeBinding: Binding<string> = {
      kind: 'I18n',
      key: 'welcome',
      args: { name: staticArg('Anna'), count: staticArg(3) },
    };
    expect(resolve(sources, welcomeBinding)).toEqual({
      kind: 'Resolved',
      value: 'Hello, Anna! You have 3 messages.',
    });

    const tabBinding: Binding<string> = {
      kind: 'I18n',
      key: 'tab',
      args: { n: { kind: 'State', key: 'currentTab', defaultValue: 0 } },
    };
    expect(resolve(sources, tabBinding)).toEqual({
      kind: 'Resolved',
      value: 'Tab 7',
    });

    const missingBinding: Binding<string> = { kind: 'I18n', key: 'unknown' };
    expect(resolve(sources, missingBinding)).toEqual({
      kind: 'I18nUnresolved',
      key: 'unknown',
    });
  });

  it('formats ICU-subset plural with exact =N, zero/one/two/few/many/other, and # substitution byte-identically to .NET', () => {
    const catalog = {
      items: '{count, plural, =0 {No items} one {# item} other {# items}}',
      full: '{count, plural, =0 {Exact zero} zero {Zero cat} one {# one} two {# two} few {# few} many {# many} other {# other}}',
      zeroCat: '{count, plural, zero {Nothing here} one {# entry} other {# entries}}',
    };
    const resolver = makeI18nResolver(catalog);

    expect(resolver('items', { count: 0 })).toBe('No items');
    expect(resolver('items', { count: 1 })).toBe('1 item');
    expect(resolver('items', { count: 2 })).toBe('2 items');
    expect(resolver('items', { count: 5 })).toBe('5 items');
    expect(resolver('items', { count: 1.5 })).toBe('1.5 items');
    expect(resolver('items', { count: '3' })).toBe('3 items');
    expect(resolver('items', { count: -1 })).toBe('-1 item');

    expect(resolver('full', { count: 0 })).toBe('Exact zero');
    expect(resolver('zeroCat', { count: 0 })).toBe('Nothing here');
    expect(resolver('full', { count: 1 })).toBe('1 one');
    expect(resolver('full', { count: 2 })).toBe('2 two');
    expect(resolver('full', { count: 3 })).toBe('3 few');
    expect(resolver('full', { count: 4 })).toBe('4 few');
    expect(resolver('full', { count: 5 })).toBe('5 many');
    expect(resolver('full', { count: 12 })).toBe('12 many');
    expect(resolver('full', { count: 2.5 })).toBe('2.5 other');
    expect(resolver('items')).toBe(' items');
  });

  it('formats ICU-subset select and nested select/plural templates byte-identically to .NET', () => {
    const catalog = {
      role: '{role, select, admin {Administrator} editor {Editor} other {Guest}}',
      nested:
        '{gender, select, female {{count, plural, =0 {She has no files} one {She has # file for {name}} other {She has # files for {name}}}} other {{count, plural, one {They have # file for {name}} other {They have # files for {name}}}}}',
    };
    const resolver = makeI18nResolver(catalog);

    expect(resolver('role', { role: 'admin' })).toBe('Administrator');
    expect(resolver('role', { role: 'editor' })).toBe('Editor');
    expect(resolver('role', { role: 'viewer' })).toBe('Guest');

    expect(resolver('nested', { gender: 'female', count: 1, name: 'Anna' })).toBe(
      'She has 1 file for Anna',
    );
    expect(resolver('nested', { gender: 'female', count: 0, name: 'Anna' })).toBe(
      'She has no files',
    );
    expect(resolver('nested', { gender: 'other', count: 4, name: 'Sam' })).toBe(
      'They have 4 files for Sam',
    );
  });

  it('preserves apostrophes, unknown placeholders, literal #, and unmatched braces', () => {
    expect(
      formatI18nTemplate("Don't delete {item} #1 (unmatched {open and {missing})", {
        item: 'report',
      }),
    ).toBe("Don't delete report #1 (unmatched {open and {missing})");
  });

  it('pseudoLocalize and pseudoLocalizeRtl match .NET outputs byte-for-byte', () => {
    expect(pseudoLocalize('Save')).toBe('[\u0160\u00E5\u1E7D\u00E9 ~~ !]');

    const tmpl = pseudoLocalize('Hello, {name}!');
    expect(tmpl).toBe('[\u0124\u00E9\u013C\u013C\u00F6, {name}! ~~~ !]');

    const pluralTmpl = pseudoLocalize(
      '{count, plural, =0 {No items} one {# item} other {# items}}',
    );
    expect(pluralTmpl).toContain('{count, plural,');
    expect(pluralTmpl).toContain('=0 {');
    expect(pluralTmpl).toContain('one {#');
    expect(pluralTmpl).toContain('other {#');

    const longSentence = 'Total revenue across all regions for the selected period';
    const expanded = pseudoLocalize(longSentence);
    expect(expanded.length).toBeGreaterThan(longSentence.length + 18);

    const rtl = pseudoLocalizeRtl('Save');
    expect(rtl).toBe('\u2067[\u0160\u00E5\u1E7D\u00E9 ~~ !]\u2069');
  });

  it('pseudoI18nResolver and pseudoRtlI18nResolver match .NET outputs byte-for-byte', () => {
    const catalog = {
      save: 'Save',
      welcome: 'Hello, {name}!',
      items: '{count, plural, =0 {No items} one {# item} other {# items}}',
      role: '{role, select, admin {Admin panel} other {User view}}',
    };

    const pseudoSources: BindingSources = {
      ...emptySources,
      i18nResolver: pseudoI18nResolver(catalog),
    };
    const rtlSources: BindingSources = {
      ...emptySources,
      i18nResolver: pseudoRtlI18nResolver(catalog),
    };

    const welcomeBinding: Binding<string> = {
      kind: 'I18n',
      key: 'welcome',
      args: { name: staticArg('Anna') },
    };

    expect(resolve(pseudoSources, welcomeBinding)).toEqual({
      kind: 'Resolved',
      value: '[\u0124\u00E9\u013C\u013C\u00F6, Anna! ~~~ !]',
    });
    expect(resolve(rtlSources, welcomeBinding)).toEqual({
      kind: 'Resolved',
      value: '\u2067[\u0124\u00E9\u013C\u013C\u00F6, Anna! ~~~ !]\u2069',
    });

    expect(
      resolve(pseudoSources, {
        kind: 'I18n',
        key: 'items',
        args: { count: staticArg(1) },
      }),
    ).toEqual({
      kind: 'Resolved',
      value: '[1 \u00EE\u0163\u00E9\u1E41 ~~~ !]',
    });

    expect(
      resolve(pseudoSources, {
        kind: 'I18n',
        key: 'items',
        args: { count: staticArg(3) },
      }),
    ).toEqual({
      kind: 'Resolved',
      value: '[3 \u00EE\u0163\u00E9\u1E41\u0161 ~~~ !]',
    });

    expect(
      resolve(pseudoSources, {
        kind: 'I18n',
        key: 'role',
        args: { role: staticArg('admin') },
      }),
    ).toEqual({
      kind: 'Resolved',
      value: '[\u00C5\u00F0\u1E41\u00EE\u00F1 \u00FE\u00E5\u00F1\u00E9\u013C ~~~~ !]',
    });

    expect(resolve(pseudoSources, { kind: 'I18n', key: 'does.not.exist' })).toEqual({
      kind: 'I18nUnresolved',
      key: 'does.not.exist',
    });
  });

  it('renderText supports plural/select in TextSource.I18n and matches pseudoI18nResolver', () => {
    const catalog = {
      items: '{count, plural, =0 {No items} one {# item} other {# items}}',
      welcome: 'Hello, {name}!',
    };
    const sources: BindingSources = { ...emptySources, i18n: catalog };
    const text: TextSource = {
      kind: 'I18n',
      key: 'items',
      args: { count: staticArg(1) },
    };
    expect(renderText(sources, text)).toBe('1 item');

    const pseudoSources: BindingSources = {
      ...emptySources,
      i18n: {
        items: pseudoLocalize(catalog.items),
        welcome: pseudoLocalize(catalog.welcome),
      },
    };
    const viaText = renderText(pseudoSources, {
      kind: 'I18n',
      key: 'welcome',
      args: { name: staticArg('Anna') },
    });
    const viaResolver = pseudoI18nResolver(catalog)('welcome', { name: 'Anna' });
    expect(viaText).toBe(viaResolver);
  });
});
