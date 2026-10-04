import { publicConfig } from './config.js';

export class CollaborationError extends Error {
  constructor(message, code = 'unavailable') { super(message); this.code = code; }
}
const messages = {
  '28000': '请先登录，或重新登录后重试。',
  '42501': '你没有这项操作的权限，或已不在这个团队中。',
  '22023': '邀请已失效、已使用或内容不符合要求。',
  '23505': '这项操作已经完成，请刷新团队列表。',
  '23514': '名称或成员数量超出限制。',
  '40001': '云端版本已变化。当前草稿已保留，请导出后重新读取，不能覆盖队友的修改。',
  '55P03': '编辑权已失效或被其他页面持有。当前草稿已保留，请重新申请编辑。',
  PGRST202: '云端战术尚未初始化，请让队长运行新增的数据库脚本。',
  invalid_credentials: '邮箱或密码不正确。',
  email_not_confirmed: '请先在邮件中验证邮箱，再登录。',
  over_email_send_rate_limit: '邮件发送过于频繁，请稍后重试。',
  weak_password: '密码不符合要求，请使用更长、更复杂的密码。',
};
function result(value) {
  if (value.error) throw new CollaborationError(messages[value.error.code] || '操作未完成，请检查网络和账号服务配置后重试。', value.error.code);
  return value.data;
}

// Inject the official SDK constructor. No home-grown password/session protocol.
export function connectCollaboration(config, createClient) {
  const settings = publicConfig(config);
  if (!settings.enabled) return null;
  const sdk = createClient(settings.url, settings.key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce', storageKey: 'cs2-collaboration-auth-v1' },
  });
  const rpc = async (name, args) => result(await sdk.rpc(name, args));
  return {
    async user() {
      const { data, error } = await sdk.auth.getUser();
      if (error?.name === 'AuthSessionMissingError' || error?.code === 'session_not_found') return null;
      return result({ data, error }).user;
    },
    async signIn(email, password) { return result(await sdk.auth.signInWithPassword({ email, password })); },
    async signUp(email, password, displayName, redirectTo) {
      return result(await sdk.auth.signUp({ email, password, options: { data: { display_name: displayName }, emailRedirectTo: redirectTo } }));
    },
    async signOut() { result(await sdk.auth.signOut({ scope: 'local' })); },
    onAuthChange(listener) {
      const { data } = sdk.auth.onAuthStateChange((event, session) => listener(event, session?.user?.id ?? null));
      return () => data.subscription.unsubscribe();
    },
    async teams() {
      await rpc('tb_ensure_profile');
      const [teams, members] = await Promise.all([
        sdk.from('tb_teams').select('id,name,captain_id,created_at').order('created_at'),
        sdk.from('tb_members').select('team_id,user_id,joined_at'),
      ]);
      const rows = result(teams), memberships = result(members);
      return rows.map(team => ({ ...team, memberCount: memberships.filter(member => member.team_id === team.id).length }));
    },
    async members(teamId) {
      const rows = result(await sdk.from('tb_members').select('user_id,joined_at').eq('team_id', teamId).order('joined_at'));
      if (!rows.length) return [];
      const names = result(await sdk.from('tb_profiles').select('id,display_name').in('id', rows.map(row => row.user_id)));
      return rows.map(row => ({ ...row, name: names.find(name => name.id === row.user_id)?.display_name || '队员' }));
    },
    async invitations(teamId) {
      return result(await sdk.from('tb_invites').select('id,team_id,created_at,expires_at,redeemed_at,revoked_at').eq('team_id', teamId).order('created_at', { ascending: false }));
    },
    createTeam: name => rpc('tb_create_team', { p_name: name }),
    createInvite: teamId => rpc('tb_create_invite', { p_team: teamId }),
    redeemInvite: token => rpc('tb_redeem_invite', { p_token: token }),
    revokeInvite: id => rpc('tb_revoke_invite', { p_id: id }),
    removeMember: (teamId, userId) => rpc('tb_remove_member', { p_team: teamId, p_user: userId }),
    listTactics: teamId => rpc('tb_list_tactics', { p_team: teamId }),
    getTactic: (teamId, id) => rpc('tb_get_tactic', { p_team: teamId, p_id: id }),
    acquireTactic: (teamId, id, session) => rpc('tb_acquire_tactic', { p_team: teamId, p_id: id, p_session: session }),
    renewTactic: (teamId, id, session) => rpc('tb_renew_tactic', { p_team: teamId, p_id: id, p_session: session }),
    releaseTactic: (teamId, id, session) => rpc('tb_release_tactic', { p_team: teamId, p_id: id, p_session: session }),
    saveTactic: (teamId, request) => rpc('tb_save_tactic', {
      p_team: teamId, p_id: request.id, p_session: request.session, p_version: request.version,
      p_document: request.document, p_deleted: request.deleted, p_operation: request.operation,
      p_import_history: request.importHistory ?? null,
    }),
  };
}

// Invitation is deliberately in the URL fragment, not a server log/referrer query.
export function invitationLink(base, token) {
  if (!/^[0-9a-f]{64}$/.test(token)) throw new CollaborationError('邀请内容无效。');
  const url = new URL(base); url.search = ''; url.hash = `invite=${token}`;
  return url.href;
}
