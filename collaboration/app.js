import { createClient } from '@supabase/supabase-js';
import { connectCollaboration, invitationLink } from './client.js';

const app = document.querySelector('#app'), account = document.querySelector('#account'), notice = document.querySelector('#notice');
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const base = new URL('/', location.href).href;
const localPreview = ['localhost', '127.0.0.1', '[::1]'].includes(new URL(base).hostname);
const incoming = new URLSearchParams(location.hash.slice(1)).get('invite');
let pendingInvite = /^[0-9a-f]{64}$/.test(incoming ?? '') ? incoming : '';
// Remove a bearer invitation from the address bar before doing any remote request.
// PKCE confirmation uses ?code=, which must remain for the official Auth SDK.
if (incoming !== null) history.replaceState(null, '', location.pathname + location.search);
let api, user = null, teams = [], selected = null, members = [], invitations = [], issued = null;
let mode = 'login', busy = false, loading = false, loadFailed = false, loadGeneration = 0, refreshTimer;
let editorGeneration = 0, editorUserId = null;
const authDraft = { email: '', name: '' };
const date = value => new Date(value).toLocaleString('zh-CN', { hour12: false });
function message(text, error = false) { notice.textContent = text; notice.classList.toggle('error', error); }
function buttonsDisabled(disabled) { document.querySelectorAll('button').forEach(button => { button.disabled = disabled; }); }
function closeEditor(force = false) {
  const frame = document.querySelector('#tactic-editor');
  if (!force && frame?.contentWindow?.__cs2Editor?.dirty() && !confirm('有尚未保存的战术修改。请先在编辑器中导出备份；仍要离开吗？')) return false;
  ++editorGeneration;
  frame?.contentWindow?.__cs2Editor?.dispose();
  if (frame) frame.src = 'about:blank';
  const space = document.querySelector('#editor-space'); if (space) space.hidden = true;
  delete window.__cs2Cloud; editorUserId = null; return true;
}
async function openEditor() {
  const team = teams.find(row => row.id === selected);
  if (!team || !user) return;
  const generation = ++editorGeneration, identity = user.id;
  const rows = await api.listTactics(team.id);
  if (generation !== editorGeneration || user?.id !== identity) return;
  // Same-origin bridge, not postMessage and never a password/token in the frame.
  // Every operation remains authorized independently in PostgreSQL.
  window.__cs2Cloud = {
    team: { id: team.id, name: team.name, members: members.map(member => member.name) },
    userId: identity, rows,
    list: () => api.listTactics(team.id), get: id => api.getTactic(team.id, id),
    acquire: (id, session) => api.acquireTactic(team.id, id, session),
    renew: (id, session) => api.renewTactic(team.id, id, session),
    release: (id, session) => api.releaseTactic(team.id, id, session),
    save: request => api.saveTactic(team.id, request),
    leave: () => closeEditor(),
  };
  editorUserId = identity;
  document.querySelector('#cloud-team-name').textContent = team.name + ' · 团队战术库';
  document.querySelector('#editor-space').hidden = false;
  document.querySelector('#tactic-editor').src = '/editor.html?cloud=1';
}

