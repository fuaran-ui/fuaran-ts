import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { defaultTheme, themeToCss, themeToCssVariables, themeToStyle } from '../src/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const cssPath = resolve(here, '../css/fuaran.css');

function parseRootCustomProperties(css: string): Record<string, string> {
  const rootMatch = css.match(/:root\s*\{([\s\S]*?)\n\}/);
  if (!rootMatch) throw new Error('missing :root block in fuaran.css');
  const body = rootMatch[1]!.replace(/\/\*[\s\S]*?\*\//g, '');
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/(--fuaran-[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    const key = m[1]!;
    const val = m[2]!.trim().replace(/\s+/g, ' ');
    out[key] = val;
  }
  return out;
}

describe('Theme 191-variable :root bijection', () => {
  it('themeToCssVariables(defaultTheme) matches packages/renderer/css/fuaran.css :root in both directions', () => {
    const css = readFileSync(cssPath, 'utf8');
    const cssVars = parseRootCustomProperties(css);
    const pairs = themeToCssVariables(defaultTheme);
    const themeVars = Object.fromEntries(pairs);

    expect(Object.keys(cssVars)).toHaveLength(191);
    expect(pairs).toHaveLength(191);
    expect(Object.keys(themeVars)).toHaveLength(191);
    expect(themeVars).toEqual(cssVars);
  });

  it('themeToCss and themeToStyle project all 191 custom properties', () => {
    const cssText = themeToCss(defaultTheme);
    const styleObj = themeToStyle(defaultTheme);

    expect(Object.keys(styleObj)).toHaveLength(191);
    expect(cssText).toContain('--fuaran-surface-bg: #ffffff;');
    expect(cssText).toContain('--fuaran-accent-on-solid: #ffffff;');
    expect(cssText).toContain(
      '--fuaran-aside-auto-rule-start: 1px solid var(--fuaran-surface-control-border);',
    );
  });
});
