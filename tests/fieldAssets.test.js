import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SCALE,
  FIELD_SLOTS,
  FIELD_VARIANTS,
  MAX_SCALE,
  MIN_SCALE,
  SLOT_IMAGE_KEYS,
  changedSlots,
  customHash,
  customRef,
  defaultFieldSettings,
  getFieldSettings,
  isCustomRef,
  isDefaultSlot,
  normalizeFieldSettings,
  normalizeScale,
  resolveFieldSettings,
  resolveFieldSlot,
  setFieldSettings,
} from '../src/features/game/fieldAssets.js';
import playerDefaults from '../src/hooks/PlayerDataDefaultValues.js';

const HASH = 'a'.repeat(64);
const REF = customRef(HASH);

test('the defaults reproduce the game as it was: bundled images at scale 2', () => {
  assert.deepEqual(normalizeFieldSettings(undefined), defaultFieldSettings());
  assert.deepEqual(normalizeFieldSettings(playerDefaults.field), defaultFieldSettings());
  const resolved = resolveFieldSettings(undefined);
  assert.deepEqual(Object.keys(resolved), FIELD_SLOTS);
  for (const slot of FIELD_SLOTS) {
    assert.equal(resolved[slot].scale, 2);
    assert.equal(resolved[slot].variant.id, 'default');
    assert.equal(resolved[slot].custom, null);
    assert.ok(isDefaultSlot(normalizeFieldSettings(undefined)[slot]));
  }
  // The renderer's image keys (renderer.js texture1/2/3).
  assert.deepEqual(SLOT_IMAGE_KEYS, { grass: 'grass', hockey: 'concrete', hockeyOutside: 'concrete2' });
  assert.equal(resolved.hockey.imageKey, 'concrete');
});

test('every slot has the bundled image and valid built-in variants', () => {
  for (const slot of FIELD_SLOTS) {
    const variants = FIELD_VARIANTS[slot];
    assert.equal(variants[0].id, 'default');
    assert.ok(variants.length >= 3 && variants.length <= 5, slot);
    assert.equal(new Set(variants.map((v) => v.id)).size, variants.length, slot);
    for (const variant of variants) {
      if (variant.color) assert.match(variant.color, /^#[0-9a-f]{6}$/i);
      if (variant.shade) assert.ok(variant.shade.alpha > 0 && variant.shade.alpha < 1);
      if (variant.stripes) assert.ok(variant.stripes.alpha > 0 && variant.stripes.alpha < 1);
    }
    for (const { id } of variants) assert.equal(resolveFieldSlot(slot, { image: id }).variant.id, id);
  }
  // "striped" is a grass thing only.
  assert.equal(normalizeFieldSettings({ hockey: { image: 'striped' } }).hockey.image, 'default');
});

test('normalizes broken settings', () => {
  const settings = normalizeFieldSettings({
    grass: { image: 'nope', scale: 99 },
    hockey: { image: 'custom:xyz', custom: 'custom:123', scale: 'big' },
    hockeyOutside: 'junk',
    extra: { image: 'dark' },
  });
  assert.deepEqual(settings, {
    grass: { image: 'default', custom: null, scale: MAX_SCALE },
    hockey: { image: 'default', custom: null, scale: DEFAULT_SCALE },
    hockeyOutside: { image: 'default', custom: null, scale: DEFAULT_SCALE },
  });
  assert.equal(normalizeScale(0), MIN_SCALE);
  assert.equal(normalizeScale(-3), MIN_SCALE);
  assert.equal(normalizeScale('1.5'), 1.5);
  assert.equal(normalizeScale(1.333333), 1.33);
  assert.equal(normalizeScale(null), DEFAULT_SCALE);
  assert.equal(normalizeScale(Number.NaN), DEFAULT_SCALE);
});

test('uploaded pictures: references, the remembered one, and the fallback', () => {
  assert.ok(isCustomRef(REF));
  assert.equal(customHash(REF), HASH);
  for (const bad of ['custom:', 'custom:ABC', `custom:${'g'.repeat(64)}`, `avatar:${HASH}`, null, 42]) {
    assert.equal(isCustomRef(bad), false, String(bad));
    assert.equal(customHash(bad), null);
  }
  // Picking an uploaded picture also remembers it.
  assert.deepEqual(normalizeFieldSettings({ grass: { image: REF } }).grass, { image: REF, custom: REF, scale: 2 });
  // Back to a built-in one: the upload stays available.
  assert.deepEqual(normalizeFieldSettings({ grass: { image: 'dark', custom: REF, scale: 3 } }).grass, { image: 'dark', custom: REF, scale: 3 });

  const custom = resolveFieldSlot('hockeyOutside', { image: REF, scale: 0.5 });
  assert.deepEqual(custom, { slot: 'hockeyOutside', imageKey: 'concrete2', scale: 0.5, variant: { id: 'default' }, custom: REF });
  const builtIn = resolveFieldSlot('grass', { image: 'striped', custom: REF });
  assert.equal(builtIn.custom, null);
  assert.equal(builtIn.variant.id, 'striped');
});

test('only the slots that changed are reloaded', () => {
  const before = defaultFieldSettings();
  assert.deepEqual(changedSlots(before, before), []);
  assert.deepEqual(changedSlots(before, { ...before, grass: { ...before.grass, scale: 3 } }), ['grass']);
  assert.deepEqual(changedSlots(before, { ...before, hockey: { image: 'dark' }, hockeyOutside: { image: REF } }), ['hockey', 'hockeyOutside']);
  // Remembering another upload without showing it changes nothing on the field.
  assert.deepEqual(changedSlots(before, { ...before, grass: { ...before.grass, custom: REF } }), []);
});

test('the settings published for renderers', () => {
  assert.equal(getFieldSettings(), null);
  const field = { grass: { image: 'flat' } };
  setFieldSettings(field);
  assert.equal(getFieldSettings(), field);
  assert.equal(resolveFieldSettings(getFieldSettings()).grass.variant.color, '#749864');
  setFieldSettings(undefined);
  assert.equal(getFieldSettings(), null);
});
