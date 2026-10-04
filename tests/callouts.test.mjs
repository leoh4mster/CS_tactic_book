import test from 'node:test';
import assert from 'node:assert/strict';
import { callouts } from '../dist/callouts.js';
import { maps, floors } from '../dist/model.js';

test('Mirage terminology corrections retain the original locations', () => {
  const lookup = (x, y) => callouts.Mirage.upper.find(point => point[0] === x && point[1] === y)?.[2];
  assert.equal(lookup(610, 622), '跳台');
  assert.equal(lookup(683, 650), '匪跳');
  assert.ok(!callouts.Mirage.upper.some(point => point[2] === '楼梯'));
  assert.equal(callouts.Mirage.upper.filter(point => point[2] === '跳台').length, 1);
});

test('existing callouts remain on supported map floors with valid labels and coordinates', () => {
  let count = 0;
  for (const [map, levels] of Object.entries(callouts)) {
    assert.ok(maps.includes(map));
    for (const [floor, points] of Object.entries(levels)) {
      assert.ok(floors(map).includes(floor));
      const coordinates = new Set();
      for (const [x, y, name] of points) {
        assert.ok(Number.isFinite(x) && x >= 0 && x <= 1000);
        assert.ok(Number.isFinite(y) && y >= 0 && y <= 1000);
        assert.ok(typeof name === 'string' && name.length > 0);
        assert.ok(!coordinates.has(`${x},${y}`));
        coordinates.add(`${x},${y}`);
        count++;
      }
    }
  }
  assert.equal(count, 17);
});
