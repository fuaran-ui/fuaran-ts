import { describe, expect, it } from 'vitest';

import { pathExtends } from '../src/jsonPath.js';

describe('pathExtends — segment-bounded JSON-path prefix', () => {
  it('accepts the path itself and any deeper position inside it', () => {
    expect(pathExtends('$.a[1]', '$.a[1]')).toBe(true);
    expect(pathExtends('$.a[1].b', '$.a[1]')).toBe(true);
    expect(pathExtends('$.a[1][0]', '$.a[1]')).toBe(true);
    expect(pathExtends('$.style.tone', '$')).toBe(true);
    expect(pathExtends('$[0]', '$')).toBe(true);
  });

  it('refuses a path that shares only a character prefix with the expected slot', () => {
    expect(pathExtends('$.kind.itemsX', '$.kind.items')).toBe(false);
    expect(pathExtends('$.answerX', '$.answer')).toBe(false);
    expect(pathExtends('$.cards[10]', '$.cards[1')).toBe(false);
    expect(pathExtends('$.a[10]', '$.a[1]')).toBe(false);
    expect(pathExtends('$.kind.map.404', '$.kind.map.40')).toBe(false);
  });

  it('refuses a shallower or unrelated path', () => {
    expect(pathExtends('$.a', '$.a[1]')).toBe(false);
    expect(pathExtends('$.b', '$.a')).toBe(false);
  });
});
