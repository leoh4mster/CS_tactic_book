export function publicConfig(value = {}) {
  const url = String(value.url ?? '').trim(), key = String(value.key ?? '').trim();
  if (!url && !key) return { enabled: false };
  if (!url || !key) throw new Error('独立账号配置不完整：需要服务地址和 publishable key。');
  let parsed;
  try { parsed = new URL(url); } catch { throw new Error('独立账号服务地址无效。'); }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
  if ((parsed.protocol !== 'https:' && !(loopback && parsed.protocol === 'http:')) || parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== '/') {
    throw new Error('独立账号服务地址必须是 HTTPS 来源（本机服务可使用 HTTP）。');
  }
  let safe = /^sb_publishable_[A-Za-z0-9_-]+$/.test(key);
  if (!safe && key.split('.').length === 3) {
    try { safe = JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role === 'anon'; } catch { /* Not a legacy anon key. */ }
  }
  if (!safe) throw new Error('只能配置 publishable / anon 公钥，不能使用 secret 或 service_role 管理密钥。');
  return { enabled: true, url: parsed.origin, key };
}
