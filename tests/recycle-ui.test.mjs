// Exercise actual app handlers with a tiny DOM double. This is not browser E2E.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as model from '../dist/model.js';
import * as storageModule from '../dist/storage.js';
import * as backup from '../dist/backup.js';
import * as recycle from '../dist/recycle.js';
import { callouts } from '../dist/callouts.js';

function appHarness() {
  const book = model.seed(); book.tactics = [book.tactics[0]];
  const record = new Map([[storageModule.STORAGE_KEY, JSON.stringify(book)]]);
  const memory = {
    fail: false,
    getItem: key => record.get(key) ?? null,
    setItem(key, value) {
      if (this.fail) throw Object.assign(new Error('Full'), { name: 'QuotaExceededError' });
      record.set(key, value);
    },
  };
  const nodes = new Map();
  function node(selector) {
    if (nodes.has(selector)) return nodes.get(selector);
    const element = {
      innerHTML: '', textContent: '', open: false,
      classList: { toggle() {}, add() {}, remove() {} },
      setAttribute() {}, insertAdjacentHTML() {}, prepend() {}, remove() {},
      showModal() { this.open = true; }, close() { this.open = false; },
    };
    nodes.set(selector, element); return element;
  }
  const document = {
    querySelector: node,
    querySelectorAll(selector) {
      if (selector !== '[data-recycle-restore]') return [];
      return [...node('#dialog').innerHTML.matchAll(/data-recycle-restore="([^"]+)"/g)].map(match => ({ dataset: { recycleRestore: match[1] } }));
    },
    createElement() { return node('created'); },
    addEventListener() {},
  };
  let buttons = [];
  const all = document.querySelectorAll.bind(document);
  document.querySelectorAll = selector => {
    const result = all(selector);
    if (selector === '[data-recycle-restore]') buttons = result;
    return result;
  };
  const context = vm.createContext({
    ...model, ...storageModule, ...backup, ...recycle, callouts,
    window: { localStorage: memory, addEventListener() {} }, document,
    navigator: {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
    setTimeout: () => 1, clearTimeout() {}, queueMicrotask: fn => fn(),
    structuredClone, crypto,
  });
  const source = readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8').replace(/^import .*;\n/gm, '');
  vm.runInContext(source + '\nglobalThis.qa={actions,state,storage,get book(){return db;}};', context);
  return { qa: context.qa, memory, record, node, buttons: () => buttons };
}

test('delete UI requires confirmation, supports cancel, and restores the last tactic', () => {
  const h = appHarness(), original = model.copy(h.qa.book.tactics[0]);
  assert.match(h.node('#app').innerHTML, /data-action="delete-tactic"/);
  assert.match(h.node('#app').innerHTML, /data-action="recycle"/);
  h.qa.actions['delete-tactic']();
  assert.equal(h.node('#dialog').open, true);
  assert.equal(h.qa.book.tactics.length, 1);
  h.qa.actions.close(); assert.equal(h.qa.book.tactics.length, 1);
  h.qa.actions['delete-tactic'](); h.node('#confirm-delete-tactic').onclick();
  assert.equal(h.qa.book.tactics.length, 0); assert.equal(h.qa.book.trash.length, 1);
  assert.equal(h.node('#dialog').open, false);
  h.qa.actions.recycle(); h.buttons()[0].onclick();
  assert.equal(h.qa.book.trash.length, 0);
  assert.deepEqual(model.copy(h.qa.book.tactics[0]), original);
  assert.equal(h.qa.state.id, original.id);
  assert.deepEqual(JSON.parse(h.record.get(storageModule.STORAGE_KEY)).tactics[0], original);
});

test('rejected UI persistence never removes a tactic and readonly mode cannot delete', () => {
  const h = appHarness(), original = model.copy(h.qa.book), raw = h.record.get(storageModule.STORAGE_KEY);
  h.qa.state.lock = true; h.qa.actions['delete-tactic']();
  assert.equal(h.node('#dialog').open, false);
  h.qa.state.lock = false; h.qa.actions['delete-tactic'](); h.memory.fail = true;
  h.node('#confirm-delete-tactic').onclick();
  assert.deepEqual(model.copy(h.qa.book), original);
  assert.equal(h.record.get(storageModule.STORAGE_KEY), raw);
  assert.equal(h.node('#dialog').open, true);
  assert.match(h.node('#recycle-error').textContent, /操作未生效/);
  h.memory.fail = false; h.node('#confirm-delete-tactic').onclick();
  assert.equal(h.qa.book.trash.length, 1); assert.equal(h.qa.book.tactics.length, 0);
  h.qa.actions.recycle(); h.memory.fail = true; h.buttons()[0].onclick();
  assert.equal(h.qa.book.trash.length, 1); assert.equal(h.qa.book.tactics.length, 0);
  assert.match(h.node('#recycle-error').textContent, /操作未生效/);
});
