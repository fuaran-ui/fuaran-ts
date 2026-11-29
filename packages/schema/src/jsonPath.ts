// JSON-path prefix matching for refusal positions (WIRE_FORMAT.md §6).

/**
 * Whether `path` is `expected` or lies beneath it at a SEGMENT boundary: the whole path, or the
 * path followed by `.` or `[`. A corpus `expectedPath` names the offending slot, and a host may
 * report a deeper position inside it, so a plain string prefix is the wrong test: it lets
 * `$.answer` accept `$.answerX` and `$.kind.map.40` accept `$.kind.map.404`.
 */
export const pathExtends = (path: string, expected: string): boolean =>
  path === expected ||
  (path.startsWith(expected) && (path[expected.length] === '.' || path[expected.length] === '['));
