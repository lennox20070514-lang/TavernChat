import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DEFAULT_LICENSE_APP_ID } from '@tavern-chat/core'
import { openNodeSqliteDb } from '../src/db/nodeSqlite.ts'
import { ensureCloudSchema } from '../src/db/schema.ts'
import { generateRedeemCodeString } from '../src/lib/crypto.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const cloudRoot = path.resolve(__dirname, '..')

function getArg(flag, fallback = '') {
  const idx = process.argv.indexOf(flag)
  if (idx >= 0 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1]
  }
  return fallback
}

function loadEnvMap(filePath) {
  const out = {}
  if (!fs.existsSync(filePath)) return out
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq <= 0) continue
    out[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '')
  }
  return out
}

async function main() {
  const count = Math.min(1000, Math.max(1, Number(getArg('--count', '20')) || 20))
  const prefix = getArg('--prefix', 'TC')
  const plan = getArg('--plan', 'lifetime')
  const durationDaysRaw = getArg('--days', '')
  const durationDays =
    plan === 'lifetime'
      ? null
      : durationDaysRaw
        ? Number(durationDaysRaw)
        : plan === 'yearly'
          ? 365
          : 30
  const batchName = getArg('--batch', `xhs-${new Date().toISOString().slice(0, 10)}`)
  const note = getArg('--note', '小红书千帆自动发货')
  const appId = getArg('--app', DEFAULT_LICENSE_APP_ID)
  const rawMaxUses = getArg('--max-uses', '')
  const maxUses =
    rawMaxUses !== '' && Number.isFinite(Number(rawMaxUses)) && Number(rawMaxUses) >= 0
      ? Math.floor(Number(rawMaxUses))
      : 1
  const outFile = getArg('--out', '')
  const remoteUrl = getArg('--url', '').replace(/\/+$/, '')

  const envMap = loadEnvMap(path.resolve(cloudRoot, '.env'))
  let adminSecret = getArg('--admin-secret', '') || process.env.ADMIN_SECRET || envMap.ADMIN_SECRET || ''
  if (!adminSecret) {
    const devPath = path.resolve(cloudRoot, 'data/dev-secrets.json')
    if (fs.existsSync(devPath)) {
      const dev = JSON.parse(fs.readFileSync(devPath, 'utf8'))
      adminSecret = dev.adminSecret || ''
    }
  }

  let codes = []

  if (remoteUrl) {
    if (!adminSecret) {
      console.error('远程发卡需要提供 --admin-secret 或环境变量 ADMIN_SECRET')
      process.exit(1)
    }
    const res = await fetch(`${remoteUrl}/api/v1/admin/codes/generate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Secret': adminSecret,
      },
      body: JSON.stringify({ count, prefix, plan, durationDays, maxUses, batchName, note, appId }),
    })
    const data = await res.json()
    if (!res.ok || !data.ok) {
      console.error(`远程生成失败（HTTP ${res.status}）：${data.error || JSON.stringify(data)}`)
      process.exit(1)
    }
    codes = data.codes || []
  } else {
    const rawDbPath = getArg('--db', '') || envMap.CLOUD_DB_PATH || './data/cloud.sqlite'
    const dbPath = path.resolve(cloudRoot, rawDbPath)
    const db = openNodeSqliteDb(dbPath)
    try {
      await ensureCloudSchema(db)
      const now = Date.now()
      let safety = 0
      while (codes.length < count && safety < count * 5) {
        safety += 1
        const candidate = generateRedeemCodeString(prefix)
        const r = await db.run(
          `INSERT OR IGNORE INTO redeem_codes (code, app_id, tier, plan, duration_days, batch_name, note, max_uses, used_count, redeemed_by_user_id, redeemed_at, created_at)
           VALUES (?, ?, 'pro', ?, ?, ?, ?, ?, 0, NULL, NULL, ?)`,
          [candidate, appId, plan, durationDays, batchName, note, maxUses, now]
        )
        if (r.changes === 1) codes.push(candidate)
      }
    } finally {
      db.close?.()
    }
  }

  console.log(`已生成 ${codes.length} 个买断版激活码（批次: ${batchName}，应用: ${appId}，方案: ${plan}）：\n`)
  console.log(codes.join('\n'))

  if (outFile) {
    const absOut = path.resolve(process.cwd(), outFile)
    fs.mkdirSync(path.dirname(absOut), { recursive: true })
    fs.writeFileSync(absOut, `${codes.join('\n')}\n`, 'utf8')
    console.log(`\n已导出到：${absOut}（可直接粘贴导入小红书千帆卡密库）`)
  }
}

void main()
