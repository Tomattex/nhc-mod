import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COMMON_RESOLUTIONS,
  NATIVE,
  aspectLabel,
  migrateResolutionSettings,
  normalizeDisplayMode,
  parseResolution,
  resolutionChoices,
  resolutionValue,
} from '../src/utils/resolutions.js';
import playerDefaults from '../src/hooks/PlayerDataDefaultValues.js';

test('resolutions are WIDTHxHEIGHT, typed with some freedom', () => {
  assert.deepEqual(parseResolution('1280x720'), { width: 1280, height: 720 });
  assert.equal(resolutionValue(' 1280 X 720 '), '1280x720');
  assert.equal(resolutionValue('800*600'), '800x600');
  assert.equal(resolutionValue('1920×1080'), '1920x1080');
  for (const bad of [NATIVE, 'custom', '', '1280', '1280x', 'axb', '10x10', '99999x1080', null, 1280]) {
    assert.equal(parseResolution(bad), null, String(bad));
    assert.equal(resolutionValue(bad), null, String(bad));
  }
});

test('the old fullscreen modes are a fullscreen window now', () => {
  assert.equal(normalizeDisplayMode('windowed'), 'windowed');
  assert.equal(normalizeDisplayMode(undefined), 'windowed');
  assert.equal(normalizeDisplayMode('fullscreen'), 'fullscreen');
  assert.equal(normalizeDisplayMode('borderless'), 'fullscreen');
  assert.equal(normalizeDisplayMode('exclusive'), 'fullscreen');
  assert.equal(playerDefaults.renderer.displayMode, 'windowed');
  assert.equal(playerDefaults.renderer.resolution, NATIVE);
  assert.equal(playerDefaults.renderer.windowResolution, NATIVE);
});

test('aspect ratios', () => {
  assert.equal(aspectLabel({ width: 1920, height: 1080 }), '16:9');
  assert.equal(aspectLabel({ width: 1366, height: 768 }), '16:9');
  assert.equal(aspectLabel({ width: 1024, height: 768 }), '4:3');
  assert.equal(aspectLabel({ width: 1280, height: 1024 }), '5:4');
  assert.equal(aspectLabel({ width: 1920, height: 1200 }), '16:10');
  assert.equal(aspectLabel({ width: 1000, height: 300 }), '10:3');
});

test('choices: the usual sizes, the screen ones, the file ones and the current one, once each', () => {
  const choices = resolutionChoices({
    detected: ['1920x1080', '1360x768', 'junk'],
    extra: ['1000x700', { label: 'Old', value: '1100x800' }, { label: 'Native', value: NATIVE }],
    current: '1234x567',
  });
  const values = choices.map((c) => c.value);
  assert.equal(new Set(values).size, values.length);
  for (const value of [...COMMON_RESOLUTIONS, '1360x768', '1000x700', '1100x800', '1234x567']) assert.ok(values.includes(value), value);
  assert.ok(!values.includes(NATIVE));
  // Smallest first.
  for (let i = 1; i < choices.length; i++) assert.ok(choices[i - 1].width <= choices[i].width);
  // The screen's own are marked, also when they are usual ones.
  assert.equal(choices.find((c) => c.value === '1920x1080').system, true);
  assert.equal(choices.find((c) => c.value === '1360x768').system, true);
  assert.equal(choices.find((c) => c.value === '800x600').system, false);
  assert.equal(choices.find((c) => c.value === '1920x1080').aspect, '16:9');
  assert.deepEqual(resolutionChoices().map((c) => c.value).sort(), [...COMMON_RESOLUTIONS].sort());
  assert.equal(resolutionChoices({ current: NATIVE }).length, COMMON_RESOLUTIONS.length);
});

test('settings saved before the two resolutions: a window keeps its size, fullscreen keeps its game resolution', () => {
  assert.deepEqual(
    migrateResolutionSettings({ displayMode: 'windowed', resolution: '800x600', webGPU: true }),
    { displayMode: 'windowed', resolution: NATIVE, windowResolution: '800x600', webGPU: true },
  );
  assert.deepEqual(migrateResolutionSettings({ resolution: NATIVE }), { resolution: NATIVE, windowResolution: NATIVE });
  assert.deepEqual(
    migrateResolutionSettings({ displayMode: 'borderless', resolution: '1280x720' }),
    { displayMode: 'borderless', resolution: '1280x720', windowResolution: NATIVE },
  );
  assert.deepEqual(
    migrateResolutionSettings({ displayMode: 'exclusive', resolution: '1024x768' }),
    { displayMode: 'exclusive', resolution: '1024x768', windowResolution: NATIVE },
  );
  // Already up to date: left as it is.
  const current = { displayMode: 'windowed', resolution: '1280x720', windowResolution: NATIVE };
  assert.equal(migrateResolutionSettings(current), current);
});
