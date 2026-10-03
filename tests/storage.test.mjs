import test from 'node:test';
import assert from 'node:assert/strict';
import { LocalBookStore, STORAGE_KEY, RECOVERY_PREFIX } from '../dist/storage.js';
import { seed, copy } from '../dist/model.js';
import { parseBackup, prepareImport } from '../dist/backup.js';

class MemoryStorage {
  data = new Map();
  failure = null;
  failPrimaryOnly = false;
  getItem(key) { return this.data.get(key) ?? null; }
  setItem(key, value) {
    if (this.failure && (!this.failPrimaryOnly || key === STORAGE_KEY)) throw this.failure;
    this.data.set(key, String(value));
  }
}
const quotaError = () => Object.assign(new Error('Full'), { name: 'QuotaExceededError' });
function setup(raw) {
  const memory = new MemoryStorage();
  if (raw !== undefined) memory.setItem(STORAGE_KEY, raw);
  const store = new LocalBookStore(() => memory);
  const data = store.load();
  return { memory, store, data };
}

test('first visit displays examples without writing, then saves valid data', () => {
  const { memory, store, data } = setup();
  assert.equal(memory.data.size, 0);
  assert.equal(store.baseline, null);
  assert.equal(store.protected, false);
  store.markDirty();
  assert.equal(store.save(data), true);
  assert.equal(store.dirty, false);
  assert.deepEqual(parseBackup(memory.getItem(STORAGE_KEY)), data);
});

test('malformed JSON, empty string and wrong schema stay byte-for-byte untouched', () => {
  for (const raw of ['{ damaged', '', '{"schema":99}', '{"schema":1}']) {
    const { memory, store, data } = setup(raw);
    assert.equal(store.issue.kind, 'corrupt');
    assert.equal(store.protected, true);
    assert.equal(store.save(data), false);
    assert.equal(memory.getItem(STORAGE_KEY), raw);
    assert.equal(memory.data.size, 1);
  }
});

test('blocked localStorage property is handled without crashing or guessing empty data', () => {
  const store = new LocalBookStore(() => { throw new Error('Access denied'); });
  assert.equal(store.load().schema, 1);
  assert.equal(store.protected, true);
  assert.equal(store.issue.kind, 'unavailable');
  assert.equal(store.save(seed()), false);
});

test('quota failure preserves saved record and unsaved changes, retry succeeds', () => {
  const original = JSON.stringify(seed());
  const { memory, store, data } = setup(original);
  data.tactics[0].title = '尚未保存的战术';
  store.markDirty();
  memory.failure = quotaError();
  assert.equal(store.save(data), false);
  assert.equal(store.dirty, true);
  assert.equal(store.issue.kind, 'quota');
  assert.equal(memory.getItem(STORAGE_KEY), original);
  assert.equal(data.tactics[0].title, '尚未保存的战术');
  memory.failure = null;
  assert.equal(store.save(data), true);
  assert.equal(store.dirty, false);
  assert.equal(store.issue, null);
});

test('recovery archives exact raw original before replacing the main record', () => {
  const original = 'broken\n中文\u0000';
  const { memory, store } = setup(original);
  const recovered = seed();
  assert.equal(store.restore(recovered), true);
  assert.ok(store.recoveryKey.startsWith(RECOVERY_PREFIX));
  assert.equal(memory.getItem(store.recoveryKey), original);
  assert.deepEqual(parseBackup(memory.getItem(STORAGE_KEY)), recovered);
  assert.equal(store.protected, false);
});

test('failed recovery never clears primary record, whether archive or primary write fails', () => {
  for (const failPrimaryOnly of [false, true]) {
    const { memory, store } = setup('{ broken');
    memory.failure = quotaError();
    memory.failPrimaryOnly = failPrimaryOnly;
    assert.equal(store.restore(seed()), false);
    assert.equal(memory.getItem(STORAGE_KEY), '{ broken');
    assert.equal(store.issue.kind, 'corrupt');
    assert.equal(store.protected, true);
    memory.failure = null;
    assert.equal(store.restore(seed()), true);
    assert.equal([...memory.data.keys()].filter(k => k.startsWith(RECOVERY_PREFIX)).length, 1);
  }
});

