import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mageErrorWords, nearestAspect, parseMageArchitectures } from './mage.js';

test('image architectures become one pick per variant, with refs and price', () => {
  const models = parseMageArchitectures({
    architectures: [
      {
        id: 'teacup', name: 'Teacup', type: 'image', gems: 42,
        image_inputs: { references: { field: 'image', additional_field: 'additional_images' } },
        max_images: 10, max_images_by_model: { 'teacup-v2': 4 },
        options_by_model: { 'teacup-v1': { aspect_ratio: ['1:1', '4:5'] }, 'teacup-v2': {} },
      },
      { id: 'lantern', name: 'Lantern', type: 'image', gems: 10, image_inputs: null, base_config: { model_id: 'lantern-1' } },
      { id: 'kettle', name: 'Kettle', type: 'video', gems: 300 },
    ],
  });
  assert.deepEqual(models.map((m) => m.key), ['teacup:teacup-v1', 'teacup:teacup-v2', 'lantern:lantern-1']);
  assert.equal(models[0].maxRefs, 10);
  assert.equal(models[1].maxRefs, 4);
  assert.deepEqual(models[0].aspects, ['1:1', '4:5']);
  assert.equal(models[2].maxRefs, 0);
  assert.equal(models[2].name, 'Lantern');
  assert.equal(models[0].gems, 42);
  assert.equal(models[0].pack, false);
});

test('hash ids show the family name, and big-ticket picks are packs', () => {
  const models = parseMageArchitectures({
    architectures: [
      { id: 'sd', name: 'Stable Diffusion', type: 'image', gems: 10, base_config: { model_id: '6A35A7855770AE9820A3C931D4964C3817B6D9E3C6F9C4DABB5B3A94E5643B80' } },
      { id: 'reel', name: 'Reel', type: 'image', gems: 760, base_config: { model_id: 'reel-lite' } },
    ],
  });
  assert.equal(models[0].label, 'Stable Diffusion');
  assert.equal(models[1].label, 'reel-lite');
  assert.equal(models[1].pack, true);
});

test('a broken catalog gives no models instead of throwing', () => {
  assert.deepEqual(parseMageArchitectures({}), []);
  assert.deepEqual(parseMageArchitectures({ architectures: [null, 'x', { type: 'image' }] }), []);
});

test('sizes land on the nearest aspect the model accepts', () => {
  assert.equal(nearestAspect('1024x1536'), '2:3');
  assert.equal(nearestAspect('1536x864'), '16:9');
  assert.equal(nearestAspect('1024x1024'), '1:1');
  assert.equal(nearestAspect('1024x1536', ['1:1', '4:5', '16:9']), '4:5');
});

test('Mage errors read as something she can act on', () => {
  assert.match(mageErrorWords('insufficient_gems', '', 40), /needs 40/);
  assert.match(mageErrorWords('payment_required', ''), /Gem pack/);
  assert.match(mageErrorWords('', 'odd thing'), /Mage: odd thing/);
});
