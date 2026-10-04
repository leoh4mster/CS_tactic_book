# 独立账号与团队：Supabase 试验接入

本轮 v0.5 是第一个协作模块，不是已经上线的完整多人战术本。用户已同意邮箱 + 密码和 Supabase 免费试验。现有私有 Sites 原型继续使用本地保存，不改受众、不上传数据。

## 已实现 / 未实现

- 已有官方 Auth SDK 接入、注册 / 邮箱验证等待状态、密码登录、当前设备退出；凭据不由本项目自建密码库管理。
- 已有团队创建、多团队列表、稳定账号 ID、队长邀请 / 撤销 / 移除、成员列表和 Postgres 权限。
- 邀请 7 天有效、单人使用、随机令牌只展示一次、数据库只保存 SHA-256 摘要；已有成员打开自己的邀请不占用次数。移除队员时，所有旧的未使用邀请同时撤销，队长可以另外发出新邀请。
- 未接入战术编辑器、战术云端保存、服务端编辑租约、版本历史、备份迁移、找回密码界面、公开部署、生产邮件和注册防滥用措施。不能把账号模块当作已完成的多人协作。

## 1. 无配置本机检查

在仓库根目录使用 Node 24：

```sh
npm ci
npm run dev:collaboration
```

打开 http://127.0.0.1:4175/ 。无配置时显示“独立账号尚未启用”，没有演示账号 / 团队回退，不发起 Supabase 请求。该来源与现有战术本隔离，不读取 `cs2-tactic-book-v1`。`npm run dev` 仍只启动原型 4173，无需构建或账号依赖。

`npm run build:collaboration` 仅编译账号模块到忽略的 `.collaboration-build/app.js`。本机服务会在启动时编译一次，不是热更新；修改 JS 后重启。构建结果不写入 Sites 的 `dist/`，不会通过原站点发布。

## 2. 由用户创建免费测试项目

用户登录自己的 Supabase 账号，创建一个免费测试项目；数据库密码、管理密钥不要发到聊天，也不要写入代码。创建账号、同意条款和密码输入需由用户自己完成。这里没有创建项目或申请收费资源。

在测试项目 SQL Editor 中运行 `supabase/migrations/202610040001_accounts_teams.sql`。该事务仅新增 `tb_` 表、权限和函数，不修改现有战术数据。迁移只运行一次；报错会回滚事务。上线后已应用的迁移保持不变，后续追加文件，不能重复运行或修改已应用历史。

此迁移预期 Supabase 的 `auth.users`、`auth.uid()`、`anon`、`authenticated` 已存在；不要在云端执行测试文件里的模拟 auth schema。使用项目管理员执行迁移，不给浏览器管理员权限。Data API 需要启用并包含 `public`；不要把 `tb_private` 加入 exposed schemas。

表读取用 RLS，写入仅能调用带权限检查的 RPC。浏览器不能直接插入成员、修改队长或删除数据库记录。用户的昵称 metadata 仅作显示，不决定队长身份。RPC 不接受客户端自报的当前用户 ID。

## 3. 配置本机公钥

从项目设置获取 Project URL 和 publishable key（旧项目也可用 anon key）。在仓库根目录新建被 gitignore 忽略的 `.env.collaboration`：

```dotenv
CS2_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
CS2_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY
```

然后重启 `npm run dev:collaboration`。只允许 publishable / anon 公钥；secret、service_role、缺一项的配置都会阻止启动。公钥将提供给浏览器，这是设计要求，安全边界依靠 RLS / RPC 而不是隐藏公钥。[官方 API key 说明](https://supabase.com/docs/guides/api/api-keys)。

本机服务只允许固定公共文件，不提供 `.env`、SQL、源码目录、node_modules 或任意文件访问；只绑定 127.0.0.1。没有后端管理密钥。Auth session 使用单独的 `cs2-collaboration-auth-v1` 键，不清除战术存储。邀请放在 URL fragment，收到后从地址栏移除，不放进服务日志或 referrer；不在 localStorage 留存邀请原文。

## 4. 注册与邮件配置

开启 Email + Password 和 Confirm email，密码策略建议至少 10 位；前端注册要求 10 位，但登录不强制改变已有密码。[密码登录说明](https://supabase.com/docs/guides/auth/passwords)。

Authentication URL Configuration 设置本机试验地址 `http://127.0.0.1:4175/` 为允许的 Redirect URL。正式部署后使用确切 HTTPS 地址，避免生产通配规则。本模块使用 SDK 的 PKCE 流程，验证邮件最好在发起注册的同一浏览器打开；若新开不同设备无法兑换 code，请回原浏览器或验证后重新密码登录。[Redirect URL 说明](https://supabase.com/docs/guides/auth/redirect-urls)、[PKCE 说明](https://supabase.com/docs/guides/auth/sessions/pkce-flow)。

未收到 session 的注册只提示检查验证邮件，不认为已经登录。注册响应也不能用于断言邮箱已经注册，避免枚举账号。邮箱验证后重新打开原团队邀请；登录不会自动兑换邀请。

Supabase 默认邮件服务面向试验且收件人受限，不适用于任意队员。实际队员注册 / 找回密码上线前必须配置自己的 SMTP、允许的发信域名、发送限制并测试送达；不为了试用关闭邮箱验证。[SMTP 限制](https://supabase.com/docs/guides/auth/auth-smtp)。找回密码界面尚未实现，生产前补齐；不要手工暴露管理接口来临时替代。

## 5. 验收与安全边界

`npm test` 使用 PGlite 在本机运行真正的 PostgreSQL 迁移、角色权限、RLS 和事务，auth 用户 / claim 是专用模拟。另有 SDK 适配器测试。它不是完整 Supabase / 浏览器 / 邮件 E2E，也不是两个数据库连接的并发测试。[PGlite 事务说明](https://pglite.dev/docs/api#transaction)。

真实项目配置后，用两个不同浏览器账号验收：

1. A 注册 / 验证 / 登录，创建团队与单次邀请。B 登录前打不开团队内容；登录 B 后点击确认加入才兑换。
2. B 看见成员，不提供管理入口；直接调用邀请 / 移除 RPC 也应拒绝。B 创建另一团队，A 不能读其行；不能只检查界面按钮。
3. 撤销、已使用、过期链接均不能加入；两个不同账号同时兑换同一邀请，应只有一位加入。数据库顺序测试不替代此项。
4. A 移除 B 后，B 刷新及直接查询都不能访问团队。旧的未使用链接不能重新加入；A 主动发出新邀请后才可加入。
5. 退出 A、登录 B、刷新、网络中断、快速切换团队：不显示其他账号残留资料。失败不能回退到演示成员，不清除现有战术。
6. 本机链接只适合同一电脑上的隔离账号试验。公网邀请要等独立前端部署完成；不能把 `127.0.0.1` 发给远程队员。

应用只刷新 / 重新聚焦时读取成员，没有实时订阅；移除后旧页面可能暂时显示已加载名字，但服务器已撤销读取 / 写入权限。

## 下一步

先完成真实 Auth / 邮件 / 双账号团队验收，再添加云端战术、服务端租约和版本冲突保护，最后整合编辑器与明确的备份迁移。接入前仍保留原型数据，不自动上传；schema 2 回收站必须迁移完整。生产前补齐密码找回、限流 / CAPTCHA、数据库备份、成员自助退出和队长转让 / 账号删除规则。当前队长账户的数据库删除受 FK 限制，以免团队成为孤儿。
