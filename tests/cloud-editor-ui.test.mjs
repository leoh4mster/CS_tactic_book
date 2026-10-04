// Execute the real editor and bridge with a DOM double; NOT browser E2E.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import * as model from '../dist/model.js';
import * as local from '../dist/storage.js';
import * as backup from '../dist/backup.js';
import * as recycle from '../dist/recycle.js';
import { CloudBookStore } from '../dist/cloud-store.js';
import { callouts } from '../dist/callouts.js';

async function harness(t) {
  const team={id:crypto.randomUUID(),name:'真实团队',members:['队员']};
  const tactic=model.newTactic('Mirage','T','云端测试',team.id);let row={tactic,version:1,deletedAt:null};
  const bridge={team,userId:crypto.randomUUID(),rows:[model.copy(row)],
    acquire:async()=>({...model.copy(row),acquired:true,ttl:90000}),list:async()=>[model.copy(row)],get:async()=>model.copy(row),
    renew:async()=>({ttl:90000,version:row.version}),release:async()=>{},leave(){},
    save:async request=>{row={tactic:{...model.copy(request.document),history:[]},version:row.version+1,deletedAt:request.deleted?1:null};return model.copy(row);}};
  const nodes=new Map(),handlers=new Map();
  const node=selector=>{if(!nodes.has(selector))nodes.set(selector,{innerHTML:'',textContent:'',open:false,dataset:{},
    classList:{toggle(){},add(){},remove(){}},setAttribute(){},insertAdjacentHTML(){},prepend(){},remove(){},
    showModal(){this.open=true;},close(){this.open=false;}});return nodes.get(selector);};
  let restoreButtons=[];
  const document={querySelector:node,querySelectorAll(selector){
    if(selector==='[data-recycle-restore]'){restoreButtons=[...node('#dialog').innerHTML.matchAll(/data-recycle-restore="([^"]+)"/g)].map(m=>({dataset:{recycleRestore:m[1]}}));return restoreButtons;}return[];
  },createElement:()=>node('created'),addEventListener:(e,f)=>handlers.set(e,f)};
  const window={parent:{__cs2Cloud:bridge},addEventListener(){},get localStorage(){throw Error('Cloud editor must not read local tactics');}};
  const context=vm.createContext({...model,...local,...backup,...recycle,CloudBookStore,callouts,window,document,
    location:{search:'?cloud=1'},URLSearchParams,navigator:{},matchMedia:()=>({matches:false,addEventListener(){}}),
    setTimeout:()=>1,clearTimeout(){},queueMicrotask,structuredClone,crypto,FormData});
  const source=readFileSync(new URL('../dist/app.js',import.meta.url),'utf8').replace(/^import .*;\n/gm,'');
  vm.runInContext(source+'\nglobalThis.qa={actions,state,storage,get book(){return db;},changed,step};',context);
  t.after(()=>context.qa.storage.dispose());await new Promise(resolve=>setImmediate(resolve));
  return {qa:context.qa,node,handlers,bridge,get buttons(){return restoreButtons;},get row(){return row;}};
}
test('cloud editor uses real team data without loading local examples; tasks save and new steps only keep positions',async t=>{
  const h=await harness(t),{qa}=h;assert.equal(qa.state.lock,false);assert.equal(qa.book.teams[0].name,'真实团队');assert.equal(qa.book.tactics.length,1);
  qa.book.tactics[0].steps[0].marks=[{id:crypto.randomUUID(),kind:'player',role:2,floor:'upper',x:50,y:100},{id:crypto.randomUUID(),kind:'route',role:2,floor:'upper',x:50,y:100,x2:100,y2:200}];
  qa.book.tactics[0].steps[0].tasks[2]='原步骤任务';qa.changed();await qa.storage.drain();
  qa.actions['add-step']();await qa.storage.drain();
  assert.equal(qa.book.tactics[0].steps.length,2);assert.deepEqual(Array.from(qa.step().tasks),['','','','','']);
  assert.equal(qa.step().marks.length,1);assert.equal(qa.step().marks[0].role,2);assert.equal(h.row.tactic.steps[0].tasks[2],'原步骤任务');
});
test('real cloud editor deletion and restoration reach server before replacing displayed content',async t=>{
  const h=await harness(t),id=h.qa.state.id;
  h.qa.actions['delete-tactic']();assert.equal(h.qa.book.tactics.length,1);await h.node('#confirm-delete-tactic').onclick();
  assert.equal(h.qa.book.tactics.length,0);assert.equal(h.qa.book.trash.length,1);assert.ok(h.row.deletedAt);
  h.qa.actions.recycle();await h.buttons[0].onclick();
  assert.equal(h.qa.book.tactics.length,1);assert.equal(h.qa.book.trash.length,0);assert.equal(h.qa.state.id,id);assert.equal(h.row.deletedAt,null);
});

test('dismissing a pending delete cannot resume typing or roll the trashed tasks back',async t=>{
  const h=await harness(t),{qa}=h,original=h.bridge.save;let finish,started;
  const ready=new Promise(resolve=>started=resolve);let first=true;
  h.bridge.save=async request=>{if(first){first=false;await new Promise(resolve=>{finish=resolve;started();});}return original(request);};
  qa.step().tasks[0]='旧任务';qa.changed();const saving=qa.storage.drain();await ready;
  qa.step().tasks[0]='新任务';qa.changed();qa.actions['delete-tactic']();
  const deleting=h.node('#confirm-delete-tactic').onclick();assert.equal(qa.state.lock,true);
  qa.actions.close();assert.equal(h.node('#dialog').open,false);
  h.handlers.get('input')({target:{id:'',dataset:{task:'0'},value:'不应被接受的输入',matches:()=>true}});
  assert.equal(qa.step().tasks[0],'新任务');
  finish();await saving;await deleting;
  assert.equal(qa.book.trash[0].tactic.steps[0].tasks[0],'新任务');assert.equal(h.row.tactic.steps[0].tasks[0],'新任务');
});
