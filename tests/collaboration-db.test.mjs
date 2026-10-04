import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

// Real PostgreSQL/WASM, with a small simulated Supabase auth schema/claim. It does
// not test GoTrue, mail delivery, PostgREST, two DB connections or real accounts.
test('PostgreSQL team permissions and transactional invitation lifecycle', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon nologin; create role authenticated nologin;
    create schema auth;
    create table auth.users(id uuid primary key, raw_user_meta_data jsonb not null default '{}');
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;
    grant usage on schema auth, public to anon, authenticated;
    grant execute on function auth.uid() to anon, authenticated;
  `);
  const ids = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', '44444444-4444-4444-8444-444444444444'];
  for (let i = 0; i < ids.length; i++) await db.query('insert into auth.users values($1, $2)', [ids[i], { display_name: `队员 ${i + 1}`, role: 'captain' }]);
  const migration = await readFile(new URL('../supabase/migrations/202610040001_accounts_teams.sql', import.meta.url), 'utf8');
  await db.exec(migration);
  const [captain, member, outsider, fourth] = ids;
  async function as(user, sql, params = [], role = 'authenticated') {
    return db.transaction(async tx => {
      await tx.exec(`set local role ${role}`);
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user ?? '']);
      return tx.query(sql, params);
    });
  }
  const value = result => Object.values(result.rows[0])[0];
  const createInvite = async team => value(await as(captain, 'select public.tb_create_invite($1)', [team]));
  let team, other, usedInvite;
  await t.test('team creator is captain; membership and profile commit together', async () => {
    team = value(await as(captain, 'select public.tb_create_team($1)', [' 主队 ']));
    const rows = (await as(captain, 'select * from public.tb_teams')).rows;
    assert.equal(rows.length, 1); assert.equal(rows[0].name, '主队'); assert.equal(rows[0].captain_id, captain);
    assert.equal((await as(captain, 'select * from public.tb_members')).rows.length, 1);
    assert.equal((await as(captain, 'select * from public.tb_profiles')).rows[0].display_name, '队员 1');
    await assert.rejects(as(captain, 'select public.tb_create_team($1)', [' ']), error => error.code === '22023');
  });
  await t.test('anonymous/no-identity calls and direct permission bypasses are rejected', async () => {
    await assert.rejects(as(captain, 'select * from public.tb_teams', [], 'anon'), error => error.code === '42501');
    await assert.rejects(as(captain, 'select public.tb_create_team($1)', ['hack'], 'anon'), error => error.code === '42501');
    await assert.rejects(as(null, 'select public.tb_create_team($1)', ['hack']), error => error.code === '28000');
    await assert.rejects(as(outsider, 'insert into public.tb_members(team_id,user_id) values($1,$2)', [team, outsider]), error => error.code === '42501');
    await assert.rejects(as(captain, 'update public.tb_teams set captain_id=$1 where id=$2', [outsider, team]), error => error.code === '42501');
    await assert.rejects(as(captain, 'delete from public.tb_members where team_id=$1', [team]), error => error.code === '42501');
  });
  await t.test('one account has multiple teams; cross-team rows/profiles are invisible', async () => {
    value(await as(captain, 'select public.tb_create_team($1)', ['训练队']));
    other = value(await as(outsider, 'select public.tb_create_team($1)', ['其他队']));
    assert.equal((await as(captain, 'select * from public.tb_teams')).rows.length, 2);
    assert.deepEqual((await as(outsider, 'select * from public.tb_teams')).rows.map(row => row.id), [other]);
    assert.equal((await as(outsider, 'select * from public.tb_members where team_id=$1', [team])).rows.length, 0);
    assert.equal((await as(outsider, 'select * from public.tb_profiles where id=$1', [captain])).rows.length, 0);
  });
  await t.test('invites persist only hashes; captain opening a link does not consume it', async () => {
    usedInvite = await createInvite(team);
    assert.match(usedInvite.token, /^[0-9a-f]{64}$/);
    const stored = (await db.query('select * from public.tb_invites where id=$1', [usedInvite.id])).rows[0];
    assert.notEqual(stored.token_hash, usedInvite.token);
    assert.equal(JSON.stringify(stored).includes(usedInvite.token), false);
    await assert.rejects(as(captain, 'select token_hash from public.tb_invites'), error => error.code === '42501');
    assert.equal(value(await as(captain, 'select public.tb_redeem_invite($1)', [usedInvite.token])), team);
    assert.equal((await db.query('select redeemed_at from public.tb_invites where id=$1', [usedInvite.id])).rows[0].redeemed_at, null);
  });
  await t.test('redeem is one atomic membership+consumption operation; repeat is rejected', async () => {
    assert.equal(value(await as(member, 'select public.tb_redeem_invite($1)', [usedInvite.token])), team);
    assert.equal((await as(member, 'select * from public.tb_members where team_id=$1', [team])).rows.length, 2);
    assert.equal((await as(member, 'select * from public.tb_profiles')).rows.length, 2);
    await assert.rejects(as(outsider, 'select public.tb_redeem_invite($1)', [usedInvite.token]), error => error.code === '22023');
    assert.equal((await db.query('select * from public.tb_members where user_id=$1 and team_id=$2', [outsider, team])).rows.length, 0);
  });
  await t.test('client role metadata does not authorize a member to administer teams', async () => {
    await assert.rejects(as(member, 'select public.tb_create_invite($1)', [team]), error => error.code === '42501');
    await assert.rejects(as(member, 'select public.tb_remove_member($1,$2)', [team, captain]), error => error.code === '42501');
    await assert.rejects(as(member, 'select public.tb_revoke_invite($1)', [usedInvite.id]), error => error.code === '42501');
    assert.equal((await as(member, 'select id from public.tb_invites')).rows.length, 0);
    await assert.rejects(as(captain, 'select public.tb_remove_member($1,$2)', [team, captain]), error => error.code === '22023');
  });
  await t.test('revoked/expired/invalid invitations cannot create any membership', async () => {
    const revoked = await createInvite(team), expired = await createInvite(team);
    await as(captain, 'select public.tb_revoke_invite($1)', [revoked.id]);
    await db.query("update public.tb_invites set created_at=now()-interval '10 days',expires_at=now()-interval '1 day' where id=$1", [expired.id]);
    for (const token of [revoked.token, expired.token, '', 'x'.repeat(64), '0'.repeat(64)]) {
      await assert.rejects(as(fourth, 'select public.tb_redeem_invite($1)', [token]), error => error.code === '22023');
    }
    assert.equal((await db.query('select * from public.tb_members where user_id=$1', [fourth])).rows.length, 0);
  });
  await t.test('invitation limits reject extra creation without damaging current invitations', async () => {
    const capped = value(await as(captain, 'select public.tb_create_team($1)', ['邀请限额队']));
    for (let i = 0; i < 32; i++) await createInvite(capped);
    await assert.rejects(createInvite(capped), error => error.code === '23514');
    assert.equal((await db.query('select * from public.tb_invites where team_id=$1', [capped])).rows.length, 32);
  });
  await t.test('removed member loses access immediately and old unused links cannot re-add them', async () => {
    const old = await createInvite(team);
    await as(captain, 'select public.tb_remove_member($1,$2)', [team, member]);
    assert.equal((await as(member, 'select * from public.tb_teams where id=$1', [team])).rows.length, 0);
    assert.equal((await as(member, 'select * from public.tb_members where team_id=$1', [team])).rows.length, 0);
    assert.equal((await as(member, 'select * from public.tb_profiles where id=$1', [captain])).rows.length, 0);
    await assert.rejects(as(member, 'select public.tb_redeem_invite($1)', [old.token]), error => error.code === '22023');
    await assert.rejects(as(member, 'select public.tb_create_invite($1)', [team]), error => error.code === '42501');
    assert.equal(value(await as(member, 'select public.tb_redeem_invite($1)', [(await createInvite(team)).token])), team);
  });
});
