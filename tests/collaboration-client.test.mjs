import test from 'node:test';
import assert from 'node:assert/strict';
import { publicConfig } from '../collaboration/config.js';
import { connectCollaboration, invitationLink } from '../collaboration/client.js';
const config = { url: 'https://example.supabase.co', key: 'sb_publishable_test_only' };

test('independent accounts fail closed without configuration; admin keys cannot enter the browser', () => {
  assert.deepEqual(publicConfig(), { enabled: false });
  assert.equal(connectCollaboration({}, () => { throw new Error('Must not connect'); }), null);
  for (const key of ['sb_secret_admin', 'anything', `eyJhbGciOiJub25lIn0.${btoa(JSON.stringify({ role: 'service_role' }))}.signature`]) {
    assert.throws(() => publicConfig({ ...config, key }), /公钥/);
  }
  assert.throws(() => publicConfig({ url: config.url }), /不完整/);
  for (const url of ['http://remote.example', 'https://user:password@example.com', 'https://example.com/path', 'https://example.com?token=x']) {
    assert.throws(() => publicConfig({ ...config, url }), /HTTPS/);
  }
  assert.equal(publicConfig({ ...config, url: 'http://127.0.0.1:54321' }).enabled, true);
  const key = `header.${btoa(JSON.stringify({ role: 'anon' })).replace(/=/g, '')}.signature`;
  assert.equal(publicConfig({ ...config, key }).key, key);
});

test('auth uses official client semantics and registration without session is not a fake login', async () => {
  const calls = [], sdk = {
    auth: {
      getUser: async () => ({ data: { user: null }, error: { name: 'AuthSessionMissingError' } }),
      signUp: async args => { calls.push(['signup', args]); return { data: { user: { id: 'pending' }, session: null }, error: null }; },
      signInWithPassword: async args => { calls.push(['login', args]); return { error: { code: 'invalid_credentials' } }; },
      signOut: async args => { calls.push(['logout', args]); return { error: null }; },
      onAuthStateChange: callback => { calls.push(['listener', callback]); return { data: { subscription: { unsubscribe() { calls.push(['unsubscribe']); } } } }; },
    },
  };
  const api = connectCollaboration(config, (...args) => { calls.push(['init', args]); return sdk; });
  assert.equal(calls[0][1][2].auth.storageKey, 'cs2-collaboration-auth-v1');
  assert.equal(calls[0][1][2].auth.flowType, 'pkce');
  assert.equal(await api.user(), null);
  const registration = await api.signUp('player@example.com', 'local-test-only', '队员', 'http://127.0.0.1:4175/');
  assert.equal(registration.session, null);
  assert.equal(calls[1][1].options.data.display_name, '队员');
  await assert.rejects(api.signIn('player@example.com', 'wrong'), error => error.code === 'invalid_credentials');
  await api.signOut(); assert.deepEqual(calls[3], ['logout', { scope: 'local' }]);
  let event; const stop = api.onAuthChange(value => { event = value; });
  calls[4][1]('SIGNED_OUT', { access_token: 'not-forwarded' });
  assert.equal(event, 'SIGNED_OUT'); stop(); assert.equal(calls[5][0], 'unsubscribe');
});

test('team mutations target permission-checked RPCs and errors never become demo data', async () => {
  const calls = [], sdk = {
    rpc: async (name, args) => { calls.push([name, args]); return { data: null, error: { code: '42501' } }; },
  };
  const api = connectCollaboration(config, () => sdk);
  await assert.rejects(api.removeMember('team-id', 'member-id'), error => error.code === '42501' && /权限/.test(error.message));
  assert.deepEqual(calls[0], ['tb_remove_member', { p_team: 'team-id', p_user: 'member-id' }]);
  await assert.rejects(api.teams(), /权限/);
  assert.equal(calls[1][0], 'tb_ensure_profile');
  await assert.rejects(api.redeemInvite('token'), /权限/);
  assert.deepEqual(calls[2], ['tb_redeem_invite', { p_token: 'token' }]);
});

test('invitation URLs use fragments and discard earlier query/fragment secrets', () => {
  const token = 'a'.repeat(64), link = new URL(invitationLink('https://example.com/?code=old#old', token));
  assert.equal(link.search, ''); assert.equal(link.hash, `#invite=${token}`);
  assert.throws(() => invitationLink('https://example.com/', '<script>'), /无效/);
});
