import test from 'node:test';
import assert from 'node:assert/strict';
import { CloudBookStore } from '../dist/cloud-store.js';
import { newTactic, copy } from '../dist/model.js';
import { moveTacticToTrash, restoreTrashedTactic } from '../dist/recycle.js';

function fixture(t) {
  const team = { id: crypto.randomUUID(), name: '主队', members: ['队长'] }, tactic = newTactic('Mirage','T','测试战术',team.id);
  let row = { tactic, version: 1, deletedAt: null }, calls = [], fail = null, acquire = true, saveHook = null;
  const seen = new Map();
  const bridge = {
    team, userId: crypto.randomUUID(), rows: [copy(row)],
    list: async () => [copy(row)], get: async () => copy(row),
    acquire: async () => ({ ...copy(row), acquired: acquire, ttl: 90000, holder: '队友' }),
    renew: async () => ({ ttl: 90000, version: row.version }), release: async () => {},
    async save(request) {
      calls.push(copy(request));
      if (saveHook) await saveHook(request);
      if (seen.has(request.operation)) return copy(seen.get(request.operation));
      if (fail === 'before') throw Error('offline');
      if (fail === 'conflict') throw Object.assign(Error('version changed'), { code: '40001' });
      row = { tactic: { ...copy(request.document), history: [] }, version: row.version + 1, deletedAt: request.deleted ? 10 : null };
      seen.set(request.operation, copy(row));
      if (fail === 'after') { fail = null; throw Error('lost response'); }
      return copy(row);
    },
  };
  const store = new CloudBookStore(bridge); t.after(() => store.dispose());
  return { store, bridge, calls, tactic, get row(){return row;}, set row(value){row=value;}, set fail(value){fail=value;}, set acquired(value){acquire=value;}, set saveHook(value){saveHook=value;} };
}

test('cloud save stages asynchronously, waits for acknowledgement, and preserves newer input',async t=>{
  const f=fixture(t),s=f.store,book=s.load();await s.acquire(f.tactic.id);
  let finish,started;const ready=new Promise(resolve=>started=resolve);
  f.saveHook=()=>new Promise(resolve=>{finish=resolve;started();});
  book.tactics[0].title='第一版';s.markDirty();assert.equal(s.save(book),true);assert.equal(s.dirty,true);
  const saving=s.drain();await ready;assert.equal(s.saving,true);
  book.tactics[0].title='继续输入';s.save(book);f.saveHook=null;finish();await saving;
  assert.equal(s.dirty,false);assert.equal(f.calls.length,2);assert.equal(f.calls[0].version,1);assert.equal(f.calls[1].version,2);
  assert.equal(f.row.tactic.title,'继续输入');assert.equal(s.load().tactics[0].title,'继续输入');
});
test('lost network response retries the exact operation without duplicate versions',async t=>{
  const f=fixture(t),s=f.store;await s.acquire(f.tactic.id);const book=s.load();book.tactics[0].title='重试内容';f.fail='after';s.save(book);
  assert.equal(await s.drain(),false);assert.equal(s.dirty,true);assert.equal(book.tactics[0].title,'重试内容');
  assert.equal(await s.retry(),true);assert.equal(s.dirty,false);assert.deepEqual(f.calls[0],f.calls[1]);assert.equal(f.row.version,2);
});
test('server conflict keeps draft and prevents overwrite on reacquisition with newer version',async t=>{
  const f=fixture(t),s=f.store;await s.acquire(f.tactic.id);const book=s.load();book.tactics[0].title='我的草稿';f.fail='conflict';s.save(book);await s.drain();
  f.row={...f.row,version:2,tactic:{...f.row.tactic,title:'队友版本'}};
  assert.equal(await s.retry(),false);assert.equal(s.editable(f.tactic.id),false);assert.equal(book.tactics[0].title,'我的草稿');assert.equal(s.issue.kind,'conflict');
});
test('typing after a lost response never lets the older retry acknowledgement erase newer draft',async t=>{
  const f=fixture(t),s=f.store;await s.acquire(f.tactic.id);const book=s.load();book.tactics[0].title='第一版';f.fail='after';s.save(book);await s.drain();
  book.tactics[0].title='断网后继续输入';s.save(book);assert.equal(await s.drain(),true);
  assert.equal(f.row.tactic.title,'断网后继续输入');assert.equal(s.load().tactics[0].title,'断网后继续输入');
  assert.equal(f.calls.length,3);assert.equal(f.calls[0].operation,f.calls[1].operation);assert.notEqual(f.calls[1].operation,f.calls[2].operation);
});
test('active teammate lease is readonly; stale acquisitions never replace another selection',async t=>{
  const f=fixture(t),s=f.store;f.acquired=false;await s.acquire(f.tactic.id);assert.equal(s.editable(f.tactic.id),false);
  let resolve;f.bridge.acquire=()=>new Promise(r=>resolve=r);
  const pending=s.acquire(f.tactic.id);await s.acquire(null);resolve({...copy(f.row),acquired:true,ttl:90000});await pending;
  assert.equal(s.active,null);assert.equal(s.editable(f.tactic.id),false);
});
test('cloud recycle candidate only appears after acknowledgement, and retry completes a lost delete',async t=>{
  const f=fixture(t),s=f.store;await s.acquire(f.tactic.id);const book=s.load();
  f.fail='after';await assert.rejects(s.commit(current=>moveTacticToTrash(current,f.tactic.id,f.bridge.team.id),f.tactic.id),/lost response/);
  assert.equal(book.tactics.length,1);assert.equal(book.trash.length,0);assert.equal(s.dirty,true);
  assert.equal(await s.retry(),true);assert.equal(s.load().tactics.length,0);assert.equal(s.load().trash.length,1);
  await s.commit(book=>restoreTrashedTactic(book,f.tactic.id,f.bridge.team.id),f.tactic.id);
  assert.equal(s.load().tactics.length,1);assert.equal(s.load().trash.length,0);
});
test('refresh refuses dirty drafts and explicit import copies only chosen source team',async t=>{
  const f=fixture(t),s=f.store;await s.acquire(f.tactic.id);const book=s.load();book.tactics[0].title='未保存';s.save(book);
  await assert.rejects(s.refresh(),/未保存/);await s.drain();
  const other={id:'other',name:'另队',members:[]},source=copy(book);source.teams.push(other);source.tactics.push(newTactic('Nuke','T','不可上传','other'));
  const n=await s.importCopies(source,f.bridge.team.id);assert.equal(n,1);const imported=f.calls.at(-1);
  assert.notEqual(imported.id,f.tactic.id);assert.equal(imported.document.team,f.bridge.team.id);assert.equal(imported.version,0);
  assert.equal(f.calls.some(request=>request.document.title==='不可上传'),false);
});