function render() {
  account.innerHTML = user ? `<span>${esc(user.email)}</span><button type="button" data-action="refresh">刷新</button><button type="button" data-action="logout">退出登录</button>` : '';
  if (!api) {
    app.innerHTML = '<section class="panel auth"><h2>独立账号尚未启用</h2><p>需要先连接账号服务。当前不能注册、登录或创建团队。</p><p class="muted">原战术本和浏览器数据不受影响。</p></section>'; return;
  }
  if (!user) {
    app.innerHTML = `<section class="panel auth"><div class="tabs"><button type="button" data-mode="login" aria-pressed="${mode === 'login'}">登录</button><button type="button" data-mode="signup" aria-pressed="${mode === 'signup'}">注册</button></div>${pendingInvite ? '<p>你有一个团队邀请。请先登录或注册，再确认加入。</p>' : ''}<form id="auth-form">${mode === 'signup' ? `<label for="display-name">队员名称</label><input id="display-name" name="name" maxlength="40" autocomplete="nickname" required value="${esc(authDraft.name)}">` : ''}<label for="email">邮箱</label><input id="email" name="email" type="email" autocomplete="email" maxlength="254" required value="${esc(authDraft.email)}"><label for="password">密码</label><input id="password" name="password" type="password" autocomplete="${mode === 'signup' ? 'new-password' : 'current-password'}" minlength="${mode === 'signup' ? '10' : '1'}" maxlength="256" required>${mode === 'signup' ? '<small>至少 10 位，建议使用不与其他网站重复的密码。</small>' : ''}<button class="primary" type="submit">${mode === 'signup' ? '注册账号' : '登录'}</button></form></section>`;
    document.querySelector('#auth-form').addEventListener('submit', submitAuth);
  } else {
    const team = teams.find(row => row.id === selected), captain = team?.captain_id === user.id;
    app.innerHTML = `${pendingInvite ? `<section class="panel"><h2>待接受的团队邀请</h2><p>登录不会自动加入团队，确认后才会兑换邀请。</p><div class="actions"><button class="primary" data-action="join">接受邀请</button><button data-action="dismiss-invite">取消</button></div></section><br>` : ''}<div class="grid"><aside class="panel"><h2>我的团队</h2>${teams.length ? teams.map(row => `<button class="team ${row.id === selected ? 'active' : ''}" data-team="${row.id}"><strong>${esc(row.name)}</strong><span>${row.memberCount} 人 · ${row.captain_id === user.id ? '队长' : '成员'}</span></button>`).join('') : `<p class="empty">${loading ? '正在读取团队…' : loadFailed ? '团队信息读取失败，请点击刷新重试。' : '还没有团队。可以创建，或打开队长发来的邀请链接。'}</p>`}<details class="section"><summary>创建团队</summary><form id="team-form"><label for="team-name">团队名称</label><input name="team-name" id="team-name" maxlength="100" required><button class="primary" type="submit">创建团队</button></form></details></aside><section class="panel">${team ? `<h2>${esc(team.name)}</h2><p class="muted">全体成员可共同编辑战术；仅队长能管理成员。</p><div class="open-book"><button class="primary" data-action="open-editor">打开团队战术库</button></div><p class="muted">同一战术一次由一人编辑，其他人可查阅。</p><ul>${members.map(member => `<li class="row"><div>${esc(member.name)}${member.user_id === user.id ? '（我）' : ''}<small>${member.user_id === team.captain_id ? '队长' : '成员'}</small></div>${captain && member.user_id !== user.id ? `<button class="danger" data-remove="${member.user_id}">移除成员</button>` : ''}</li>`).join('')}</ul>${captain ? `<div class="section"><h2>团队邀请</h2><p class="muted">每个链接仅供一人加入，7 天后失效。邀请令牌只在创建时展示，请只发给希望加入的队员。</p><button data-action="invite">创建邀请链接</button>${issued ? `<div class="invite-link"><label for="invite-link">新邀请链接（${date(issued.expires_at)} 失效）</label><input id="invite-link" readonly value="${esc(invitationLink(base, issued.token))}"><button data-action="copy-invite">复制链接</button></div>` : ''}<ul>${invitations.map(invite => { const active = !invite.revoked_at && !invite.redeemed_at && Date.parse(invite.expires_at) > Date.now(); return `<li class="row"><div>${invite.revoked_at ? '已撤销' : invite.redeemed_at ? '已使用' : active ? '待使用' : '已过期'}<small>创建于 ${date(invite.created_at)}</small></div>${active ? `<button data-revoke="${invite.id}">撤销邀请</button>` : ''}</li>`; }).join('')}</ul></div>` : ''}` : '<h2>选择一个团队</h2><p class="empty">成员列表与邀请将在这里显示。</p>'}</section></div>`;
    document.querySelector('#team-form')?.addEventListener('submit', submitTeam);
  }
  if (busy) buttonsDisabled(true);
}

