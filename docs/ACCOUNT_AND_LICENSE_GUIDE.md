# TavernChat 买断制账号验证与双通道发卡（小红书 + 爱发电）指南

TavernChat 内置了一套**清爽无套路、离线可用、全端通用**的买断制账号授权中心（`apps/cloud`），采用 **Hono + TypeScript 双兼容架构**，一套代码既可跑在 **本地 / 国内轻量云服务器（Node.js + SQLite）**，也可一键部署到 **Cloudflare Workers + D1**。

---

## 一、本地零配置一键联调（30 秒跑通）

1. 启动全套开发服务（本地微网关 `:8797` + 云端账号授权中心 `:8798` + 前端 `:8091`）：
   ```sh
   corepack pnpm dev
   ```
   > 首次启动 `apps/cloud` 时，若未配置 `.env`，会自动在 `apps/cloud/data/dev-secrets.json` 生成本地开发用 ES256 公私钥与管理员密钥，并且前端在 `:8091` 下自动代理 `/cloud-api` 到 `:8798`，**完全零配置即可测试**。

2. 批量生成测试用买断激活码（直接写入本地 SQLite）：
   ```sh
   corepack pnpm cloud:codes -- --count 10 --batch local-test
   ```

3. 打开 `http://127.0.0.1:8091`：
   - 点击左下角 **「账号与买断版」**（或尝试触发多角色群聊 / 第 4 张自定义卡 / 长对话记忆整理 / 多设备连接）；
   - 输入任意邮箱点 **「获取验证码」** → 本地开发模式下会直接在界面与控制台显示 6 位验证码；
   - 登录成功后，粘贴刚才生成的 `TC-XXXX-XXXX-XXXX` 激活码 → 立即解锁 **TavernChat Pro 永久买断版**；
   - 断网后刷新页面，客户端通过内置 **ES256 离线签名证书** 在 30 天宽限期内照常秒开使用。

---

## 二、客户端门控模式切换（`freemium` vs `先付后用 required`）

在打包安卓 APK / Windows EXE / iOS 静态网页前，可通过环境变量 `TAVERN_LICENSE_GATE_MODE` 一键切换授权策略：

| 模式值 | 效果说明 | 推荐用途 |
| :--- | :--- | :--- |
| `freemium`（**默认**） | 免费版可自由体验单角色聊天、内置示例卡与最多 3 张自定义卡；多角色群聊/自动续聊、长对话记忆整理、无限卡槽、多设备同步需买断解锁 | 公开传播引流包 / 免费试用版 |
| `required` | **「先付后用」买断激活墙**：打开软件直接进入简洁登录与激活页，输入小红书激活码或爱发电订单号后解锁全部功能（始终保留本机历史备份导出入口，绝不锁死用户数据） | 小红书千帆 / 爱发电发货专用包、iOS 网页版专属入口 |
| `soft` | 仅展示账号登录、Pro 徽章与设备管理，暂不拦截本地功能 | 灰度测试 / 老用户温和升级 |

正式打包前注入的 4 个构建环境变量（PowerShell 示例）：

```powershell
$env:TAVERN_CLOUD_API_ORIGIN = "https://auth.your-domain.com"
$env:TAVERN_LICENSE_PUBLIC_KEY_JWK = '{"kty":"EC","crv":"P-256",...}'
$env:TAVERN_LICENSE_GATE_MODE = "freemium"   # 或 "required" 实现先付后用
$env:TAVERN_AFDIAN_HOME_URL = "https://ifdian.net/a/lennox"

corepack pnpm build
corepack pnpm apk:release
corepack pnpm exe:build
```

> 安全提醒：生产打包**务必注入 `TAVERN_LICENSE_PUBLIC_KEY_JWK`**，客户端将严格锁定你的公钥验签，防止他人伪造服务器绕过授权。

---

## 三、小红书千帆批量发卡密全流程

1. 首次生产部署前生成正式密钥并写入 `apps/cloud/.env`：
   ```sh
   corepack pnpm cloud:keys -- --write-env
   ```
   请妥善保存控制台输出的 `ADMIN_SECRET`、`LICENSE_PRIVATE_KEY_JWK` 和前端公钥 `TAVERN_LICENSE_PUBLIC_KEY_JWK`。

2. 向线上授权服务批量生成 200 个永久买断激活码并导出成千帆可导入的 `.txt` 文件：
   ```sh
   corepack pnpm cloud:codes -- --url https://auth.your-domain.com --admin-secret 你的ADMIN_SECRET --count 200 --batch xhs-2026-12 --out xhs-codes.txt
   ```

