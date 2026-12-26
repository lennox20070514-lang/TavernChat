import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { generateLicenseKeyPair } from '@tavern-chat/core'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const cloudRoot = path.resolve(__dirname, '..')
const args = new Set(process.argv.slice(2))
const writeEnv = args.has('--write-env')
const force = args.has('--force')

function randomToken(prefix, bytes = 28) {
  return `${prefix}_${crypto.randomBytes(bytes).toString('base64url')}`
}

async function main() {
  const { publicKeyJwk, privateKeyJwk } = await generateLicenseKeyPair()
  const authSecret = randomToken('auth', 32)
  const adminSecret = randomToken('adm', 24)
  const webhookSecret = randomToken('afdwh', 18)

  const privStr = JSON.stringify(privateKeyJwk)
  const pubStr = JSON.stringify(publicKeyJwk)

  if (writeEnv) {
    const envPath = path.resolve(cloudRoot, '.env')
    if (fs.existsSync(envPath) && !force) {
      console.error(`已存在 ${envPath}，如需覆盖请追加 --force 参数。`)
      process.exit(1)
    }
    const content = [
      '# 由 pnpm cloud:keys 自动生成（请妥善保管，切勿提交 Git）',
      'CLOUD_HOST=127.0.0.1',
      'CLOUD_PORT=8798',
      'CLOUD_DB_PATH=./data/cloud.sqlite',
      'APP_ID=tavernchat',
      `AUTH_SECRET=${authSecret}`,
      `ADMIN_SECRET=${adminSecret}`,
      `LICENSE_PRIVATE_KEY_JWK=${privStr}`,
      `LICENSE_PUBLIC_KEY_JWK=${pubStr}`,
      'MAX_DEVICES_PER_USER=5',
      'OFFLINE_GRACE_DAYS=30',
      'CORS_ORIGINS=*',
      'MAILER_MODE=console',
      'MAIL_FROM=TavernChat <noreply@your-domain.com>',
      'DEV_RETURN_EMAIL_CODE=true',
      'AFDIAN_USER_ID=',
      'AFDIAN_API_TOKEN=',
      `AFDIAN_WEBHOOK_SECRET=${webhookSecret}`,
      'AFDIAN_PRO_PLAN_IDS=',
      'AFDIAN_MIN_AMOUNT=9.9',
      '',
    ].join('\n')
    fs.writeFileSync(envPath, content, 'utf8')
    console.log(`已写入服务端密钥配置：${envPath}\n`)
  }

  console.log('=== 服务端环境变量（Node.js .env 或 Cloudflare Workers Secrets）===')
  console.log(`AUTH_SECRET=${authSecret}`)
  console.log(`ADMIN_SECRET=${adminSecret}`)
  console.log(`AFDIAN_WEBHOOK_SECRET=${webhookSecret}`)
  console.log(`LICENSE_PRIVATE_KEY_JWK=${privStr}`)
  console.log(`LICENSE_PUBLIC_KEY_JWK=${pubStr}`)
  console.log('')
  console.log('=== 前端打包构建时注入（仅公钥，安全可公开）===')
  console.log(`TAVERN_LICENSE_PUBLIC_KEY_JWK=${pubStr}`)
}

void main()
