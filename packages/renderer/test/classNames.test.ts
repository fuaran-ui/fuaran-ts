import { describe, it, expect } from 'vitest';
import {
  defaults,
  type Appearance,
  type StyleRole,
  type FontVoice,
  type SurfaceRole,
} from '@fuaran-ui/schema';
import {
  styleClassName,
  styleRoleVar,
  fontVoiceVar,
  appearanceVar,
  surfaceRoleVar,
} from '../src/index.js';

// Phase 147 — StyleRole / FontVoice class emission. Parity with the F#
// ToneClassEmissionTests (5): role/voice fragments append only when non-default,
// so a default style yields the exact pre-147 class string.

describe('Phase 147 — role/voice class fragments', () => {
  it('default style emits no fuaran-role-/fuaran-voice- fragment (byte-identical)', () => {
    expect(styleClassName(defaults.style)).toBe(
      'fuaran-node fuaran-tone-default fuaran-weight-standard fuaran-emphasis-normal',
    );
  });

  const roles: ReadonlyArray<[StyleRole, string]> = [
    ['Eyebrow', 'eyebrow'],
    ['Data', 'data'],
    ['Lede', 'lede'],
    ['Caption', 'caption'],
  ];
  for (const [role, suffix] of roles) {
    it(`StyleRole.${role} -> fuaran-role-${suffix}`, () => {
      expect(styleClassName({ ...defaults.style, role })).toContain(`fuaran-role-${suffix}`);
    });
  }

  const voices: ReadonlyArray<[FontVoice, string]> = [
    ['Display', 'display'],
    ['Structural', 'structural'],
  ];
  for (const [voice, suffix] of voices) {
    it(`FontVoice.${voice} -> fuaran-voice-${suffix}`, () => {
      expect(styleClassName({ ...defaults.style, voice })).toContain(`fuaran-voice-${suffix}`);
    });
  }

  it('StyleRole.None / FontVoice.Default / Appearance.Auto / SurfaceRole.Auto resolve to no fragment', () => {
    expect(styleRoleVar('None')).toBeUndefined();
    expect(fontVoiceVar('Default')).toBeUndefined();
    expect(appearanceVar('Auto')).toBeUndefined();
    expect(surfaceRoleVar('Auto')).toBeUndefined();
  });

  const appearances: ReadonlyArray<[Appearance, string]> = [
    ['Plain', 'plain'],
    ['Subtle', 'subtle'],
    ['Outline', 'outline'],
    ['Solid', 'solid'],
  ];
  for (const [appearance, suffix] of appearances) {
    it(`Appearance.${appearance} -> fuaran-appearance-${suffix}`, () => {
      expect(styleClassName({ ...defaults.style, appearance })).toContain(
        `fuaran-appearance-${suffix}`,
      );
    });
  }

  const surfaces: ReadonlyArray<[SurfaceRole, string]> = [
    ['Canvas', 'canvas'],
    ['Region', 'region'],
    ['Sunken', 'sunken'],
    ['Chrome', 'chrome'],
    ['Overlay', 'overlay'],
  ];
  for (const [surface, suffix] of surfaces) {
    it(`SurfaceRole.${surface} -> fuaran-surface-${suffix}`, () => {
      expect(styleClassName({ ...defaults.style, surface })).toContain(`fuaran-surface-${suffix}`);
    });
  }

  it('orders fuaran-appearance-* and fuaran-surface-* before fuaran-dir-*', () => {
    const cls = styleClassName({
      ...defaults.style,
      appearance: 'Outline',
      surface: 'Region',
      direction: 'ltr',
    });
    expect(cls).toBe(
      'fuaran-node fuaran-tone-default fuaran-weight-standard fuaran-emphasis-normal fuaran-appearance-outline fuaran-surface-region fuaran-dir-ltr',
    );
  });
});
