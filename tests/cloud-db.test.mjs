import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { newTactic, copy, validateBackup } from '../dist/model.js';

test('cloud tactics: real PostgreSQL permissions, versions, leases and recovery', async t => {
  const db = new PGlite(); t.after(() => db.close());
  await db.exec(`create role anon nologin; create role authenticated nologin;
    create schema auth; create table auth.users(id uuid primary key,raw_user_meta_data jsonb not null default '{}');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema auth,public to anon,authenticated; grant execute on function auth.uid() to anon,authenticated;`);
  const captain = '11111111-1111-4111-8111-111111111111', member = '22222222-2222-4222-8222-222222222222', outsider = '33333333-3333-4333-8333-333333333333';
  for (const id of [captain,member,outsider]) await db.query('insert into auth.users values($1,$2)',[id,{display_name:'队员'}]);
  for (const name of ['202610040001_accounts_teams.sql','202610040002_cloud_tactics.sql']) await db.exec(await readFile(new URL('../supabase/migrations/'+name,import.meta.url),'utf8'));
  const as = (user,sql,params=[],role='authenticated') => db.transaction(async tx => {
    await tx.exec('set local role '+role); await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[user??'']); return tx.query(sql,params);
  });
  const value = r => Object.values(r.rows[0])[0];
  const team = value(await as(captain,'select tb_create_team($1)',['主队']));
  const token = value(await as(captain,'select tb_create_invite($1)',[team])).token;
  await as(member,'select tb_redeem_invite($1)',[token]);
  const session = crypto.randomUUID(), secondSession = crypto.randomUUID();
  const tactic = newTactic('Mirage','T','协同爆弹',team);
  const save = (user,doc,version,op=crypto.randomUUID(),deleted=false,s=session,history=null) => as(user,
    'select tb_save_tactic($1,$2,$3,$4,$5,$6,$7,$8)',[team,doc.id,s,version,doc,deleted,op,history]).then(value);
  const acquire = (user,s=session) => as(user,'select tb_acquire_tactic($1,$2,$3)',[team,tactic.id,s]).then(value);
  let row;
  await t.test('create is atomic, server author/history override client claims',async()=>{
    const forged = copy(tactic); forged.history=[{by:'队长',data:{bad:true}}];
    row = await save(member,forged,0);
    assert.equal(row.version,1);assert.equal(row.tactic.history.length,1);
    assert.match(row.tactic.history[0].by,new RegExp(member));assert.ok(row.tactic.updated>0);
    validateBackup({schema:2,teams:[{id:team,name:'主队',members:[]}],tactics:[row.tactic],trash:[]});
  });
  await t.test('anonymous/outsider/direct-table access cannot read or mutate tactics',async()=>{
    await assert.rejects(as(null,'select tb_list_tactics($1)',[team],'anon'),e=>e.code==='42501');
    await assert.rejects(as(outsider,'select tb_list_tactics($1)',[team]),e=>e.code==='42501');
    await assert.rejects(save(outsider,tactic,0),e=>e.code==='42501');
    await assert.rejects(as(member,'select * from tb_tactics'),e=>e.code==='42501');
    await assert.rejects(as(member,'update tb_tactics set version=100'),e=>e.code==='42501');
    const list=value(await as(member,'select tb_list_tactics($1)',[team]));assert.equal(list.length,1);assert.deepEqual(list[0].tactic.history,[]);
  });
  await t.test('another player or tab cannot steal an active lease or write with a guessed session',async()=>{
    assert.equal((await acquire(captain,secondSession)).acquired,false);
    assert.equal((await acquire(member,secondSession)).acquired,false);
    await assert.rejects(save(captain,tactic,1,crypto.randomUUID(),false,secondSession),e=>e.code==='55P03');
    await assert.rejects(save(member,tactic,1,crypto.randomUUID(),false,secondSession),e=>e.code==='55P03');
    assert.equal((await acquire(member)).acquired,true);
  });
  await t.test('lost-response retry is idempotent; stale or modified operation cannot overwrite',async()=>{
    tactic.title='已保存修改';const op=crypto.randomUUID();row=await save(member,tactic,1,op);
    assert.equal(row.version,2);assert.equal((await save(member,tactic,1,op)).version,2);
    await assert.rejects(save(member,{...tactic,title:'伪重试'},1,op),e=>e.code==='40001');
    await assert.rejects(save(member,tactic,1),e=>e.code==='40001');
    assert.equal(value(await as(captain,'select tb_get_tactic($1,$2)',[team,tactic.id])).tactic.title,'已保存修改');
  });
  await t.test('expired lease cannot renew/write; another user can acquire after expiry',async()=>{
    await db.query("update tb_tactics set lease_until=now()-interval '1 second' where team_id=$1 and id=$2",[team,tactic.id]);
    await assert.rejects(as(member,'select tb_renew_tactic($1,$2,$3)',[team,tactic.id,session]),e=>e.code==='55P03');
    await assert.rejects(save(member,tactic,2),e=>e.code==='55P03');
    assert.equal((await acquire(captain,secondSession)).acquired,true);
    await as(captain,'select tb_release_tactic($1,$2,$3)',[team,tactic.id,secondSession]);
    assert.equal((await acquire(member)).acquired,true);
  });
  await t.test('trash/restore keep the document and history; stale saves cannot resurrect a deletion',async()=>{
    row=await save(member,tactic,2,crypto.randomUUID(),true);assert.ok(row.deletedAt);assert.equal(row.version,3);
    await assert.rejects(save(member,tactic,2),e=>e.code==='40001');
    row=await save(member,tactic,3);assert.equal(row.deletedAt,null);assert.equal(row.version,4);
    assert.equal(row.tactic.history[0].label,'从回收站恢复');assert.equal(row.tactic.steps[0].id,tactic.steps[0].id);
  });
  await t.test('server validates malicious arrays/coordinates/identity before any write',async()=>{
    for (const bad of [{...tactic,team:crypto.randomUUID()},{...tactic,roles:null},{...tactic,steps:[]},{...tactic,title:''},
      {...tactic,steps:[{...tactic.steps[0],marks:[{id:'x',kind:'route',role:9,floor:'upper',x:1,y:1}]}]}]) {
      await assert.rejects(save(member,bad,4));
    }
    assert.equal(value(await as(member,'select tb_get_tactic($1,$2)',[team,tactic.id])).version,4);
  });
  await t.test('history import creates copies only and labels historical authors unverified',async()=>{
    const imported=newTactic('Nuke','T','导入副本',team);const {history,...data}=copy(imported);
    const result=await save(member,imported,0,crypto.randomUUID(),true,session,[{id:'old',at:1,by:'队长',label:'旧版本',data}]);
    assert.equal(result.tactic.history[1].by,'导入记录（作者未验证）');assert.ok(result.deletedAt);
    await assert.rejects(save(member,imported,1,crypto.randomUUID(),false,session,[]),e=>e.code==='22023');
  });
  await t.test('membership revocation immediately prevents read, renew and save despite previous lease',async()=>{
    await as(captain,'select tb_remove_member($1,$2)',[team,member]);
    await assert.rejects(as(member,'select tb_get_tactic($1,$2)',[team,tactic.id]),e=>e.code==='42501');
    await assert.rejects(as(member,'select tb_renew_tactic($1,$2,$3)',[team,tactic.id,session]),e=>e.code==='42501');
    await assert.rejects(save(member,tactic,4),e=>e.code==='42501');
  });
});
