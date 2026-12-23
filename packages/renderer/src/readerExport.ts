// ============================================================================
//  The reader's copy of a grid's or a chart's data (Phases 1125 and 2768) — the
//  TypeScript twin of the reference host's `GridExport`, byte for byte.
//
//  `exportable` on a `DataGrid` or a `Chart` says the data that node resolved is
//  the reader's to take; the renderer draws the control and writes the file.
//  This module is the file: RFC 4180 CSV with CRLF record separators and no
//  trailing separator, every field quoted where it holds a comma, a quote, a
//  line break or a neutralised formula lead-in (OWASP CSV injection: a field
//  opening `=`, `+`, `-`, `@`, tab or CR gains a leading `'`, except a plain
//  number), and a UTF-8 byte order mark ahead of it.
//
//  A GRID exports the text the reader sees: each cell through its column's
//  declared format. A CHART exports CANONICAL values, never display text
//  (WIRE_FORMAT §3.6.45): the columns of its data table (`@fuaran-ui/charts`
//  `tableModel`), every plotted row in drawing order (`sortedRows`), a number
//  spelled as `String(x)` spells it, a date as its UTC instant, and a withheld
//  row's value cells as the word `withheld`.
//
//  The server renderer carries the file inline in a no-script anchor: a
//  renderer-minted, percent-encoded `data:text/csv` href, up to
//  `INLINE_BYTE_LIMIT` bytes. A host refuses all of it with `readerExport:
//  'Refuse'`.
// ============================================================================

import type { ChartLowerSpec, ChartRow, ChartTable } from '@fuaran-ui/charts';
import type { CellValue, ColumnErased } from '@fuaran-ui/schema';
import { chartMarkNames } from '@fuaran-ui/schema';

import { renderCellValue } from './bindings.js';
import { projectRowFieldValue } from './rowCells.js';

/** Whether a host lets the reader take a node's data. Absent means `'Allow'`. */
export type ReaderExportPolicy = 'Allow' | 'Refuse';

/** Whether a declared `exportable` is offered under the host's policy. */
export const exportOffered = (policy: ReaderExportPolicy | undefined, declared: boolean): boolean =>
  declared && policy !== 'Refuse';

// ─── The file grammar ─────────────────────────────────────────────────────────

const RECORD_SEPARATOR = '\r\n';
const FIELD_SEPARATOR = ',';
const BYTE_ORDER_MARK = '\uFEFF';
const FORMULA_LEAD_INS = new Set(['=', '+', '-', '@', '\t', '\r']);

const isDigit = (c: string): boolean => c >= '0' && c <= '9';

/** A plain number — an optional sign, ASCII digits and at most one point — is
 * never neutralised, so `-3` stays a number a spreadsheet sums. */
export const isPlainNumber = (value: string): boolean => {
  const body = value.length > 0 && (value[0] === '-' || value[0] === '+') ? value.slice(1) : value;
  let digits = 0;
  let points = 0;
  for (const c of body) {
    if (isDigit(c)) digits++;
    else if (c === '.') points++;
    else return false;
  }
  return body.length > 0 && digits > 0 && points <= 1;
};

/** A field opening a formula lead-in, that is not a plain number, gains a `'`. */
export const neutraliseFormula = (value: string): string =>
  value.length > 0 && FORMULA_LEAD_INS.has(value[0] as string) && !isPlainNumber(value)
    ? `'${value}`
    : value;

/** One field, neutralised and quoted where RFC 4180 (or the neutralisation) needs it. */
export const escapeField = (raw: string): string => {
  const v = neutraliseFormula(raw);
  const needsQuoting =
    v.includes(',') || v.includes('"') || v.includes('\n') || v.includes('\r') || v !== raw;
  return needsQuoting ? `"${v.replaceAll('"', '""')}"` : v;
};

/** The header record and the rows, CRLF-separated, with no byte order mark. */
export const serialise = (
  headers: readonly string[],
  rows: readonly (readonly string[])[],
): string =>
  [headers, ...rows].map((r) => r.map(escapeField).join(FIELD_SEPARATOR)).join(RECORD_SEPARATOR);

/** The file: the byte order mark, then the records. */
export const csvDocument = (
  headers: readonly string[],
  rows: readonly (readonly string[])[],
): string => BYTE_ORDER_MARK + serialise(headers, rows);

/** The control's accessible name: the scope, and the page where a host pages. */
export const exportLabel = (page: boolean, rows: number): string =>
  page
    ? rows === 1
      ? 'Export this page (1 row) as CSV'
      : `Export this page (${rows} rows) as CSV`
    : rows === 1
      ? 'Export 1 row as CSV'
      : `Export ${rows} rows as CSV`;

const UNSAFE_NAME_CHARS = new Set([
  '<',
  '>',
  ':',
  '"',
  '/',
  '\\',
  '|',
  '?',
  '*',
  ',',
  ' ',
  '\t',
  '\n',
  '\r',
]);

/** The suggested file name: the node id with every character a file system
 * refuses folded to one `-`, trimmed of dots, at most 80 characters, `.csv`. */
export const exportFilename = (identity: string): string => {
  let mapped = '';
  for (let i = 0; i < identity.length; i++) {
    const c = identity[i] as string;
    mapped += UNSAFE_NAME_CHARS.has(c) || c < ' ' ? '-' : c;
  }
  const folded = mapped
    .split('-')
    .filter((part) => part !== '')
    .join('-');
  const trimmed = folded.replace(/^\.+|\.+$/g, '');
  const stem = trimmed === '' ? 'export' : trimmed.length > 80 ? trimmed.slice(0, 80) : trimmed;
  return `${stem}.csv`;
};

