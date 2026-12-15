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

/**
 * A numeric pair (Range) as `[min, max]`: the canonical `{"max","min"}` object,
 * or the `[min, max]` array this renderer writes back.
 */
export const decodeFieldRange: FieldDecoder<readonly [number, number]> = (stored) =>
  both(pairOf(stored, 'min', 'max'), decodeFieldNumber);

/**
 * A date pair (DateTimeRange) as `[from, to]`: the canonical `{"from","to"}`
 * object, or the `[from, to]` array this renderer writes back.
 */
export const decodeFieldDateRange: FieldDecoder<readonly [string, string]> = (stored) =>
  both(pairOf(stored, 'from', 'to'), decodeFieldText);

/** A token list (Tokens): an array of strings, every one of them a string. */
export const decodeFieldTokens: FieldDecoder<readonly string[]> = (stored) =>
  Array.isArray(stored) && stored.every((t) => typeof t === 'string')
    ? (stored as string[])
    : undefined;
