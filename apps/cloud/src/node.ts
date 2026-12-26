import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { serve } from '@hono/node-server'
import { DEFAULT_LICENSE_APP_ID, generateLicenseKeyPair } from '@tavern-chat/core'
import { createCloudApp, type CloudAppConfig } from './app.ts'
import { openNodeSqliteDb } from './db/nodeSqlite.ts'
import { randomToken } from './lib/crypto.ts'
import { createMailer, type MailerMode } from './lib/mailer.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const packageRoot = path.resolve(__dirname, '..')

function loadEnvFile(filePath: string): void {
  if (!fs.existsSync(filePath)) return
  const raw = fs.readFileSync(filePath, 'utf8')
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eqIdx = trimmed.indexOf('=')
    if (eqIdx <= 0) continue
    const key = trimmed.slice(0, eqIdx).trim()
    let val = trimmed.slice(eqIdx + 1).trim()
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1)
    }
    if (process.env[key] === undefined || process.env[key] === '') {
      process.env[key] = val
    }
  }
}

type PersistedDevSecrets = {
  authSecret: string
  adminSecret: string
  licensePrivateKeyJwk: JsonWebKey
  licensePublicKeyJwk: JsonWebKey
}

async function resolveSecrets(isProd: boolean): Promise<PersistedDevSecrets> {
  const envAuth = process.env.AUTH_SECRET?.trim()
  const envAdmin = process.env.ADMIN_SECRET?.trim()
  const envPriv = process.env.LICENSE_PRIVATE_KEY_JWK?.trim()
  const envPub = process.env.LICENSE_PUBLIC_KEY_JWK?.trim()

  if (envAuth && envAdmin && envPriv && envPub) {
    return {
      authSecret: envAuth,
      adminSecret: envAdmin,
      licensePrivateKeyJwk: JSON.parse(envPriv) as JsonWebKey,
      licensePublicKeyJwk: JSON.parse(envPub) as JsonWebKey,
    }
  }

  if (isProd) {
    throw new Error(
      '生产环境缺少必要密钥环境变量：AUTH_SECRET、ADMIN_SECRET、LICENSE_PRIVATE_KEY_JWK、LICENSE_PUBLIC_KEY_JWK（请先运行 pnpm cloud:keys 生成）'
    )
  }

  // 本地开发自动生成并持久化一份开发密钥，做到零配置开箱联调
  const devSecretsPath = path.resolve(packageRoot, 'data/dev-secrets.json')
  if (fs.existsSync(devSecretsPath)) {
    const saved = JSON.parse(fs.readFileSync(devSecretsPath, 'utf8')) as PersistedDevSecrets
    return {
      authSecret: envAuth || saved.authSecret,
      adminSecret: envAdmin || saved.adminSecret,
      licensePrivateKeyJwk: envPriv ? (JSON.parse(envPriv) as JsonWebKey) : saved.licensePrivateKeyJwk,
      licensePublicKeyJwk: envPub ? (JSON.parse(envPub) as JsonWebKey) : saved.licensePublicKeyJwk,
    }
  }

  const pair = await generateLicenseKeyPair()
  const created: PersistedDevSecrets = {
    authSecret: envAuth || randomToken('auth', 32),
    adminSecret: envAdmin || randomToken('adm', 24),
    licensePrivateKeyJwk: envPriv ? (JSON.parse(envPriv) as JsonWebKey) : pair.privateKeyJwk,
    licensePublicKeyJwk: envPub ? (JSON.parse(envPub) as JsonWebKey) : pair.publicKeyJwk,
  }
  fs.mkdirSync(path.dirname(devSecretsPath), { recursive: true })
  fs.writeFileSync(devSecretsPath, JSON.stringify(created, null, 2), 'utf8')
  console.log(`[TavernChat Cloud] 已自动生成本地开发密钥：${devSecretsPath}`)
  console.log(`[TavernChat Cloud] 本地管理员密钥 ADMIN_SECRET=${created.adminSecret}`)
  return created
}

async function main() {
  loadEnvFile(path.resolve(packageRoot, '.env'))
  loadEnvFile(path.resolve(packageRoot, '.env.local'))

  const isProd = process.env.NODE_ENV === 'production'
  const secrets = await resolveSecrets(isProd)

  const host = process.env.CLOUD_HOST?.trim() || '127.0.0.1'
  const port = Number(process.env.CLOUD_PORT || 8798) || 8798
  const rawDbPath = process.env.CLOUD_DB_PATH?.trim() || './data/cloud.sqlite'
  const dbPath =
    rawDbPath === ':memory:' ? ':memory:' : path.resolve(packageRoot, rawDbPath)

  const mailerModeRaw = (process.env.MAILER_MODE?.trim() || 'console').toLowerCase()
  const mailerMode: MailerMode =
    mailerModeRaw === 'resend' || mailerModeRaw === 'webhook' ? mailerModeRaw : 'console'

  const config: CloudAppConfig = {
    appId: process.env.APP_ID?.trim() || DEFAULT_LICENSE_APP_ID,
    authSecret: secrets.authSecret,
    adminSecret: secrets.adminSecret,
    licensePrivateKeyJwk: secrets.licensePrivateKeyJwk,
    licensePublicKeyJwk: secrets.licensePublicKeyJwk,
    maxDevicesPerUser: Number(process.env.MAX_DEVICES_PER_USER || 5) || 5,
    offlineGraceDays: Number(process.env.OFFLINE_GRACE_DAYS || 30) || 30,
    corsOrigins: process.env.CORS_ORIGINS?.trim() || '*',
    devReturnEmailCode:
      process.env.DEV_RETURN_EMAIL_CODE !== undefined
        ? process.env.DEV_RETURN_EMAIL_CODE === 'true'
        : !isProd,
    exposePublicKeyInHealth: !isProd || process.env.EXPOSE_PUBLIC_KEY_IN_HEALTH === 'true',
    afdian: {
      userId: process.env.AFDIAN_USER_ID?.trim(),
      apiToken: process.env.AFDIAN_API_TOKEN?.trim(),
      apiBaseUrl: process.env.AFDIAN_API_BASE_URL?.trim() || 'https://ifdian.net',
      webhookSecret: process.env.AFDIAN_WEBHOOK_SECRET?.trim(),
      proPlanIds: (process.env.AFDIAN_PRO_PLAN_IDS || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      minAmount: Number(process.env.AFDIAN_MIN_AMOUNT || 9.9),
    },
  }

  const db = openNodeSqliteDb(dbPath)
  const mailer = createMailer({
    mode: mailerMode,
    from: process.env.MAIL_FROM?.trim() || 'TavernChat <noreply@tavernchat.local>',
    resendApiKey: process.env.RESEND_API_KEY?.trim(),
    webhookUrl: process.env.MAIL_WEBHOOK_URL?.trim(),
    webhookToken: process.env.MAIL_WEBHOOK_TOKEN?.trim(),
  })

  const app = createCloudApp({ db, mailer, config })

  serve({ fetch: app.fetch, hostname: host, port }, (info) => {
    console.log(
      `[TavernChat Cloud] 授权中心已启动: http://${info.address}:${info.port} (DB: ${dbPath}, Mailer: ${mailerMode})`
    )
    if (!isProd) {
      console.log(
        `[TavernChat Cloud] 提示：本地开发模式下登录验证码会在控制台打印并自动返回前端以便快速测试`
      )
    }
  })
}

void main()
