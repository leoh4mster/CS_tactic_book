import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { seed, copy, snapshot, validateBackup, migrateBackup } from '../dist/model.js';
import { moveTacticToTrash, restoreTrashedTactic } from '../dist/recycle.js';
import { LocalBookStore, STORAGE_KEY } from '../dist/storage.js';
import { parseBackup, prepareImport } from '../dist/backup.js';

class MemoryStorage {
  data = new Map();
  fail = false;
  getItem(key) { return this.data.get(key) ?? null; }
  setItem(key, value) {
    if (this.fail) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' });
    this.data.set(key, value);
  }
}
function setup(book) {
  const memory = new MemoryStorage();
  memory.setItem(STORAGE_KEY, JSON.stringify(book));
  const store = new LocalBookStore(() => memory);
  return { memory, store, data: store.load() };
}

test('schema 1 migrates in memory without writing or losing tactic history', () => {
  const legacy = seed();
  legacy.schema = 1; delete legacy.trash;
  legacy.tactics[0].history.push(snapshot(legacy.tactics[0]));
  const before = copy(legacy), raw = JSON.stringify(legacy);
  const { memory, store, data } = setup(legacy);
  assert.equal(data.schema, 2); assert.deepEqual(data.trash, []);
  assert.deepEqual(data.tactics, legacy.tactics);
  assert.equal(memory.getItem(STORAGE_KEY), raw);
  assert.equal(store.dirty, false);
  assert.deepEqual(legacy, before);
  assert.deepEqual(migrateBackup(legacy), data);
  assert.equal(store.save(data), true);
  assert.equal(JSON.parse(memory.getItem(STORAGE_KEY)).schema, 2);
});

test('deleting and restoring preserves the complete tactic and never mutates the source', () => {
  const book = seed(), tactic = book.tactics.find(t => t.map === 'Nuke');
  tactic.history.push(snapshot(tactic));
  const before = copy(book), original = copy(tactic);
  const deleted = moveTacticToTrash(book, tactic.id, tactic.team, 1234);
  assert.deepEqual(book, before);
  assert.equal(deleted.tactics.some(t => t.id === tactic.id), false);
  assert.deepEqual(deleted.trash[0], { tactic: original, deletedAt: 1234 });
  const restored = restoreTrashedTactic(deleted, tactic.id, tactic.team);
  assert.deepEqual(restored.tactics.find(t => t.id === tactic.id), original);
  assert.deepEqual(restored.trash, []);
  assert.equal(deleted.trash.length, 1);
  restored.tactics.find(t => t.id === tactic.id).steps[0].tasks[0] = 'new task';
  assert.deepEqual(deleted.trash[0].tactic, original);
});

test('the last tactic can be deleted and restored from an empty active library', () => {
  const book = seed(); book.tactics = [book.tactics[0]];
  const tactic = book.tactics[0];
  const deleted = moveTacticToTrash(book, tactic.id, tactic.team);
  assert.equal(deleted.tactics.length, 0);
  assert.doesNotThrow(() => validateBackup(deleted));
  const { store, memory } = setup(book);
  assert.equal(store.save(deleted), true);
  const reloaded = new LocalBookStore(() => memory).load();
  assert.equal(reloaded.trash[0].tactic.id, tactic.id);
  assert.equal(restoreTrashedTactic(reloaded, tactic.id, tactic.team).tactics.length, 1);
});

test('cross-team and repeated delete/restore requests are rejected without changes', () => {
  const book = seed(), tactic = book.tactics[0], before = copy(book);
  assert.throws(() => moveTacticToTrash(book, tactic.id, 'practice'));
  assert.throws(() => moveTacticToTrash(book, 'missing', tactic.team));
  assert.deepEqual(book, before);
  const deleted = moveTacticToTrash(book, tactic.id, tactic.team);
  const deletedBefore = copy(deleted);
  assert.throws(() => moveTacticToTrash(deleted, tactic.id, tactic.team));
  assert.throws(() => restoreTrashedTactic(deleted, tactic.id, 'practice'));
  assert.deepEqual(deleted, deletedBefore);
  const restored = restoreTrashedTactic(deleted, tactic.id, tactic.team);
  assert.throws(() => restoreTrashedTactic(restored, tactic.id, tactic.team));
});

