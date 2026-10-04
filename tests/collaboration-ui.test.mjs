// Actual application execution with a tiny DOM double, NOT browser E2E.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { invitationLink } from '../collaboration/client.js';

async function harness(api, hash = '', origin = 'http://127.0.0.1:4175/') {
  const elements = new Map(), handlers = new Map(), historyCalls = [];
  const node = selector => {
    if (!elements.has(selector)) elements.set(selector, { innerHTML: '', textContent: '', classList: { toggle() {} }, addEventListener() {} });
    return elements.get(selector);
  };
  const document = { querySelector: node, querySelectorAll: () => [], addEventListener: (event, callback) => handlers.set(event, callback) };
  const source = (await readFile(new URL('../collaboration/app.js', import.meta.url), 'utf8')).replace(/^import .*;\n/gm, '');
  const context = vm.createContext({
    document, location: { href: origin + hash, hash, pathname: '/', search: '' },
    history: { replaceState: (...args) => historyCalls.push(args) },
    URL, URLSearchParams, Date, FormData,
    createClient() {}, connectCollaboration: () => api, invitationLink,
    fetch: async () => ({ ok: true, json: async () => ({ enabled: Boolean(api) }) }),
    setTimeout: () => 1, clearTimeout() {}, window: { addEventListener() {} },
  });
  await vm.runInContext(`(async () => {${source}\nglobalThis.qa={load,render,openEditor,closeEditor,get user(){return user;},get teams(){return teams;}};})()`, context);
  return { node, qa: context.qa, historyCalls, window: context.window,
    async click(action) { handlers.get('click')({ target: { closest: () => ({ dataset: { action }, disabled: false }) } }); await new Promise(resolve=>setImmediate(resolve)); },
  };
}

test('unconfigured accounts cannot offer demo login and incoming bearer link is removed', async () => {
  const h = await harness(null, '#invite=' + 'a'.repeat(64));
  assert.match(h.node('#app').innerHTML, /独立账号尚未启用/);
  assert.doesNotMatch(h.node('#app').innerHTML, /auth-form|team-form/);
  assert.equal(h.qa.user, null); assert.equal(h.qa.teams.length, 0);
  assert.deepEqual(h.historyCalls[0], [null, '', '/']);
});

test('changing account clears previous team and invitation data even when next load fails', async () => {
  let identity = { id: 'A', email: 'a@example.com' }, fail = false;
  const api = {
    user: async () => identity,
    teams: async () => { if (fail) throw new Error('offline'); return [{ id: 'team-A', name: '<主队>', captain_id: 'A', memberCount: 1 }]; },
    members: async () => [{ user_id: 'A', name: '<队员>' }], invitations: async () => [], onAuthChange() {},
  };
  const h = await harness(api);
  assert.match(h.node('#app').innerHTML, /&lt;主队&gt;/);
  assert.match(h.node('#app').innerHTML, /&lt;队员&gt;/);
  assert.match(h.node('#app').innerHTML, /创建邀请链接/);
  identity = { id: 'B', email: 'b@example.com' }; fail = true;
  await assert.rejects(h.qa.load(), /offline/);
  assert.equal(h.qa.user.id, 'B'); assert.equal(h.qa.teams.length, 0);
  assert.doesNotMatch(h.node('#app').innerHTML, /team-A|主队|创建邀请链接/);
  assert.match(h.node('#app').innerHTML, /团队信息读取失败/);
});

test('ordinary members have no management controls; signout clears account data', async () => {
  let identity = { id: 'B', email: 'b@example.com' };
  const api = {
    user: async () => identity,
    teams: async () => [{ id: 'team-A', name: '主队', captain_id: 'A', memberCount: 2 }],
    members: async () => [{ user_id: 'A', name: '队长' }, { user_id: 'B', name: '成员' }],
    invitations: async () => { throw new Error('Must not read captain-only invitations'); }, onAuthChange() {},
  };
  const h = await harness(api);
  assert.doesNotMatch(h.node('#app').innerHTML, /data-remove|创建邀请链接/);
  assert.match(h.node('#app').innerHTML, /打开团队战术库/);
  identity = null; await h.qa.load();
  assert.equal(h.node('#account').innerHTML, ''); assert.equal(h.qa.teams.length, 0);
  assert.match(h.node('#app').innerHTML, /auth-form/); assert.doesNotMatch(h.node('#app').innerHTML, /主队/);
});

test('one team entry opens the same-origin cloud editor; logout destroys its team bridge',async()=>{
  let identity={id:'B',email:'b@example.com'};
  const api={user:async()=>identity,teams:async()=>[{id:'team-A',name:'主队',captain_id:'A',memberCount:2}],members:async()=>[],onAuthChange(){},
    listTactics:async()=>[],getTactic(){},acquireTactic(){},renewTactic(){},releaseTactic(){},saveTactic(){}};
  const h=await harness(api);await h.qa.openEditor();
  assert.equal(h.node('#tactic-editor').src,'/editor.html?cloud=1');assert.equal(h.node('#editor-space').hidden,false);
  assert.equal(h.window.__cs2Cloud.team.id,'team-A');assert.equal(h.window.__cs2Cloud.userId,'B');
  identity=null;await h.qa.load();assert.equal(h.window.__cs2Cloud,undefined);assert.equal(h.node('#editor-space').hidden,true);
  assert.equal(h.node('#tactic-editor').src,'about:blank');
});

test('loopback previews refuse to create invitations that friends cannot open',async()=>{
  let created=0;
  const api={user:async()=>({id:'A',email:'a@example.com'}),teams:async()=>[{id:'team-A',name:'主队',captain_id:'A',memberCount:1}],
    members:async()=>[],invitations:async()=>[],onAuthChange(){},createInvite:async()=>{++created;throw Error('must not create');}};
  for(const origin of ['http://127.0.0.1:4175/','http://localhost:4173/','http://[::1]:4173/']){
    const h=await harness(api,'',origin);await h.click('invite');
    assert.match(h.node('#notice').textContent,/本机预览/);assert.match(h.node('#notice').textContent,/无需重建团队/);
  }
  assert.equal(created,0);
});

test('public-site invitation creation keeps the public origin and fragment token',async()=>{
  let created=0;const token='b'.repeat(64);
  const api={user:async()=>({id:'A',email:'a@example.com'}),teams:async()=>[{id:'team-A',name:'主队',captain_id:'A',memberCount:1}],
    members:async()=>[],invitations:async()=>[],onAuthChange(){},createInvite:async()=>{++created;return{id:'invite',token,expires_at:'2026-10-11T00:00:00Z'};}};
  const h=await harness(api,'','https://example.com/');await h.click('invite');
  assert.equal(created,1);assert.match(h.node('#app').innerHTML,new RegExp('https://example.com/#invite='+token));
  assert.match(h.node('#notice').textContent,/邀请已创建/);
});