test('invalid recovery backup does not change any stored bytes', () => {
  const { memory, store } = setup('{ broken');
  assert.equal(store.restore({ schema: 1 }), false);
  assert.deepEqual([...memory.data.entries()], [[STORAGE_KEY, '{ broken']]);
});

test('stale save refuses to overwrite external changes or externally cleared data', () => {
  for (const external of [JSON.stringify(seed()), null]) {
    const { memory, store, data } = setup(JSON.stringify(seed()));
    if (external === null) memory.data.delete(STORAGE_KEY);
    else memory.setItem(STORAGE_KEY, external);
    store.markDirty();
    assert.equal(store.save(data), false);
    assert.equal(store.issue.kind, 'conflict');
    assert.equal(store.dirty, true);
    assert.equal(memory.getItem(STORAGE_KEY), external);
  }
});

test('clean external update is validated; dirty, cleared or malformed updates are protected', () => {
  const { store } = setup(JSON.stringify(seed()));
  const next = seed();
  assert.deepEqual(store.acceptExternal(JSON.stringify(next)), { changed: true, data: next });
  store.markDirty();
  assert.equal(store.acceptExternal(JSON.stringify(seed())).changed, false);
  assert.equal(store.issue.kind, 'conflict');
  for (const raw of [null, '{ bad', '{"schema":42}']) {
    const { store } = setup(JSON.stringify(seed()));
    assert.equal(store.acceptExternal(raw).changed, false);
    assert.equal(store.protected, true);
  }
});

test('import is staged without mutating inputs and is export/reload compatible', () => {
  const { store, memory, data } = setup(JSON.stringify(seed()));
  const incoming = seed();
  incoming.teams[0].name = '长'.repeat(100);
  const before = copy(data), incomingBefore = copy(incoming);
  const candidate = prepareImport(data, incoming);
  assert.deepEqual(data, before);
  assert.deepEqual(incoming, incomingBefore);
  assert.equal(candidate.tactics.length, 8);
  assert.equal(candidate.teams.length, 4);
  assert.ok(candidate.teams[2].name.length <= 100);
  assert.notEqual(candidate.tactics[4].id, incoming.tactics[0].id);
  assert.equal(candidate.tactics[4].team, candidate.teams[2].id);
  assert.equal(store.save(candidate), true);
  assert.deepEqual(parseBackup(memory.getItem(STORAGE_KEY)), candidate);
});

test('quota during staged import preserves both UI data and saved bytes', () => {
  const { memory, store, data } = setup(JSON.stringify(seed()));
  const original = memory.getItem(STORAGE_KEY), before = copy(data);
  memory.failure = quotaError();
  assert.equal(store.save(prepareImport(data, seed())), false);
  assert.deepEqual(data, before);
  assert.equal(memory.getItem(STORAGE_KEY), original);
  assert.equal(store.dirty, false); // Rejected candidate was never installed in the UI.
});

test('invalid input and merged size limit reject before changing destination', () => {
  assert.throws(() => parseBackup('not json'), /JSON/);
  assert.throws(() => parseBackup('{"schema":2}'));
  const current = seed();
  for (let i = 2; i < 100; i++) current.teams.push({ id: `team-${i}`, name: '队伍', members: [] });
  const before = copy(current);
  assert.throws(() => prepareImport(current, seed()));
  assert.deepEqual(current, before);
});

test('invalid in-memory edits cannot replace the last valid record', () => {
  const { memory, store, data } = setup(JSON.stringify(seed()));
  const original = memory.getItem(STORAGE_KEY);
  data.tactics[0].steps = [];
  store.markDirty();
  assert.equal(store.save(data), false);
  assert.equal(store.issue.kind, 'invalid');
  assert.equal(memory.getItem(STORAGE_KEY), original);
});
