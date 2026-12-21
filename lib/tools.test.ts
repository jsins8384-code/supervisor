import test from 'node:test';
import assert from 'node:assert/strict';
import { OPERATOR_FUNCTION_DECLARATIONS, formatActionLogExport } from './tools';
import { BUILT_IN_PRESETS, parseStoredPresets, mergeWithBuiltIns, makeSafePresetId } from './presets';
import { float32ToInt16Base64, int16Base64ToFloat32, downsampleBuffer } from './audio';

test('declares all 9 required operator function tools', () => {
  const names = OPERATOR_FUNCTION_DECLARATIONS.map((t) => t.name);
  assert.deepEqual(names, [
    'click',
    'double_click',
    'type_text',
    'press_key',
    'scroll',
    'focus_window',
    'wait',
    'ask_user',
    'task_complete',
  ]);
});

test('ships 3 built-in presets and safely merges custom presets', () => {
  assert.equal(BUILT_IN_PRESETS.length, 3);
  assert.equal(BUILT_IN_PRESETS[0].name, 'CLI supervisor');
  assert.ok(BUILT_IN_PRESETS[0].prompt.includes('task_complete'));

  const custom = mergeWithBuiltIns([
    { id: 'my-custom', name: 'My Custom', prompt: 'Do custom work', updatedAt: '2026-01-02T00:00:00Z' },
    { id: 'cli-supervisor', name: 'Override attempt', prompt: 'evil', updatedAt: '2026-01-02T00:00:00Z' },
  ]);
  assert.equal(custom.length, 4);
  assert.equal(custom[0].name, 'CLI supervisor');
  assert.equal(custom[3].name, 'My Custom');

  assert.equal(parseStoredPresets('not json').length, 3);
  assert.match(makeSafePresetId('Debug Rust Agent!'), /^[a-z0-9_-]+$/);
});

test('exports action log JSON with metadata and entries', () => {
  const json = formatActionLogExport(
    [
      {
        id: 'act-1',
        timestamp: '2026-12-21T11:00:00.000Z',
        tool: 'click',
        args: { x: 100, y: 200, reason: 'focus terminal' },
        result: { ok: true },
        riskLevel: 'safe',
        screenCoords: { x: 144, y: 180 },
      },
    ],
    { objective: 'Run tests', presetName: 'CLI supervisor', model: 'models/gemini-live-1' }
  );
  const parsed = JSON.parse(json);
  assert.equal(parsed.actionCount, 1);
  assert.equal(parsed.objective, 'Run tests');
  assert.equal(parsed.actions[0].tool, 'click');
});

test('round-trips PCM16 audio buffers and downsamples cleanly', () => {
  const samples = new Float32Array([0, 0.5, -0.5, 1, -1]);
  const b64 = float32ToInt16Base64(samples);
  const decoded = int16Base64ToFloat32(b64);
  assert.equal(decoded.length, samples.length);
  assert.ok(Math.abs(decoded[1] - 0.5) < 0.001);
  assert.ok(Math.abs(decoded[2] + 0.5) < 0.001);

  const longInput = new Float32Array(480);
  longInput.fill(0.25);
  const down = downsampleBuffer(longInput, 48000, 16000);
  assert.equal(down.length, 160);
  assert.ok(Math.abs(down[0] - 0.25) < 0.001);
});