test('failed delete/restore persistence preserves the saved record and original candidate source', () => {
  const book = seed(), tactic = book.tactics[0];
  for (const deleting of [true, false]) {
    const initial = deleting ? book : moveTacticToTrash(book, tactic.id, tactic.team);
    const { store, memory, data } = setup(initial), before = copy(data);
    const originalRaw = memory.getItem(STORAGE_KEY);
    const candidate = deleting ? moveTacticToTrash(data, tactic.id, tactic.team) : restoreTrashedTactic(data, tactic.id, tactic.team);
    memory.fail = true;
    assert.equal(store.save(candidate), false);
    assert.deepEqual(data, before);
    assert.equal(memory.getItem(STORAGE_KEY), originalRaw);
    memory.fail = false;
    assert.equal(store.save(candidate), true);
    assert.deepEqual(parseBackup(memory.getItem(STORAGE_KEY)), candidate);
  }
});

test('trash roundtrips in backups and imports remain deleted with remapped history identities', () => {
  const incoming = seed(), tactic = incoming.tactics[0];
  tactic.history.push(snapshot(tactic));
  const deleted = moveTacticToTrash(incoming, tactic.id, tactic.team);
  assert.deepEqual(parseBackup(JSON.stringify(deleted)), deleted);
  const destination = seed(), before = copy(destination), incomingBefore = copy(deleted);
  const imported = prepareImport(destination, deleted), entry = imported.trash[0];
  assert.equal(imported.tactics.length, destination.tactics.length + deleted.tactics.length);
  assert.notEqual(entry.tactic.id, tactic.id);
  assert.notEqual(entry.tactic.team, tactic.team);
  assert.equal(entry.tactic.history[0].data.id, entry.tactic.id);
  assert.equal(entry.tactic.history[0].data.team, entry.tactic.team);
  assert.deepEqual(destination, before); assert.deepEqual(deleted, incomingBefore);
  assert.doesNotThrow(() => validateBackup(imported));
  assert.equal(restoreTrashedTactic(imported, entry.tactic.id, entry.tactic.team).trash.length, 0);
  const legacyFixture = parseBackup(readFileSync(new URL('./fixtures/backup.json', import.meta.url), 'utf8'));
  assert.equal(legacyFixture.schema, 2); assert.deepEqual(legacyFixture.trash, []);
});

test('invalid trash, duplicate IDs and hidden schema-1 trash are rejected before loading', () => {
  const book = seed(), tactic = book.tactics[0];
  const valid = moveTacticToTrash(book, tactic.id, tactic.team);
  for (const mutate of [
    b => b.trash = undefined,
    b => b.trash[0].deletedAt = null,
    b => b.trash[0].tactic.team = 'missing',
    b => b.trash[0].tactic.steps = [],
    b => b.trash.push(copy(b.trash[0])),
    b => b.tactics.push(copy(b.trash[0].tactic)),
    b => b.schema = 1,
  ]) {
    const invalid = copy(valid); mutate(invalid);
    assert.throws(() => parseBackup(JSON.stringify(invalid)));
    const { store, memory } = setup(invalid);
    assert.equal(store.protected, true);
    assert.equal(memory.getItem(STORAGE_KEY), JSON.stringify(invalid));
  }
});

test('an externally deleted tactic rejects a stale save instead of reviving it', () => {
  const book = seed(), tactic = book.tactics[0];
  const { store, memory, data } = setup(book);
  const external = moveTacticToTrash(book, tactic.id, tactic.team);
  memory.setItem(STORAGE_KEY, JSON.stringify(external));
  data.tactics[0].title = 'stale edit'; store.markDirty();
  assert.equal(store.save(data), false); assert.equal(store.issue.kind, 'conflict');
  assert.deepEqual(parseBackup(memory.getItem(STORAGE_KEY)), external);
});
