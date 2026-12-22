// ============================================================================
//  @fuaran-ui/renderer/fieldValue — a form field's stored value, read as the
//  field's own payload.
//
//  A State key a control reads holds a JSON value: the field's seed, an
//  `Action.SetState` write or the control's own write-back put it there. The
//  key is not typed, so what is stored there may not be the field's payload
//  at all: an object under a text field, the string `"true"` under a checkbox.
//  Each decoder below is the F# reference renderer's payload decoder for the
//  same field kind, and answers `undefined` for a value the payload cannot
//  read, which the control then shows as its empty default. Both renderers in
//  this repository read a field's State key through these, so a server render
//  and a hydrated client agree.
// ============================================================================

/** A field kind's payload decoder: the payload, or `undefined` for a value it cannot read. */
export type FieldDecoder<T> = (stored: unknown) => T | undefined;

/** A string payload (Text, TextArea, Choice, DateTime). */
export const decodeFieldText: FieldDecoder<string> = (stored) =>
  typeof stored === 'string' ? stored : undefined;

/**
 * A number payload (Number, RangedNumber, Rating). A non-finite value rides as
 * its quoted sentinel, as every float slot on the wire spells it.
 */
export const decodeFieldNumber: FieldDecoder<number> = (stored) => {
  if (typeof stored === 'number') return stored;
  switch (stored) {
    case 'NaN':
      return Number.NaN;
    case 'Infinity':
      return Number.POSITIVE_INFINITY;
    case '-Infinity':
      return Number.NEGATIVE_INFINITY;
    default:
      return undefined;
  }
};

/** A boolean payload (Checkbox, Toggle). */
export const decodeFieldBool: FieldDecoder<boolean> = (stored) =>
  typeof stored === 'boolean' ? stored : undefined;

/** The two members of a pair: the canonical object's named members, or a two-element array. */
const pairOf = (stored: unknown, first: string, second: string): [unknown, unknown] | undefined => {
  if (Array.isArray(stored)) return stored.length === 2 ? [stored[0], stored[1]] : undefined;
  if (typeof stored === 'object' && stored !== null) {
    const o = stored as Record<string, unknown>;
    return Object.hasOwn(o, first) && Object.hasOwn(o, second) ? [o[first], o[second]] : undefined;
  }
  return undefined;
};

const both = <T>(
  pair: [unknown, unknown] | undefined,
  decode: FieldDecoder<T>,
): readonly [T, T] | undefined => {
  if (pair === undefined) return undefined;
  const a = decode(pair[0]);
  const b = decode(pair[1]);
  return a === undefined || b === undefined ? undefined : [a, b];
};

/** One end of a pair a range control's slot holds: `undefined` where nobody has given it. */
export type HeldEnds<T> = readonly [T | undefined, T | undefined];

/**
 * Phase 3255 (D93) — the ends a stored pair holds. A reader fills and empties a range
 * control's two inputs one at a time, so either may be missing; a value that is no pair
 * holds neither.
 */
const endsHeld =
  <T>(first: string, last: string, decode: FieldDecoder<T>) =>
  (stored: unknown): HeldEnds<T> => {
    if (typeof stored !== 'object' || stored === null) return [undefined, undefined];
    const held = stored as Readonly<Record<string, unknown>>;
    const end = (member: string, k: number): T | undefined =>
      Array.isArray(stored)
        ? decode(stored[k])
        : Object.hasOwn(held, member)
          ? decode(held[member])
          : undefined;
    return [end(first, 0), end(last, 1)];
  };

/** The ends of a numeric pair (Range). */
export const rangeHeld = endsHeld('min', 'max', (stored) => {
  const v = decodeFieldNumber(stored);
  return Number.isNaN(v) ? undefined : v;
});

/** The ends of a date pair (DateTimeRange); an empty text is no date. */
export const dateRangeHeld = endsHeld(
  'from',
  'to',
  (stored) => decodeFieldText(stored) || undefined,
);

const TIME = String.raw`\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?`;
const SHOWN = {
  Date: /^\d{4}-\d{2}-\d{2}$/,
  Time: new RegExp(`^${TIME}$`),
  DateTime: new RegExp(String.raw`^\d{4}-\d{2}-\d{2}T${TIME}$`),
} as const;

/** The ends of a date pair its control's inputs can show: an input is blank for text its
 * `variant` does not take, such as an instant with a zone, or a day in a time control. */
export const dateRangeShown = (
  variant: keyof typeof SHOWN,
  [from, to]: HeldEnds<string>,
): HeldEnds<string> => {
  const shown = (text: string | undefined): string | undefined =>
    text !== undefined &&
    SHOWN[variant].test(text) &&
    !Number.isNaN(Date.parse(`${variant === 'Time' ? '2000-01-01T' : ''}${text}`))
      ? text
      : undefined;
  return [shown(from), shown(to)];
};

/** The object a range control's slot is written as: the ends it has, by the wire's names. */
export const pairWritten = <T extends string | number>(
  [first, last]: readonly [string, string],
  [a, b]: HeldEnds<T>,
): Readonly<Record<string, T>> => ({
  ...(a === undefined ? {} : { [first]: a }),
  ...(b === undefined ? {} : { [last]: b }),
});

/**
 * A numeric pair (Range) as `[min, max]`: the canonical `{"max","min"}` object,
 * or a `[min, max]` array.
 */
export const decodeFieldRange: FieldDecoder<readonly [number, number]> = (stored) =>
  both(pairOf(stored, 'min', 'max'), decodeFieldNumber);

/**
 * A date pair (DateTimeRange) as `[from, to]`: the canonical `{"from","to"}`
 * object, or a `[from, to]` array.
 */
export const decodeFieldDateRange: FieldDecoder<readonly [string, string]> = (stored) =>
  both(pairOf(stored, 'from', 'to'), decodeFieldText);

/** A token list (Tokens): an array of strings, every one of them a string. */
export const decodeFieldTokens: FieldDecoder<readonly string[]> = (stored) =>
  Array.isArray(stored) && stored.every((t) => typeof t === 'string')
    ? (stored as string[])
    : undefined;
