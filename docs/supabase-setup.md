# 团队云端战术本：配置与试用

v0.6.1 为同一个网址上的独立账号 + 团队 + 战术编辑器。用户已报告 Supabase 项目、账号、团队创建完成，两份迁移成功；Confirm email 已关闭。朋友公网注册、加入团队并编辑已由用户确认。

## 数据库

新项目依次在 **SQL Editor** 运行：

1. `supabase/migrations/202610040001_accounts_teams.sql`
2. `supabase/migrations/202610040002_cloud_tactics.sql`

各运行一次。已应用文件不能重复执行或修改；之后仅追加迁移。报错先保留完整错误，不清空数据库。不在云端运行测试文件的模拟 auth schema。Data API 使用 `public`，不要把 `tb_private` 加入 exposed schemas。

数据库管理密码、secret / service_role 不进入浏览器、GitHub 或聊天。安全依靠 RLS 和每次 RPC 的成员、租约与版本检查。[官方权限说明](https://supabase.com/docs/guides/database/postgres/row-level-security)。

## 本机运行与构建

Node 24，仓库根目录先 `npm ci`。参照无值模板，新建被忽略的 `.env.collaboration`：

```dotenv
CS2_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
CS2_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY
```

只接受 publishable / legacy anon 公钥。它进入生成的公共浏览器配置是正常设计；管理密钥会被拒绝。[API key 说明](https://supabase.com/docs/guides/getting-started/api-keys)。

- `npm run dev`：整合版 http://127.0.0.1:4173/
- `npm run dev:collaboration`：同一整合版 http://127.0.0.1:4175/，兼容前一轮地址。
- `npm run dev:local`：旧本机编辑器，4173，不能与整合版同时占用。
- `npm run build:site`：生成 `.output/public/`，包含首页、编辑器、底图、SDK、公钥配置。
- `npm run check` / `npm test`：语法与回归测试。

`dist/` 是手工维护的源文件，不能当缓存删除；构建不修改旧本机数据。`.output/`、`.collaboration-build/` 是忽略的生成目录。

服务启动时构建 / 读取 env 一次。改代码后重启；EADDRINUSE 表示旧进程占用端口，在启动它的终端 Ctrl+C 后再运行，不随意结束未知进程。2026-10-04 已按用户请求停止确认属于本仓库的 4175 预览；线上 Site 与 Supabase 不依赖此进程。

## Email：熟人测试政策

英文菜单 **Authentication → Sign In / Providers → Email**。Email 登录启用，**Confirm email = OFF** 是用户已选择的设置。正常注册直接登录，不需要验证邮件；页面仍兼容验证重新开启后等待 session 的情况。

关闭验证不能证明邮箱所有权，可能填错或被抢先注册。权限用稳定用户 ID + 队长单次邀请，不按邮箱 / 昵称文字给权限。[注册 session 行为](https://supabase.com/docs/reference/javascript/auth-signup)。

前端注册至少 10 位密码；登录允许已有密码。没有忘记密码界面。后续验证 / 重置邮件需要考虑默认试验发信收件人 / 频率限制，配置 SMTP 并测试送达；这不是当前关闭验证的熟人注册前置步骤。[SMTP 说明](https://supabase.com/docs/guides/auth/auth-smtp)。

## 公网回跳地址

**Authentication → URL Configuration**：

- **Site URL**：`https://cs2-tactic-book.phamlan1983bn.chatgpt.site/`
- **Redirect URLs**：添加同一个完整 HTTPS 地址。
- 本机继续测试可另保留 `http://127.0.0.1:4173/` 与 `http://127.0.0.1:4175/`。

用确切生产地址，不用宽泛通配。关闭验证时普通密码注册 / 登录不依赖邮件回跳，但后续邮件流程需要。用户自行修改控制台，代理没有暗中修改。[官方回跳说明](https://supabase.com/docs/guides/auth/redirect-urls)。

## 与一位朋友测试完整流程

注册 / 加入和 3 步编辑权接力已由用户确认，不必重复。用户已暂缓历史 / 云端回收站验收，当前先补地图；下面步骤只作以后复测参考，不要求本轮执行。恢复后按 [真实协作验收](cloud-acceptance.md) 分轮进行，不对重要战术或正式成员做第一次故障测试。

1. 你在公开网站登录已有账号，选择原团队，打开战术库。新建非重要测试战术，等“已保存到团队云端”。
2. 在公网网站回“团队与账号”，新建邀请，复制给一位朋友。单人、7 天有效。以前的 127.0.0.1 链接不能远程用；v0.6.1 本机预览会在创建前拒绝并指引回公网，无需重建团队。
3. 朋友打开邀请，注册 / 登录独立账号，然后点“接受邀请”。不需要 ChatGPT，也不是 Supabase 控制台账号。
4. 两边打开同一战术，第二会话应只读。第一边离开战术库后，第二边重试编辑；释放失败最多约 90 秒过期。
5. 朋友修改任务并等保存；你重新打开 / 刷新核对。测试新增步骤只继承站位、历史恢复、删除 / 回收站恢复。
6. 非重要内容上断网修改，检查未保存提示，先导出再重连重试。页面草稿刷新 / 关闭后不可恢复，离开提醒不是备份保证。
7. 队长移除朋友后，对方刷新 / 保存 / 续租均被拒，旧未使用邀请失效。重新加入要主动发新邀请。

没有实时输入同步；无未保存草稿时手动刷新读取新内容。刷新等待期间继续输入会取消旧响应的安装，保留当前内容（包括已自动保存的新稿）。删除 / 恢复期间暂停编辑，先完成已有保存后再生成操作内容。

用户已确认朋友能注册、加入团队并编辑，并确认编辑权接力正常，涵盖第二会话只读 / 离开释放 / 接手保存互见。历史 / 云端回收站、断网重试和移除成员仍需逐项验收。手机查阅没有单独确认。

## 迁移本机旧战术

首页“打开本机战术与备份”进入同一来源的 `/editor.html`，导出 JSON。到真实团队“导入本机备份”，选择备份内一个来源团队，确认上传。

生成副本，保留任务、步骤、回收站、历史；旧作者标记未验证。不上传其他团队、不覆盖云端、不清空本机。逐套提交，中断可能部分完成；刷新核对，不重复整批上传。每队活动 + 回收站 200 套、每正文 256 KiB、历史 30 版 / 2 MiB。

本机预览与公网是不同来源，session / 本地记录不互通。公网重新登录同一账号即可用原云端团队，不重建。

## 验证边界

96 项自动测试真正运行本机 PostgreSQL/WASM 权限、事务、版本 / 租约，Auth claim 模拟；SDK / DOM 替身不是浏览器、GoTrue、邮件、双连接并发 E2E。用户报告 SQL / 账号 / 团队成功，并确认朋友已注册 / 加入 / 编辑、编辑权接力；公钥诊断确认新接口存在并拒绝匿名调用，未读取真实战术。剩余验收待用户主动恢复，不把暂缓记为通过。