test('a delayed refresh never replaces tasks typed while its list request was pending',async t=>{
  const f=fixture(t),s=f.store;await s.acquire(f.tactic.id);
  const book=s.load(),baseline=copy(s.baseline.get(f.tactic.id));let finish;
  f.bridge.list=()=>new Promise(resolve=>finish=resolve);
  const refreshing=s.refresh();
  book.tactics[0].steps[0].tasks[0]='刷新期间输入的一号任务';s.markDirty();s.save(book);
  finish([copy(f.row)]);
  await assert.rejects(refreshing,/刷新期间内容已变化/);
  assert.equal(s.load(),book);assert.deepEqual(s.baseline.get(f.tactic.id),baseline);
  assert.equal(s.pending.get(f.tactic.id).record.tactic.steps[0].tasks[0],'刷新期间输入的一号任务');
  book.tactics[0].steps[0].tasks[1]='继续输入的二号任务';s.save(book);await s.drain();
  assert.deepEqual(f.row.tactic.steps[0].tasks.slice(0,2),['刷新期间输入的一号任务','继续输入的二号任务']);
});

test('refresh rejects a stale list even when intervening edits are already acknowledged',async t=>{
  const f=fixture(t),s=f.store;await s.acquire(f.tactic.id);
  const stale=copy(f.row);let finish;f.bridge.list=()=>new Promise(resolve=>finish=resolve);
  const refreshing=s.refresh(),book=s.load();book.tactics[0].title='刷新期间已保存';s.markDirty();s.save(book);await s.drain();
  assert.equal(s.dirty,false);assert.equal(s.saving,false);
  finish([stale]);await assert.rejects(refreshing,/刷新期间内容已变化/);
  assert.equal(s.load().tactics[0].title,'刷新期间已保存');assert.equal(s.baseline.get(f.tactic.id).version,2);
});

test('delete waits for the latest save before building a candidate and freezes further edits',async t=>{
  const f=fixture(t),s=f.store;await s.acquire(f.tactic.id);const book=s.load();
  let finish,started;const ready=new Promise(resolve=>started=resolve);
  f.saveHook=()=>new Promise(resolve=>{finish=resolve;started();});
  book.tactics[0].steps[0].tasks[0]='确认前任务';s.save(book);const saving=s.drain();await ready;
  // Already-accepted newer input must survive acknowledgement of the old request.
  book.tactics[0].steps[0].tasks[0]='刚输入的新任务';s.save(book);
  let built=false;const deleting=s.commit(current=>{built=true;return moveTacticToTrash(current,f.tactic.id,f.bridge.team.id);},f.tactic.id);
  assert.equal(built,false);assert.equal(s.mutating,true);assert.equal(s.editable(f.tactic.id),false);assert.equal(s.save(book),false);
  await assert.rejects(s.commit(current=>current,f.tactic.id),/勿重复/);
  f.saveHook=null;finish();await saving;await deleting;
  assert.equal(built,true);assert.equal(f.calls.length,3);assert.equal(f.calls[2].deleted,true);
  assert.equal(f.calls[2].document.steps[0].tasks[0],'刚输入的新任务');
  assert.equal(s.load().trash[0].tactic.steps[0].tasks[0],'刚输入的新任务');assert.equal(s.mutating,false);
});

test('a failed delete unfreezes the view without displaying an unacknowledged candidate',async t=>{
  const f=fixture(t),s=f.store;await s.acquire(f.tactic.id);const book=s.load();f.fail='before';
  await assert.rejects(s.commit(current=>moveTacticToTrash(current,f.tactic.id,f.bridge.team.id),f.tactic.id),/offline/);
  assert.equal(s.mutating,false);assert.equal(s.load(),book);assert.equal(book.tactics.length,1);assert.equal(book.trash.length,0);
  assert.equal(s.dirty,true);f.fail=null;assert.equal(await s.retry(),true);assert.equal(s.load().trash.length,1);
});
