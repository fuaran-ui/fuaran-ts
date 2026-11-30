// ============================================================================
//  @fuaran-ui/renderer — a declared grid edit is written as its `GridEdit`
//  record (Phase 2750). Parity-locked with the F# renderer's
//  `GridEdit.recordKey` / `GridEdit.ofCellEdit` (Fuaran.UI.Renderer.Core).
//
//  A grid declaring `editOpKey` writes each committed cell edit as the
//  `GridEdit` payload to that key, beside the whole-rows write to its edit
//  destination, which does not change. Three rules:
//
//    * the op addresses the table the destination HOLDS, so a record is written
//      only where the destination is the grid's own `State` source, and its row
//      is the edited row's index in the RESOLVED rows — never its sorted, paged
//      or windowed display index;
//    * one gesture, one verdict: the op is applied to that table first, and a
//      non-finite entry or a cell the column's type does not admit makes NEITHER
//      write;
//    * the cell is typed by the column it lands in, so this renderer, the F#
//      one and a host closure naming the same cell write the same op.
// ============================================================================

import { applyColumnOp, encodeGridEdit, liveValueToTable, type GridEdit } from '@fuaran-ui/ops';
import type { Cell, ColumnType, JsonValue, Table } from '@fuaran-ui/schema';

/**
 * Where a grid's edit record is written: its `editOpKey`, when it declares one
 * AND its edit destination is its own direct `State` source (no `editStateKey`,
 * or one naming that same key) — and never the destination itself. Anywhere
 * else the op would address a table the grid does not read, so none is written.
 */
export const gridEditRecordKey = (
  editOpKey: string | undefined,
  editStateKey: string | undefined,
  source: { readonly kind: string; readonly key?: string },
): string | undefined => {
  if (editOpKey === undefined || source.kind !== 'State' || source.key === undefined)
    return undefined;
  if (editStateKey !== undefined && editStateKey !== source.key) return undefined;
  return editOpKey === source.key ? undefined : editOpKey;
};

/** A refused record: why, in the substrate's terms. */
export interface GridEditRecordRefusal {
  readonly ok: false;
  readonly detail: string;
}

/**
 * Phase 2901 — whether an entry may be committed at all: a NaN or an infinite
 * number never is. The ONE rule, whatever the grid declares: the wire has no
 * non-finite float, and a NaN cell would silently flatten every chart reading
 * the key, so the cell commit asks this before any write and `cellOfEntry`
 * before any op exists. Parity-locked with F# `GridEdit.isCommittable`.
 */
export const isCommittableEntry = (entry: unknown): boolean =>
  typeof entry !== 'number' || Number.isFinite(entry);

/**
 * The cell an entry commits, typed by the column it lands in: an integral number
 * in an `int` column is an `Int`, any other number a `Float`, text a `Str`. A
 * non-finite number is refused here, before any op exists — the wire has no
 * non-finite float.
 */
export const cellOfEntry = (
  column: string,
  columnType: ColumnType | undefined,
  entry: unknown,
): { readonly ok: true; readonly value: Cell } | GridEditRecordRefusal => {
  if (typeof entry === 'number') {
    if (!isCommittableEntry(entry))
      return { ok: false, detail: `column '${column}': a non-finite number cannot be committed` };
    if (columnType === 'int' && Number.isInteger(entry) && Math.abs(entry) <= 2147483647)
      return { ok: true, value: { kind: 'Int', value: entry } };
    return { ok: true, value: { kind: 'Float', value: entry } };
  }
  return { ok: true, value: { kind: 'Str', value: String(entry) } };
};

/**
 * The record for one committed cell edit: `setCell(column, row, cell)` over the
 * table `resolvedRows` read as data (the rule a live `Transform` source uses),
 * applied first so a refusal writes nothing. `row` is the index in that table.
 */
export const gridEditRecordOf = (
  key: string,
  rowKeyField: string | undefined,
  resolvedRows: readonly unknown[],
  row: number,
  column: string,
  entry: unknown,
): { readonly ok: true; readonly value: GridEdit } | GridEditRecordRefusal => {
  const read = liveValueToTable(resolvedRows);
  if (!read.ok) return { ok: false, detail: read.error };
  const table: Table = read.value;
  const columnType = table.columns.find((c) => c.name === column)?.type;
  const cell = cellOfEntry(column, columnType, entry);
  if (!cell.ok) return cell;
  const op = { kind: 'setCell', col: column, row, value: cell.value } as const;
  const applied = applyColumnOp(op, table);
  if (!applied.ok) return { ok: false, detail: applied.detail };
  return {
    ok: true,
    value: rowKeyField === undefined ? { key, op } : { key, op, rowKeyField },
  };
};

/** The record as the state value written to `editOpKey`: its canonical JSON. */
export const gridEditRecordValue = (edit: GridEdit): JsonValue =>
  JSON.parse(encodeGridEdit(edit)) as JsonValue;