3. 在 **小红书千帆 → 商品管理 → 虚拟商品自动发卡** 中直接上传/粘贴 `xhs-codes.txt` 的内容即可。每个激活码绑定 1 个账号，最多支持 5 台常用设备同时在线，买家在账号中心可随时自助解绑旧设备换新机。

---

## 四、爱发电双通道配置（自动到账 + 订单号一键认领）

1. 登录 [爱发电开发者后台](https://ifdian.net/dashboard/dev)，获取：
   - `user_id` → 填入环境变量 `AFDIAN_USER_ID`
   - `token` → 填入环境变量 `AFDIAN_API_TOKEN`
2. 配置 **Webhook 地址**（推荐带上自定义 `token` 校验参数）：
   ```text
   https://auth.your-domain.com/api/v1/webhooks/afdian?token=你的AFDIAN_WEBHOOK_SECRET
   ```
3. 按需设置：
   - `AFDIAN_MIN_AMOUNT=19.9`（达到该金额的已支付订单自动核销买断版）
   - `AFDIAN_PRO_PLAN_IDS=plan_id_1,plan_id_2`（可选，若留空则仅按最低金额校验）
4. **买家双保险体验**：
   - 买家下单时在备注里写了注册邮箱 → Webhook **自动秒到账**；即便买家当时还没注册 TavernChat，系统也会写入 `pending_grants` 挂账，买家稍后首次用该邮箱登录自动升级 Pro！
   - 买家忘写备注 → 登录 TavernChat 后在「爱发电订单号认领」粘贴订单号，后端实时调爱发电 `query-order` API 验真并永久绑定该账号。

---

## 五、两种上线部署方案（任选其一）

### 方案 A：Cloudflare Workers + D1（前几千用户基本 ¥0 成本）

1. 在 `apps/cloud` 目录创建 D1 数据库并把返回的 `database_id` 填入 `apps/cloud/wrangler.jsonc`：
   ```sh
   npx wrangler d1 create tavernchat-cloud-db
   npx wrangler d1 execute tavernchat-cloud-db --remote --file=./apps/cloud/migrations/0001_init.sql
   ```
2. 写入生产密钥（不要明文写进 `wrangler.jsonc`）：
   ```sh
   npx wrangler secret put AUTH_SECRET --config apps/cloud/wrangler.jsonc
   npx wrangler secret put ADMIN_SECRET --config apps/cloud/wrangler.jsonc
   npx wrangler secret put LICENSE_PRIVATE_KEY_JWK --config apps/cloud/wrangler.jsonc
   npx wrangler secret put LICENSE_PUBLIC_KEY_JWK --config apps/cloud/wrangler.jsonc
   npx wrangler secret put RESEND_API_KEY --config apps/cloud/wrangler.jsonc
   npx wrangler secret put AFDIAN_USER_ID --config apps/cloud/wrangler.jsonc
   npx wrangler secret put AFDIAN_API_TOKEN --config apps/cloud/wrangler.jsonc
   npx wrangler secret put AFDIAN_WEBHOOK_SECRET --config apps/cloud/wrangler.jsonc
   ```
3. 发布并绑定自己的自定义域名（国内访问请务必绑定自有域名，不要用默认的 `*.workers.dev`）：
   ```sh
   npx wrangler deploy --config apps/cloud/wrangler.jsonc
   ```

### 方案 B：国内轻量云服务器（Node.js 22+ + SQLite，国内直连最稳）

1. 在服务器上安装 Node.js 22+ 与 pnpm，拉取仓库并运行 `corepack pnpm install`。
2. 在 `apps/cloud/.env` 填好正式密钥、`NODE_ENV=production`、`DEV_RETURN_EMAIL_CODE=false`、邮件发送（`MAILER_MODE=resend` 或对接阿里云邮件的 `webhook`）与爱发电凭证。
3. 使用 `pm2` 或 `systemd` 启动：
   ```sh
   NODE_ENV=production corepack pnpm --filter @tavern-chat/cloud start
   ```
4. 使用 Nginx / Caddy 反代 `https://auth.your-domain.com` 到 `127.0.0.1:8798` 即可。

---

## 六、如何复用到你未来开发的其他软件

`apps/cloud` 的表结构与接口已内置多应用与时长扩展字段：
- **多应用隔离**：所有授权、卡密与爱发电订单均带 `app_id`（默认 `tavernchat`），新软件只需改 `APP_ID=my_new_app` 和发卡前缀 `--prefix MN`，即可复用同一套账号授权服务。
- **未来订阅制扩展**：`redeem_codes` 与 `licenses` 已内置 `plan`（`lifetime` / `monthly` / `yearly`）和 `expires_at` 字段，未来如果新软件想做月卡/年卡，发卡时传 `--plan monthly --days 30` 即可无缝切换，无需重改后端。
