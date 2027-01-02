// ============================================================================
//  @fuaran-ui/ui — every finding renders as a message.
//
//  The specification's message-parity check reads the message templates of
//  `describePreEmitDefect` out of the validator source. This suite pins the two
//  things that scan cannot: each arm is filed under the code its finding
//  carries, and the coverage declaration does not claim the host has no prose.
// ============================================================================

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { describePreEmitDefect, fuaranCodeOf, type PreEmitDefect } from '../src/index.js';

const nodeId = 'n1';
const columns = { field: 'sales', schemaColumns: ['region', 'total'] };
const handle = { nodeId, handleIndex: 2, handleId: 'h' };

// Typed over every discriminant, so a new defect cannot skip this suite.
const samples: {
  readonly [K in PreEmitDefect['code']]: Extract<PreEmitDefect, { readonly code: K }>;
} = {
  EMPTY_NODE_ID: { code: 'EMPTY_NODE_ID' },
  DUPLICATE_NODE_ID: { code: 'DUPLICATE_NODE_ID', id: 'x', count: 2 },
  EMPTY_CUSTOM_KIND_IDENTIFIER: {
    code: 'EMPTY_CUSTOM_KIND_IDENTIFIER',
    moduleId: '',
    componentId: 'c',
  },
  TAB_HEADER_COUNT_MISMATCH: {
    code: 'TAB_HEADER_COUNT_MISMATCH',
    nodeId,
    headerCount: 1,
    childrenCount: 2,
  },
  TAB_TAG_COUNT_MISMATCH: {
    code: 'TAB_TAG_COUNT_MISMATCH',
    nodeId,
    tagCount: 1,
    childrenCount: 2,
  },
  TAB_ACTIVE_TAG_WITHOUT_TAGS: { code: 'TAB_ACTIVE_TAG_WITHOUT_TAGS', nodeId },
  INERT_CONTROL: { code: 'INERT_CONTROL', nodeId, control: 'Select' },
  DUPLICATE_SWITCH_MATCH: { code: 'DUPLICATE_SWITCH_MATCH', nodeId, match: 'a' },
  SWITCH_CASE_SELECTOR_SHAPE: {
    code: 'SWITCH_CASE_SELECTOR_SHAPE',
    nodeId,
    caseIndex: 0,
    bothPresent: true,
  },
  UNGROUNDED_SWITCH_STATE_KEY: { code: 'UNGROUNDED_SWITCH_STATE_KEY', nodeId },
  INERT_EDITABLE_GRID: { code: 'INERT_EDITABLE_GRID', nodeId },
  INTERACTIVE_WITHOUT_ACCESSIBLE_NAME: {
    code: 'INTERACTIVE_WITHOUT_ACCESSIBLE_NAME',
    nodeId,
    kind: 'Button',
    slot: 'label',
  },
  DANGLING_ACCESSIBILITY_REFERENCE: {
    code: 'DANGLING_ACCESSIBILITY_REFERENCE',
    nodeId,
    slot: 'labelledBy',
    target: 't',
  },
  EMPTY_ACCESSIBILITY_DECLARATION: {
    code: 'EMPTY_ACCESSIBILITY_DECLARATION',
    nodeId,
    slot: 'label',
  },
  DANGLING_FILTER_REFERENCE: { code: 'DANGLING_FILTER_REFERENCE', nodeId, name: 'region' },
  CHART_FIELD_UNGROUNDED: { code: 'CHART_FIELD_UNGROUNDED', nodeId, ...columns },
  CHART_FIELD_TYPE_MISMATCH: {
    code: 'CHART_FIELD_TYPE_MISMATCH',
    nodeId,
    field: 'region',
    columnType: 'string',
  },
  CHART_TEMPORAL_X_NOT_DATE: {
    code: 'CHART_TEMPORAL_X_NOT_DATE',
    nodeId,
    field: 'region',
    columnType: 'string',
  },
  GRID_FIELD_UNGROUNDED: { code: 'GRID_FIELD_UNGROUNDED', nodeId, ...columns },
  GRID_PILL_FIELD_UNGROUNDED: {
    code: 'GRID_PILL_FIELD_UNGROUNDED',
    nodeId,
    columnLabel: 'Status',
    ...columns,
  },
  ACTION_COLUMN_FIELD: { code: 'ACTION_COLUMN_FIELD', nodeId, columnLabel: 'Go', field: 'f' },
  KEPT_MEMBER: { code: 'KEPT_MEMBER', nodeId, path: '$.kind.extra' },
  DRAWING_MANIPULATION_EMPTY: { code: 'DRAWING_MANIPULATION_EMPTY', nodeId },
  DRAWING_MANIPULATION_STATE_KEY_INVALID: {
    code: 'DRAWING_MANIPULATION_STATE_KEY_INVALID',
    nodeId,
    channel: 'x',
    stateKey: '',
    detail: 'why',
  },
  DRAWING_MANIPULATION_BOUNDS_INVALID: {
    code: 'DRAWING_MANIPULATION_BOUNDS_INVALID',
    nodeId,
    channel: 'x',
    detail: 'why',
  },
  DRAWING_MANIPULATION_PARAM_INVALID: {
    code: 'DRAWING_MANIPULATION_PARAM_INVALID',
    nodeId,
    channel: 'x',
    detail: 'why',
  },
  DRAWING_MANIPULATION_DUPLICATE_STATE_KEY: {
    code: 'DRAWING_MANIPULATION_DUPLICATE_STATE_KEY',
    nodeId,
    stateKey: 'k',
    channels: ['x', 'y'],
  },
  DRAWING_MANIPULATION_VIEWBOX_DEGENERATE: {
    code: 'DRAWING_MANIPULATION_VIEWBOX_DEGENERATE',
    nodeId,
    width: 0,
    height: 1,
  },
  DRAWING_HANDLES_LIMIT_EXCEEDED: {
    code: 'DRAWING_HANDLES_LIMIT_EXCEEDED',
    nodeId,
    count: 65,
    maxHandles: 64,
  },
  DRAWING_HANDLE_ID_INVALID: { code: 'DRAWING_HANDLE_ID_INVALID', ...handle, detail: 'why' },
  DRAWING_HANDLE_LABEL_EMPTY: { code: 'DRAWING_HANDLE_LABEL_EMPTY', ...handle },
  DRAWING_HANDLE_NO_BOUND_AXIS: { code: 'DRAWING_HANDLE_NO_BOUND_AXIS', ...handle },
  DRAWING_HANDLE_STATE_KEY_INVALID: {
    code: 'DRAWING_HANDLE_STATE_KEY_INVALID',
    ...handle,
    axis: 'x',
    stateKey: '',
    detail: 'why',
  },
  DRAWING_HANDLE_BOUNDS_INVALID: {
    code: 'DRAWING_HANDLE_BOUNDS_INVALID',
    ...handle,
    axis: 'x',
    detail: 'why',
  },
  DRAWING_HANDLE_PARAM_INVALID: { code: 'DRAWING_HANDLE_PARAM_INVALID', ...handle, detail: 'why' },
  DRAWING_HANDLE_DUPLICATE_STATE_KEY: {
    code: 'DRAWING_HANDLE_DUPLICATE_STATE_KEY',
    nodeId,
    stateKey: 'k',
    owners: ['manipulation.x', 'handles[0].x'],
  },
  DRAWING_HANDLES_VIEWBOX_DEGENERATE: {
    code: 'DRAWING_HANDLES_VIEWBOX_DEGENERATE',
    nodeId,
    width: 0,
    height: 1,
  },
  MAIN_LANDMARK_DUPLICATE_OR_NESTED: {
    code: 'MAIN_LANDMARK_DUPLICATE_OR_NESTED',
    nodeId,
    conflictKind: 'nested',
    conflictingLandmarkId: 'm0',
  },
  EMBED_SOURCE_SHAPE: { code: 'EMBED_SOURCE_SHAPE', nodeId, sourceKind: 'both-set' },
  EMBED_INLINE_PERMISSIONS_DISALLOWED: { code: 'EMBED_INLINE_PERMISSIONS_DISALLOWED', nodeId },
  EMBED_UNSAFE_SRCDOC: { code: 'EMBED_UNSAFE_SRCDOC', nodeId, construct: 'script-element' },
  UNSAFE_BOX_THEME_SCOPE: {
    code: 'UNSAFE_BOX_THEME_SCOPE',
    nodeId,
    property: 'p',
    problem: 'unsafe-css-value',
  },
  DUPLICATE_BOX_KEY_BINDING: { code: 'DUPLICATE_BOX_KEY_BINDING', nodeId, key: 'Escape' },
  SLIDER_INVALID_BOUNDS: {
    code: 'SLIDER_INVALID_BOUNDS',
    nodeId,
    fieldId: 'f',
    reason: 'why',
  },
  SLIDER_VALUE_OUT_OF_RANGE: {
    code: 'SLIDER_VALUE_OUT_OF_RANGE',
    nodeId,
    fieldId: 'f',
    value: 9,
    min: 0,
    max: 1,
  },
  DRAWING_HANDLE_SCALE_INVALID: {
    code: 'DRAWING_HANDLE_SCALE_INVALID',
    nodeId,
    handleIndex: 0,
    handleId: 'h',
    axis: 'y',
    detail: 'why',
  },
  CHART_HANDLE_INVALID: { code: 'CHART_HANDLE_INVALID', nodeId, problem: 'why' },
  CHART_MARK_SHAPE: { code: 'CHART_MARK_SHAPE', nodeId, problem: 'why' },
  ROW_BUTTON_PREDICATE: {
    code: 'ROW_BUTTON_PREDICATE',
    nodeId,
    columnLabel: 'Actions',
    problem: 'whenEquals requires whenField to be present',
  },
  TREE_GRID_FIELD_INVALID: {
    code: 'TREE_GRID_FIELD_INVALID',
    nodeId,
    field: 'parentKeyField',
    problem: 'parentKeyField requires a non-empty rowKeyField',
  },
  BUTTON_MENU_INVALID: {
    code: 'BUTTON_MENU_INVALID',
    nodeId,
    problem: 'button must declare either onClick or at least one menu item',
  },
  SPLIT_PANEL_FIELD_INVALID: {
    code: 'SPLIT_PANEL_FIELD_INVALID',
    nodeId,
    field: 'weightStateKey',
    problem: "weightStateKey ('host.split') must not start with the reserved 'host.' prefix",
  },
};

describe('describePreEmitDefect', () => {
  it('leads every message with the code its finding carries', () => {
    for (const defect of Object.values(samples)) {
      expect(describePreEmitDefect(defect).startsWith(`${fuaranCodeOf(defect)}: `)).toBe(true);
    }
  });

  it('names the fix for an empty Switch stateKey', () => {
    expect(describePreEmitDefect(samples.UNGROUNDED_SWITCH_STATE_KEY)).toBe(
      "FUARAN083: Switch 'n1' has an empty stateKey — it can never resolve a case and is stuck on its default; name the state key the switch selects on",
    );
  });

  it('the coverage declaration does not claim findings carry no message', () => {
    const declaration = JSON.parse(
      readFileSync(
        fileURLToPath(new URL('../../../validator-coverage.json', import.meta.url)),
        'utf-8',
      ),
    ) as { readonly messageForm?: string };
    expect(declaration.messageForm).toBeUndefined();
  });
});
