import { describe, expect, it } from 'vitest';

import { apply, decodeNode, decodeOp, encodeNode } from '../src/index.js';

describe('Phase 3180 (D81) — Box.keyBindings, ScrollArea.followEnd, TextFormat.password, FormFieldKind.Slider codecs & apply', () => {
  it('round-trips Box.keyBindings and rejects duplicate or unknown BoxKey values', () => {
    const raw = JSON.stringify({
      id: 'b1',
      kind: {
        $type: 'Box',
        children: [],
        keyBindings: [
          { action: { $type: 'Notify', channel: 'dismissed', payload: true }, key: 'Escape' },
          { action: { $type: 'Chain', ops: [] }, key: 'Enter' },
        ],
        layout: { $type: 'Auto' },
      },
    });
    const decoded = decodeNode(raw);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(encodeNode(decoded.value)).toBe(raw);

    // Omitted empty keyBindings re-encodes without keyBindings
    const emptyRaw = JSON.stringify({
      id: 'b-empty',
      kind: { $type: 'Box', children: [], keyBindings: [], layout: { $type: 'Auto' } },
    });
    const emptyDec = decodeNode(emptyRaw);
    expect(emptyDec.ok).toBe(true);
    if (emptyDec.ok) expect(encodeNode(emptyDec.value)).not.toContain('"keyBindings"');

    // Duplicate BoxKey
    const dup = decodeNode(
      JSON.stringify({
        id: 'b-dup',
        kind: {
          $type: 'Box',
          children: [],
          keyBindings: [
            { action: { $type: 'Chain', ops: [] }, key: 'Enter' },
            { action: { $type: 'Notify', channel: 'again', payload: true }, key: 'Enter' },
          ],
          layout: { $type: 'Auto' },
        },
      }),
    );
    expect(dup.ok).toBe(false);
    if (!dup.ok) {
      expect(dup.error.code).toBe('WRONG_TYPE');
      expect(dup.error.path).toBe('$.kind.keyBindings[1].key');
    }

    // Unknown BoxKey
    const unknownKey = decodeNode(
      JSON.stringify({
        id: 'b-unk',
        kind: {
          $type: 'Box',
          children: [],
          keyBindings: [{ action: { $type: 'Chain', ops: [] }, key: 'Spacebar' }],
          layout: { $type: 'Auto' },
        },
      }),
    );
    expect(unknownKey.ok).toBe(false);
    if (!unknownKey.ok) {
      expect(unknownKey.error.code).toBe('UNKNOWN_DU_CASE');
      expect(unknownKey.error.path).toBe('$.kind.keyBindings[0].key');
    }
  });

  it('round-trips ScrollArea.followEnd and refuses non-boolean values', () => {
    const raw = JSON.stringify({
      id: 'sa1',
      kind: { $type: 'ScrollArea', children: [], followEnd: true, orientation: 'Vertical' },
    });
    const decoded = decodeNode(raw);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(encodeNode(decoded.value)).toBe(raw);

    const defFalse = decodeNode(
      JSON.stringify({
        id: 'sa2',
        kind: { $type: 'ScrollArea', children: [], followEnd: false, orientation: 'Vertical' },
      }),
    );
    expect(defFalse.ok).toBe(true);
    if (defFalse.ok) expect(encodeNode(defFalse.value)).not.toContain('followEnd');

    const bad = decodeNode(
      JSON.stringify({
        id: 'sa3',
        kind: { $type: 'ScrollArea', children: [], followEnd: 'yes', orientation: 'Vertical' },
      }),
    );
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.error.code).toBe('WRONG_TYPE');
      expect(bad.error.path).toBe('$.kind.followEnd');
    }
  });

  it('round-trips FormFieldKind.Slider in Form & Filters and enforces finite min < max & step > 0', () => {
    const formRaw = JSON.stringify({
      id: 'f-slider',
      kind: {
        $type: 'Form',
        fields: [
          {
            id: 'gain',
            kind: {
              $type: 'Slider',
              max: 100,
              min: 0,
              step: 5,
              unit: 'dB',
              value: { $type: 'Static', value: 25 },
            },
            label: 'Gain',
          },
        ],
        onSubmit: { $type: 'Chain', ops: [] },
        submitLabel: 'Apply',
      },
    });
    const formDec = decodeNode(formRaw);
    expect(formDec.ok).toBe(true);
    if (!formDec.ok) return;
    expect(encodeNode(formDec.value)).toBe(formRaw);

    const filtersRaw = JSON.stringify({
      id: 'filt-slider',
      kind: {
        $type: 'Filters',
        items: [
          {
            kind: { $type: 'Slider', max: 200, min: 20, step: 10, unit: 'Hz' },
            label: 'Cutoff',
            name: 'cutoff',
          },
        ],
      },
    });
    const filtersDec = decodeNode(filtersRaw);
    expect(filtersDec.ok).toBe(true);
    if (filtersDec.ok) expect(encodeNode(filtersDec.value)).toBe(filtersRaw);

    const minGeMax = decodeNode(
      JSON.stringify({
        id: 'f-bad-bounds',
        kind: {
          $type: 'Form',
          fields: [{ id: 's', kind: { $type: 'Slider', max: 10, min: 10 }, label: 'S' }],
          onSubmit: { $type: 'Chain', ops: [] },
          submitLabel: 'Apply',
        },
      }),
    );
    expect(minGeMax.ok).toBe(false);
    if (!minGeMax.ok) {
      expect(minGeMax.error.code).toBe('WRONG_TYPE');
      expect(minGeMax.error.path).toBe('$.kind.fields[0].kind');
    }

    const nonPosStep = decodeNode(
      JSON.stringify({
        id: 'f-bad-step',
        kind: {
          $type: 'Form',
          fields: [{ id: 's', kind: { $type: 'Slider', max: 10, min: 0, step: 0 }, label: 'S' }],
          onSubmit: { $type: 'Chain', ops: [] },
          submitLabel: 'Apply',
        },
      }),
    );
    expect(nonPosStep.ok).toBe(false);
    if (!nonPosStep.ok) {
      expect(nonPosStep.error.code).toBe('WRONG_TYPE');
      expect(nonPosStep.error.path).toBe('$.kind.fields[0].kind.step');
    }
  });

  it('round-trips TextFormat.password and rejects unknown TextFormat', () => {
    const pwRaw = JSON.stringify({
      id: 'f-pw',
      kind: {
        $type: 'Form',
        fields: [
          {
            id: 'pw',
            kind: { $type: 'Text' },
            label: 'Password',
            required: true,
            rule: { format: 'password' },
          },
        ],
        onSubmit: { $type: 'Chain', ops: [] },
        submitLabel: 'Save',
      },
    });
    const dec = decodeNode(pwRaw);
    expect(dec.ok).toBe(true);
    if (dec.ok) expect(encodeNode(dec.value)).toBe(pwRaw);

    const unk = decodeNode(
      JSON.stringify({
        id: 'f-bad-fmt',
        kind: {
          $type: 'Form',
          fields: [
            { id: 'pw', kind: { $type: 'Text' }, label: 'Password', rule: { format: 'ssn' } },
          ],
          onSubmit: { $type: 'Chain', ops: [] },
          submitLabel: 'Save',
        },
      }),
    );
    expect(unk.ok).toBe(false);
    if (!unk.ok) {
      expect(unk.error.code).toBe('UNKNOWN_DU_CASE');
      expect(unk.error.path).toBe('$.kind.fields[0].rule.format');
    }
  });

  it('applies UpdateProp KeyBindings on Box and FollowEnd on ScrollArea', () => {
    const box = decodeNode(
      '{"id":"b","kind":{"$type":"Box","children":[],"layout":{"$type":"Auto"}}}',
    );
    expect(box.ok).toBe(true);
    if (!box.ok) return;

    const addKb = decodeOp(
      '{"$type":"UpdateProp","path":"KeyBindings","target":"b","value":[{"action":{"$type":"Notify","channel":"ok","payload":true},"key":"Enter"}]}',
    );
    expect(addKb.ok).toBe(true);
    if (!addKb.ok) return;
    const afterAdd = apply(box.value, addKb.value);
    expect(afterAdd.ok).toBe(true);
    if (!afterAdd.ok) return;
    expect(encodeNode(afterAdd.value.newTree)).toContain('"key":"Enter"');

    const clearKb = decodeOp('{"$type":"UpdateProp","path":"KeyBindings","target":"b","value":[]}');
    expect(clearKb.ok).toBe(true);
    if (!clearKb.ok) return;
    const afterClear = apply(afterAdd.value.newTree, clearKb.value);
    expect(afterClear.ok).toBe(true);
    if (afterClear.ok) expect(encodeNode(afterClear.value.newTree)).not.toContain('keyBindings');

    const sa = decodeNode(
      '{"id":"sa","kind":{"$type":"ScrollArea","children":[],"orientation":"Vertical"}}',
    );
    expect(sa.ok).toBe(true);
    if (!sa.ok) return;
    const setFollow = decodeOp(
      '{"$type":"UpdateProp","path":"FollowEnd","target":"sa","value":true}',
    );
    expect(setFollow.ok).toBe(true);
    if (!setFollow.ok) return;
    const afterSa = apply(sa.value, setFollow.value);
    expect(afterSa.ok).toBe(true);
    if (afterSa.ok) expect(encodeNode(afterSa.value.newTree)).toContain('"followEnd":true');
  });
});