/** The file as a percent-encoded `data:` URL, every character outside RFC
 * 3986's unreserved set escaped — the reference host's `Uri.EscapeDataString`,
 * which escapes the five `encodeURIComponent` leaves alone. A lone surrogate is
 * written as U+FFFD, as the reference host writes it. */
export const csvDataUrl = (csv: string): string =>
  'data:text/csv;charset=utf-8,' +
  encodeURIComponent(
    csv.replace(
      /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g,
      '\uFFFD',
    ),
  ).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

// ─── The records ──────────────────────────────────────────────────────────────

/** A value's canonical text in a chart's file — never formatted for display. */
export const canonicalCell = (value: CellValue): string => {
  switch (value.kind) {
    case 'Text':
      return value.value;
    case 'Numeric':
      return String(value.value);
    case 'Decimal':
      return value.value;
    case 'Bool':
      return value.value ? 'true' : 'false';
    case 'Date':
      return value.value.toISOString();
    case 'Empty':
      return '';
  }
};

/** What a withheld row's value cell exports as: the chart table's word. */
export const WITHHELD_VALUE = 'withheld';

/** The header record and the rows of a file. */
export type ExportRecords = readonly [readonly string[], readonly (readonly string[])[]];

/**
 * A chart's file, or `null` when the chart offers none. `table` is
 * `tableModel(spec, rows)` (its fields are the file's columns, under the rows' own
 * names for them, and its absence is a chart the lowering refuses or one with no
 * rows); `sorted` is `sortedRows(spec, rows)`, the rows in drawing order.
 */
export const chartRecords = (
  spec: ChartLowerSpec,
  table: ChartTable | null,
  sorted: readonly ChartRow[],
): ExportRecords | null => {
  if (table === null) return null;
  const cell = (row: ChartRow, field: string): string =>
    canonicalCell(projectRowFieldValue(row, field));
  const withheld = (row: ChartRow): boolean =>
    spec.withheldField !== undefined && row[spec.withheldField] === true;
  const valueCell = (row: ChartRow, field: string): string =>
    withheld(row) ? WITHHELD_VALUE : cell(row, field);
  const columns = table.fields;
  if (spec.kind === 'Heatmap' && columns.length === 3) {
    // One record per drawn cell: the first row of each (x, row) pair, in data
    // order, which is the row the cell draws.
    const [xField, rowField, valueField] = columns as readonly [string, string, string];
    const seen = new Set<string>();
    const records: string[][] = [];
    for (const r of sorted) {
      const key = JSON.stringify([cell(r, xField), cell(r, rowField)]);
      if (seen.has(key)) continue;
      seen.add(key);
      records.push([cell(r, xField), cell(r, rowField), valueCell(r, valueField)]);
    }
    return [columns, records];
  }
  // The x, bin-end, facet and path-order cells, and the names a mark goes by, say WHERE a
  // row was drawn, which a withheld row still is; every other column is a value.
  const positional = new Set(
    [...chartMarkNames(spec), spec.binEndField, spec.facetField, spec.pathField].filter(
      (f): f is string => f !== undefined,
    ),
  );
  return [
    columns,
    sorted.map((r) => columns.map((f) => (positional.has(f) ? cell(r, f) : valueCell(r, f)))),
  ];
};

const isActionColumn = (col: ColumnErased<unknown>): boolean =>
  col.kind.kind === 'Button' || col.kind.kind === 'ButtonGroup';

/** A data-bound grid's file: each data column's label, then one record per row,
 * each cell the column's value projection through its declared format. An
 * action column carries no data, so the file carries no column for it. */
export const gridRecords = (
  locale: string,
  columns: readonly ColumnErased<unknown>[],
  rows: readonly unknown[],
): ExportRecords => {
  const exported = columns.filter((c) => !isActionColumn(c));
  const cellText = (col: ColumnErased<unknown>, row: unknown): string => {
    const value: CellValue =
      col.value !== undefined
        ? col.value(row)
        : col.field !== undefined
          ? projectRowFieldValue(row, col.field)
          : { kind: 'Empty' };
    return renderCellValue(col.format, value, locale);
  };
  return [exported.map((c) => c.label), rows.map((row) => exported.map((c) => cellText(c, row)))];
};

// ─── The no-script link ───────────────────────────────────────────────────────

/** The most UTF-8 bytes of file (byte order mark included) a server-rendered
 * page carries inline for one grid or chart. Above it no control is written. */
export const INLINE_BYTE_LIMIT = 262144;

/** The UTF-8 byte length, counted by code unit as the reference host counts it:
 * a surrogate pair is four bytes. */
export const utf8Length = (s: string): number => {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    n +=
      c < 0x80
        ? 1
        : c < 0x800
          ? 2
          : c >= 0xd800 && c <= 0xdbff
            ? 4
            : c >= 0xdc00 && c <= 0xdfff
              ? 0
              : 3;
  }
  return n;
};

/** The link's `href` for a file, or `null` when the file is over the limit. */
export const inlineHref = (csv: string): string | null =>
  utf8Length(csv) > INLINE_BYTE_LIMIT ? null : csvDataUrl(csv);
