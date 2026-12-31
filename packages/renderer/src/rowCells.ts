// ============================================================================
//  The row-field projection contract (Phase 425 / 427), one copy for the
//  server renderer and the reader-export serialiser — parity-locked with the
//  reference host's `BindingResolver.projectRowFieldValue` /
//  `projectRowFieldString`. Phase 2768 moved it here from the server renderer,
//  which held its own copy, so the export file and the server's table read a
//  row's cell by one definition.
// ============================================================================

import { type CellValue, isDecimalCell } from '@fuaran-ui/schema';

/** Read a named property off a row object and coerce it to a `CellValue`. A
 * missing field, a non-object row or a value of no cell shape is `Empty`. */
export const projectRowFieldValue = (row: unknown, field: string): CellValue => {
  if (row === null || typeof row !== 'object') return { kind: 'Empty' };
  const v = (row as Record<string, unknown>)[field];
  if (v === null || v === undefined) return { kind: 'Empty' };
  // Phase 2006 — the typed path put an exact decimal there; a bare string stays Text, never guessed at.
  if (isDecimalCell(v)) return { kind: 'Decimal', value: v.text };
  if (typeof v === 'string') return { kind: 'Text', value: v };
  if (typeof v === 'boolean') return { kind: 'Bool', value: v };
  if (typeof v === 'number') return { kind: 'Numeric', value: v };
  return { kind: 'Empty' };
};

/** The row-key floor: a named field projected to a string for stable row
 * identity. Empty string when the field is missing. */
export const projectRowFieldString = (row: unknown, field: string): string => {
  const v = projectRowFieldValue(row, field);
  switch (v.kind) {
    case 'Text':
      return v.value;
    case 'Numeric':
      return String(v.value);
    case 'Bool':
      return v.value ? 'true' : 'false';
    case 'Date':
      return v.value.toISOString();
    case 'Decimal':
      return v.value;
    case 'Empty':
      return '';
  }
};

/** Phase 3363 (D107) — evaluated state of one row-varying action button for a single row. */
export interface RowButtonState {
  readonly visible: boolean;
  readonly disabled: boolean;
  readonly label: string;
}

/**
 * Phase 3363 (D107) — single shared evaluation for row-varying `DataGrid` action cells
 * (`whenField`, `whenEquals`, `disabledField`, `labelField`), parity-locked with
 * `GridModel.evalRowButton` in `.NET`, Python, Go, and Rust.
 */
export const evalRowButton = (
  row: unknown,
  resolveFallbackLabel: () => string,
  whenField?: string,
  whenEquals?: string,
  disabledField?: string,
  labelField?: string,
): RowButtonState => {
  let visible = true;
  if (whenField !== undefined) {
    const v = projectRowFieldValue(row, whenField);
    if (whenEquals === undefined) {
      visible = v.kind === 'Bool' && v.value === true;
    } else {
      visible = v.kind !== 'Empty' && projectRowFieldString(row, whenField) === whenEquals;
    }
  }

  let disabled = false;
  if (disabledField !== undefined) {
    const dv = projectRowFieldValue(row, disabledField);
    disabled = dv.kind === 'Bool' && dv.value === true;
  }

  let label: string;
  if (labelField !== undefined) {
    const lv = projectRowFieldValue(row, labelField);
    label = lv.kind === 'Text' && lv.value !== '' ? lv.value : resolveFallbackLabel();
  } else {
    label = resolveFallbackLabel();
  }

  return { visible, disabled, label };
};