async function load() {
  const generation = ++loadGeneration;
  const nextUser = await api.user();
  if (generation !== loadGeneration) return;
  if (!nextUser) { const hadUser = Boolean(user); closeEditor(true); user = null; teams = []; members = []; invitations = []; selected = null; issued = null; loading = false; if (hadUser) render(); return; }
  if (user?.id !== nextUser.id) {
    closeEditor(true);
    user = nextUser; teams = []; members = []; invitations = []; selected = null; issued = null; loading = true; loadFailed = false; render();
  }
  try {
  const nextTeams = await api.teams();
  if (generation !== loadGeneration) return;
  const nextSelected = nextTeams.some(team => team.id === selected) ? selected : nextTeams[0]?.id ?? null;
  const nextTeam = nextTeams.find(team => team.id === nextSelected);
  const [nextMembers, nextInvitations] = nextTeam ? await Promise.all([
    api.members(nextSelected), nextTeam.captain_id === nextUser.id ? api.invitations(nextSelected) : Promise.resolve([]),
  ]) : [[], []];
  if (generation !== loadGeneration) return;
  if (selected !== nextSelected) issued = null;
  if (editorUserId && !nextTeams.some(team => team.id === window.__cs2Cloud?.team.id)) closeEditor(true);
  user = nextUser; teams = nextTeams; selected = nextSelected; members = nextMembers; invitations = nextInvitations; loading = false; loadFailed = false; render();
  } catch (error) {
    if (generation === loadGeneration) { loading = false; loadFailed = true; render(); }
    throw error;
  }
}
async function operation(action) {
  if (busy) return;
  busy = true; buttonsDisabled(true);
  try { await action(); }
  catch (error) { message(error.message || '操作未完成，请稍后重试。', true); }
  finally { busy = false; buttonsDisabled(false); }
}
async function submitAuth(event) {
  event.preventDefault();
  const form = event.currentTarget, fields = new FormData(form);
  authDraft.email = String(fields.get('email')).trim(); authDraft.name = String(fields.get('name') ?? '').trim();
  await operation(async () => {
    if (mode === 'signup' && !authDraft.name) throw new Error('请填写队员名称。');
    const data = mode === 'signup' ? await api.signUp(authDraft.email, String(fields.get('password')), authDraft.name, base) : await api.signIn(authDraft.email, String(fields.get('password')));
    if (mode === 'signup' && !data.session) {
      mode = 'login'; render(); message('如果邮箱可用于注册，将收到验证邮件。请验证后登录；如有团队邀请，请重新打开原邀请链接。');
    } else { await load(); message(pendingInvite ? '已登录，请点击“接受邀请”加入团队。' : '已登录，选择团队后可打开战术库。'); }
  });
}
async function submitTeam(event) {
  event.preventDefault(); const name = String(new FormData(event.currentTarget).get('team-name')).trim();
  await operation(async () => { selected = await api.createTeam(name); issued = null; await load(); message('团队已创建，你是队长。'); });
}
document.addEventListener('click', event => {
  const button = event.target.closest('button'); if (!button || button.disabled || busy) return;
  if (button.dataset.mode) {
    const email = document.querySelector('#email'), name = document.querySelector('#display-name');
    if (email) authDraft.email = email.value; if (name) authDraft.name = name.value;
    mode = button.dataset.mode; render(); return;
  }
  if (button.id === 'leave-editor') { closeEditor(); return; }
  if (button.dataset.action === 'dismiss-invite') { pendingInvite = ''; render(); message('已取消加入，不影响现有团队。'); return; }
  operation(async () => {
    if (button.dataset.team) { selected = button.dataset.team; issued = null; await load(); return; }
    if (button.dataset.remove) {
      const target = members.find(member => member.user_id === button.dataset.remove);
      if (!confirm(`移除“${target?.name || '该成员'}”？对方将失去团队访问权限；现有未使用的邀请也会失效。`)) return;
      await api.removeMember(selected, button.dataset.remove); issued = null; await load(); message('成员已移除，旧的未使用邀请已失效。'); return;
    }
    if (button.dataset.revoke) { await api.revokeInvite(button.dataset.revoke); if (issued?.id === button.dataset.revoke) issued = null; await load(); message('邀请已撤销。'); return; }
    switch (button.dataset.action) {
      case 'refresh': await load(); message('团队信息已刷新。'); break;
      case 'open-editor': await openEditor(); break;
      case 'logout':
        if (!closeEditor()) return;
        await api.signOut(); ++loadGeneration; user = null; teams = []; selected = null; members = []; invitations = []; issued = null; render(); message('已退出此设备的账号。'); break;
      case 'join': selected = await api.redeemInvite(pendingInvite); pendingInvite = ''; issued = null; await load(); message('已加入团队。'); break;
      case 'invite': {
        if (localPreview) throw Error('当前是本机预览，127.0.0.1 / localhost 链接不能发给朋友。请打开已发布的公网网站，登录同一账号后创建邀请；无需重建团队。');
        const next = await api.createInvite(selected); await load(); issued = next; render(); message('邀请已创建，请复制并发送给一位队员。'); break;
      }
      case 'copy-invite':
        try { await navigator.clipboard.writeText(invitationLink(base, issued.token)); message('邀请链接已复制。'); }
        catch { document.querySelector('#invite-link').select(); message('未能自动复制，请复制选中的邀请链接。'); }
        break;
    }
  });
});

// Do not await SDK calls inside onAuthStateChange (its auth lock is still held).
function refreshLater() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(async () => {
    if (busy) { refreshLater(); return; }
    try { await load(); } catch (error) { message(error.message, true); }
  }, 100);
}
try {
  const response = await fetch('/public-config.json', { cache: 'no-store' });
  if (!response.ok) throw new Error('无法读取账号服务配置。');
  api = connectCollaboration(await response.json(), createClient);
  render();
  if (api) {
    api.onAuthChange((event, userId) => {
      if (event === 'SIGNED_OUT' || (event === 'SIGNED_IN' && user && userId !== user.id)) {
        closeEditor(true);
        ++loadGeneration; user = null; teams = []; selected = null; members = []; invitations = []; issued = null; render(); message('登录已结束，请重新登录。');
      }
      refreshLater();
    });
    await load();
    message(user ? '' : '登录后可创建团队，或接受队长的邀请。');
    window.addEventListener('focus', refreshLater);
  } else message('独立账号服务尚未配置；没有连接云端或更改现有战术。');
} catch (error) { render(); message(error.message || '账号服务暂不可用。', true); }
