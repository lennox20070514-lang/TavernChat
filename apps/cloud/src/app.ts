import { Hono } from 'hono'
import { cors } from 'hono/cors'
import {
  BUILTIN_MARKET_PLUGINS,
  DEFAULT_LICENSE_APP_ID,
  isPngBytes,
  isValidEmailFormat,
  normalizeRedeemCode,
  readCharacterJsonFromPng,
  signLicensePayload,
  type AccountProfile,
  type DeviceRecord,
  type LicenseGrant,
  type LicensePlan,
  type LicenseSource,
  type LicenseTier,
  type SignedLicenseCertificate,
} from '@tavern-chat/core'
import { ensureCloudSchema } from './db/schema.ts'
import type { SqlDb } from './db/types.ts'
import {
  createAfdianClient,
  extractEmailFromRemark,
  isQualifyingAfdianOrder,
  parseAfdianOrderObject,
  type AfdianClient,
  type AfdianConfig,
} from './lib/afdian.ts'
import {
  constantTimeEqual,
  generateRedeemCodeString,
  hashPassword,
  randomId,
  randomNumericCode,
  randomToken,
  sha256Hex,
  signHmacToken,
  verifyHmacToken,
  verifyPassword,
} from './lib/crypto.ts'
import type { Mailer } from './lib/mailer.ts'

export type CloudAppConfig = {
  appId: string
  authSecret: string
  adminSecret: string
  licensePrivateKeyJwk: JsonWebKey
  licensePublicKeyJwk: JsonWebKey
  maxDevicesPerUser: number
  offlineGraceDays: number
  corsOrigins: string
  devReturnEmailCode: boolean
  otpCooldownMs?: number
  afdian: AfdianConfig
  exposePublicKeyInHealth?: boolean
}

export type CloudAppDeps = {
  db: SqlDb
  mailer: Mailer
  config: CloudAppConfig
  afdianClient?: AfdianClient
  now?: () => number
  skipAutoSchema?: boolean
}

type UserRow = {
  id: string
  email: string
  nickname: string
  avatar?: string
  password_hash?: string
  password_failed_attempts?: number
  password_locked_until?: number | null
  created_at: number
  updated_at: number
}

type EmailCodeRow = {
  id: string
  email: string
  code_hash: string
  attempts: number
  expires_at: number
  consumed_at: number | null
  created_at: number
}

type DeviceRow = {
  id: string
  user_id: string
  device_key: string
  device_name: string
  platform: string
  refresh_token_hash: string
  last_seen_at: number
  revoked_at: number | null
  created_at: number
}

type LicenseRow = {
  id: string
  user_id: string
  app_id: string
  tier: string
  plan: string
  status: string
  source: string
  source_ref: string
  expires_at: number | null
  created_at: number
  updated_at: number
}

type RedeemCodeRow = {
  code: string
  app_id: string
  tier: string
  plan: string
  duration_days: number | null
  batch_name: string
  note: string
  max_uses?: number
  used_count?: number
  redeemed_by_user_id: string | null
  redeemed_at: number | null
  created_at: number
}

type AfdianOrderRow = {
  out_trade_no: string
  app_id: string
  plan_id: string
  plan_title: string
  total_amount: string
  remark: string
  claimed_by_user_id: string | null
  claimed_at: number | null
  raw_json: string
  created_at: number
}

type PendingGrantRow = {
  id: string
  email: string
  app_id: string
  tier: string
  plan: string
  duration_days: number | null
  source: string
  source_ref: string
  claimed_by_user_id: string | null
  claimed_at: number | null
  created_at: number
}

type AccessTokenPayload = {
  typ: 'access'
  uid: string
  did: string
  dkey: string
  email: string
  iat: number
  exp: number
}

type ReplaceTokenPayload = {
  typ: 'replace_device'
  uid: string
  email: string
  dkey: string
  dname: string
  platform: string
  iat: number
  exp: number
}

const DAY_MS = 24 * 60 * 60 * 1000
const ACCESS_TOKEN_TTL_MS = 24 * 60 * 60 * 1000
const OTP_TTL_MS = 10 * 60 * 1000
const REPLACE_TOKEN_TTL_MS = 10 * 60 * 1000
const MAX_OTP_ATTEMPTS = 5
const MAX_OTP_PER_HOUR = 8
const MAX_PASSWORD_ATTEMPTS = 5
const PASSWORD_LOCK_MS = 15 * 60 * 1000

function validatePasswordInput(raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: '密码格式无效' }
  }
  if (raw.length < 6 || raw.length > 64) {
    return { ok: false, error: '密码长度需在 6 到 64 位之间' }
  }
  if (!raw.trim()) {
    return { ok: false, error: '密码不能全为空格' }
  }
  return { ok: true, value: raw }
}

function normalizeEmail(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : ''
}

function defaultNicknameForEmail(email: string): string {
  const local = email.split('@')[0]?.trim() ?? ''
  return local.slice(0, 28) || '旅人'
}

function sanitizeDeviceMeta(body: Record<string, unknown>): {
  deviceKey: string
  deviceName: string
  platform: string
} {
  const rawKey = typeof body.deviceKey === 'string' ? body.deviceKey.trim() : ''
  const rawName = typeof body.deviceName === 'string' ? body.deviceName.trim() : ''
  const rawPlatform = typeof body.platform === 'string' ? body.platform.trim() : ''
  return {
    deviceKey: rawKey.slice(0, 120),
    deviceName: (rawName || '未命名设备').slice(0, 80),
    platform: (rawPlatform || 'web').slice(0, 32),
  }
}

function rowToAccount(row: UserRow): AccountProfile {
  return {
    id: row.id,
    email: row.email,
    nickname: row.nickname,
    avatar: typeof row.avatar === 'string' ? row.avatar : '',
    hasPassword: Boolean(row.password_hash),
    createdAt: Number(row.created_at),
  }
}

function rowToDevice(row: DeviceRow, currentDeviceId?: string): DeviceRecord {
  return {
    id: row.id,
    deviceKey: row.device_key,
    deviceName: row.device_name,
    platform: row.platform,
    lastSeenAt: Number(row.last_seen_at),
    createdAt: Number(row.created_at),
    ...(currentDeviceId ? { isCurrent: row.id === currentDeviceId } : {}),
  }
}

function rowToLicense(row: LicenseRow): LicenseGrant {
  return {
    id: row.id,
    appId: row.app_id,
    tier: row.tier === 'pro' ? 'pro' : 'free',
    plan: row.plan === 'monthly' || row.plan === 'yearly' ? row.plan : 'lifetime',
    status: row.status === 'revoked' ? 'revoked' : 'active',
    source:
      row.source === 'afdian_webhook' ||
      row.source === 'afdian_claim' ||
      row.source === 'admin'
        ? row.source
        : 'redeem_code',
    sourceRef: row.source_ref,
    expiresAt: row.expires_at === null ? null : Number(row.expires_at),
    createdAt: Number(row.created_at),
  }
}

export function createCloudApp(deps: CloudAppDeps) {
  const { db, mailer, config } = deps
  const afdianClient = deps.afdianClient ?? createAfdianClient(config.afdian)
  const getNow = deps.now ?? (() => Date.now())
  const appId = config.appId || DEFAULT_LICENSE_APP_ID
  const maxDevices = Math.max(1, config.maxDevicesPerUser || 5)
  const offlineGraceMs = Math.max(1, config.offlineGraceDays || 30) * DAY_MS
  const otpCooldownMs = config.otpCooldownMs ?? 45_000

  let schemaPromise: Promise<void> | null = deps.skipAutoSchema ? Promise.resolve() : null
  const ensureReady = () => {
    if (!schemaPromise) {
      schemaPromise = ensureCloudSchema(db).catch((err) => {
        schemaPromise = null
        throw err
      })
    }
    return schemaPromise
  }

  const app = new Hono()

  const allowedOrigins = config.corsOrigins
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean)

  app.use(
    '*',
    cors({
      origin: (origin) => {
        if (!origin) return '*'
        if (allowedOrigins.length === 0 || allowedOrigins.includes('*')) return origin
        return allowedOrigins.includes(origin) ? origin : allowedOrigins[0] ?? ''
      },
      allowHeaders: ['Content-Type', 'Authorization', 'X-Admin-Secret'],
      allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      maxAge: 86400,
    })
  )

  app.use('*', async (_c, next) => {
    await ensureReady()
    await next()
  })

  async function listActiveDevices(userId: string): Promise<DeviceRow[]> {
    return db.queryAll<DeviceRow>(
      `SELECT * FROM devices WHERE user_id = ? AND revoked_at IS NULL ORDER BY last_seen_at DESC`,
      [userId]
    )
  }

  async function resolveBestActiveLicense(
    userId: string,
    now: number
  ): Promise<LicenseGrant | null> {
    const rows = await db.queryAll<LicenseRow>(
      `SELECT * FROM licenses WHERE user_id = ? AND app_id = ? AND status = 'active' ORDER BY created_at DESC`,
      [userId, appId]
    )
    let best: LicenseGrant | null = null
    for (const row of rows) {
      const grant = rowToLicense(row)
      if (grant.tier !== 'pro') continue
      if (grant.expiresAt !== null && grant.expiresAt <= now) continue
      if (grant.expiresAt === null) {
        return grant
      }
      if (!best || (best.expiresAt !== null && grant.expiresAt > best.expiresAt)) {
        best = grant
      }
    }
    return best
  }

  async function grantLicenseToUser(params: {
    userId: string
    tier: LicenseTier
    plan: LicensePlan
    durationDays: number | null
    source: LicenseSource
    sourceRef: string
    now: number
  }): Promise<LicenseGrant> {
    const existingActive = await resolveBestActiveLicense(params.userId, params.now)
    let expiresAt: number | null = null
    if (params.durationDays !== null && params.durationDays > 0) {
      const base =
        existingActive?.expiresAt && existingActive.expiresAt > params.now
          ? existingActive.expiresAt
          : params.now
      expiresAt = base + params.durationDays * DAY_MS
    }

    const id = randomId('lic')
    await db.run(
      `INSERT INTO licenses (id, user_id, app_id, tier, plan, status, source, source_ref, expires_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)`,
      [
        id,
        params.userId,
        appId,
        params.tier,
        params.plan,
        params.source,
        params.sourceRef,
        expiresAt,
        params.now,
        params.now,
      ]
    )

    return {
      id,
      appId,
      tier: params.tier,
      plan: params.plan,
      status: 'active',
      source: params.source,
      sourceRef: params.sourceRef,
      expiresAt,
      createdAt: params.now,
    }
  }

  async function claimPendingGrantsForUser(user: UserRow, now: number): Promise<number> {
    const pending = await db.queryAll<PendingGrantRow>(
      `SELECT * FROM pending_grants WHERE email = ? AND app_id = ? AND claimed_at IS NULL ORDER BY created_at ASC`,
      [user.email, appId]
    )
    let claimed = 0
    for (const row of pending) {
      const updated = await db.run(
        `UPDATE pending_grants SET claimed_by_user_id = ?, claimed_at = ? WHERE id = ? AND claimed_at IS NULL`,
        [user.id, now, row.id]
      )
      if (updated.changes !== 1) continue
      await grantLicenseToUser({
        userId: user.id,
        tier: row.tier === 'pro' ? 'pro' : 'free',
        plan: row.plan === 'monthly' || row.plan === 'yearly' ? row.plan : 'lifetime',
        durationDays: row.duration_days === null ? null : Number(row.duration_days),
        source:
          row.source === 'afdian_webhook' ||
          row.source === 'afdian_claim' ||
          row.source === 'admin'
            ? row.source
            : 'redeem_code',
        sourceRef: row.source_ref,
        now,
      })
      if (row.source === 'afdian_webhook') {
        await db.run(
          `UPDATE afdian_orders SET claimed_by_user_id = ?, claimed_at = ? WHERE out_trade_no = ? AND claimed_by_user_id IS NULL`,
          [user.id, now, row.source_ref]
        )
      }
      claimed += 1
    }
    return claimed
  }

  async function buildSignedCertificate(
    user: UserRow,
    device: DeviceRow,
    license: LicenseGrant | null,
    now: number
  ): Promise<SignedLicenseCertificate> {
    const tier: LicenseTier = license?.tier === 'pro' ? 'pro' : 'free'
    const plan: LicensePlan = license?.plan ?? 'lifetime'
    const expiresAt = license?.expiresAt ?? null
    const rawOfflineUntil = now + offlineGraceMs
    const offlineValidUntil =
      expiresAt !== null ? Math.min(rawOfflineUntil, expiresAt) : rawOfflineUntil

    return signLicensePayload(
      {
        v: 1,
        appId,
        userId: user.id,
        email: user.email,
        deviceId: device.id,
        deviceKey: device.device_key,
        tier,
        plan,
        issuedAt: now,
        expiresAt,
        offlineValidUntil,
      },
      config.licensePrivateKeyJwk
    )
  }

  async function issueSessionPayload(user: UserRow, device: DeviceRow, refreshToken: string | null, now: number) {
    const activeLicense = await resolveBestActiveLicense(user.id, now)
    const certificate = await buildSignedCertificate(user, device, activeLicense, now)
    const activeDevices = await listActiveDevices(user.id)
    const accessToken = await signHmacToken(
      {
        typ: 'access',
        uid: user.id,
        did: device.id,
        dkey: device.device_key,
        email: user.email,
        iat: now,
        exp: now + ACCESS_TOKEN_TTL_MS,
      } satisfies AccessTokenPayload,
      config.authSecret
    )
    return {
      ok: true as const,
      accessToken,
      ...(refreshToken ? { refreshToken } : {}),
      user: rowToAccount(user),
      license: activeLicense,
      isPro: Boolean(activeLicense && activeLicense.tier === 'pro'),
      certificate,
      devices: activeDevices.map((d) => rowToDevice(d, device.id)),
      maxDevices,
    }
  }

  async function registerOrUpdateDevice(params: {
    user: UserRow
    deviceKey: string
    deviceName: string
    platform: string
    now: number
  }): Promise<
    | { ok: true; device: DeviceRow; refreshToken: string }
    | { ok: false; activeDevices: DeviceRow[] }
  > {
    const existing = await db.queryOne<DeviceRow>(
      `SELECT * FROM devices WHERE user_id = ? AND device_key = ?`,
      [params.user.id, params.deviceKey]
    )
    const activeDevices = await listActiveDevices(params.user.id)
    const alreadyActive = Boolean(existing && existing.revoked_at === null)
    if (!alreadyActive && activeDevices.length >= maxDevices) {
      return { ok: false, activeDevices }
    }

    const refreshToken = randomToken('rt')
    const refreshHash = await sha256Hex(refreshToken)

    if (existing) {
      await db.run(
        `UPDATE devices
         SET device_name = ?, platform = ?, refresh_token_hash = ?, last_seen_at = ?, revoked_at = NULL
         WHERE id = ?`,
        [params.deviceName, params.platform, refreshHash, params.now, existing.id]
      )
      const updated = await db.queryOne<DeviceRow>(`SELECT * FROM devices WHERE id = ?`, [
        existing.id,
      ])
      return { ok: true, device: updated!, refreshToken }
    }

    const deviceId = randomId('dev')
    await db.run(
      `INSERT INTO devices (id, user_id, device_key, device_name, platform, refresh_token_hash, last_seen_at, revoked_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
      [
        deviceId,
        params.user.id,
        params.deviceKey,
        params.deviceName,
        params.platform,
        refreshHash,
        params.now,
        params.now,
      ]
    )
    const created = await db.queryOne<DeviceRow>(`SELECT * FROM devices WHERE id = ?`, [deviceId])
    return { ok: true, device: created!, refreshToken }
  }

  async function requireAuth(authHeader: string | undefined): Promise<
    | { ok: true; user: UserRow; device: DeviceRow }
    | { ok: false; status: 401; error: string; code: string }
  > {
    const raw = authHeader?.trim() ?? ''
    const token = raw.toLowerCase().startsWith('bearer ') ? raw.slice(7).trim() : ''
    if (!token) {
      return { ok: false, status: 401, error: '请先登录账号', code: 'UNAUTHORIZED' }
    }
    const payload = await verifyHmacToken<AccessTokenPayload>(token, config.authSecret, getNow())
    if (!payload || payload.typ !== 'access') {
      return { ok: false, status: 401, error: '登录凭证已过期，请刷新或重新登录', code: 'TOKEN_EXPIRED' }
    }
    const [user, device] = await Promise.all([
      db.queryOne<UserRow>(`SELECT * FROM users WHERE id = ?`, [payload.uid]),
      db.queryOne<DeviceRow>(`SELECT * FROM devices WHERE id = ? AND user_id = ?`, [
        payload.did,
        payload.uid,
      ]),
    ])
    if (!user) {
      return { ok: false, status: 401, error: '账号不存在', code: 'ACCOUNT_NOT_FOUND' }
    }
    if (!device || device.revoked_at !== null) {
      return {
        ok: false,
        status: 401,
        error: '当前设备已被移除授权，请重新登录',
        code: 'DEVICE_REVOKED',
      }
    }
    return { ok: true, user, device }
  }

  // ==================== 健康检查与基础信息 ====================
  app.get('/api/v1/health', (c) => {
    return c.json({
      ok: true,
      app: 'TavernChatCloud',
      appId,
      maxDevices,
      offlineGraceDays: Math.round(offlineGraceMs / DAY_MS),
      afdianEnabled: afdianClient.isConfigured(),
      ...(config.exposePublicKeyInHealth ? { publicKeyJwk: config.licensePublicKeyJwk } : {}),
    })
  })

  // ==================== 1. 发送邮箱验证码 ====================
  app.post('/api/v1/auth/send-code', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>
    const email = normalizeEmail(body.email)
    if (!isValidEmailFormat(email)) {
      return c.json({ ok: false, error: '请输入有效的电子邮箱地址' }, 400)
    }

    const now = getNow()
    const latest = await db.queryOne<EmailCodeRow>(
      `SELECT * FROM email_codes WHERE email = ? ORDER BY created_at DESC LIMIT 1`,
      [email]
    )
    if (latest && otpCooldownMs > 0 && now - Number(latest.created_at) < otpCooldownMs) {
      const waitSec = Math.ceil((otpCooldownMs - (now - Number(latest.created_at))) / 1000)
      return c.json({ ok: false, error: `发送过于频繁，请 ${waitSec} 秒后再试` }, 429)
    }

    const recentHour = await db.queryOne<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM email_codes WHERE email = ? AND created_at > ?`,
      [email, now - 60 * 60 * 1000]
    )
    if (Number(recentHour?.cnt ?? 0) >= MAX_OTP_PER_HOUR) {
      return c.json({ ok: false, error: '该邮箱 1 小时内获取验证码次数过多，请稍后再试' }, 429)
    }

    const code = randomNumericCode(6)
    const codeHash = await sha256Hex(`${email}:${code}:${config.authSecret}`)
    await db.run(
      `INSERT INTO email_codes (id, email, code_hash, purpose, attempts, expires_at, consumed_at, created_at)
       VALUES (?, ?, ?, 'login', 0, ?, NULL, ?)`,
      [randomId('otp'), email, codeHash, now + OTP_TTL_MS, now]
    )

    try {
      await mailer.sendLoginCode(email, code, Math.round(OTP_TTL_MS / 60_000))
    } catch (err) {
      return c.json(
        {
          ok: false,
          error: err instanceof Error ? err.message : '验证码发送失败，请稍后重试',
        },
        502
      )
    }

    return c.json({
      ok: true,
      cooldownSec: Math.ceil(otpCooldownMs / 1000),
      ...(config.devReturnEmailCode ? { devCode: code } : {}),
    })
  })

  // ==================== 2. 校验验证码并登录/注册（可选同时设置/重置密码） ====================
  app.post('/api/v1/auth/verify-code', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>
    const email = normalizeEmail(body.email)
    const code = typeof body.code === 'string' ? body.code.trim() : ''
    const { deviceKey, deviceName, platform } = sanitizeDeviceMeta(body)
    const rawPassword = typeof body.password === 'string' ? body.password : ''

    if (!isValidEmailFormat(email)) {
      return c.json({ ok: false, error: '请输入有效的电子邮箱地址' }, 400)
    }
    if (!/^\d{6}$/.test(code)) {
      return c.json({ ok: false, error: '请输入 6 位数字验证码' }, 400)
    }
    if (!deviceKey) {
      return c.json({ ok: false, error: '缺少设备标识（deviceKey）' }, 400)
    }
    if (rawPassword) {
      const pwCheck = validatePasswordInput(rawPassword)
      if (!pwCheck.ok) {
        return c.json({ ok: false, error: pwCheck.error }, 400)
      }
    }

    const now = getNow()
    const latest = await db.queryOne<EmailCodeRow>(
      `SELECT * FROM email_codes WHERE email = ? AND consumed_at IS NULL ORDER BY created_at DESC LIMIT 1`,
      [email]
    )
    if (!latest || Number(latest.expires_at) < now) {
      return c.json({ ok: false, error: '验证码已失效或不存在，请重新获取' }, 400)
    }
    if (Number(latest.attempts) >= MAX_OTP_ATTEMPTS) {
      return c.json({ ok: false, error: '验证码错误次数过多，请重新获取新验证码' }, 400)
    }

    const expectedHash = await sha256Hex(`${email}:${code}:${config.authSecret}`)
    if (!constantTimeEqual(latest.code_hash, expectedHash)) {
      await db.run(`UPDATE email_codes SET attempts = attempts + 1 WHERE id = ?`, [latest.id])
      return c.json({ ok: false, error: '验证码不正确，请重新核对' }, 400)
    }

    const consumed = await db.run(
      `UPDATE email_codes SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL`,
      [now, latest.id]
    )
    if (consumed.changes !== 1) {
      return c.json({ ok: false, error: '验证码已被使用，请重新获取' }, 400)
    }

    const nextPasswordHash = rawPassword ? await hashPassword(rawPassword, config.authSecret) : null

    let user = await db.queryOne<UserRow>(`SELECT * FROM users WHERE email = ?`, [email])
    if (!user) {
      const userId = randomId('usr')
      const nickname = defaultNicknameForEmail(email)
      await db.run(
        `INSERT INTO users (id, email, nickname, password_hash, password_failed_attempts, password_locked_until, created_at, updated_at)
         VALUES (?, ?, ?, ?, 0, NULL, ?, ?)`,
        [userId, email, nickname, nextPasswordHash ?? '', now, now]
      )
      user = await db.queryOne<UserRow>(`SELECT * FROM users WHERE id = ?`, [userId])
    } else if (nextPasswordHash !== null) {
      await db.run(
        `UPDATE users
         SET password_hash = ?, password_failed_attempts = 0, password_locked_until = NULL, updated_at = ?
         WHERE id = ?`,
        [nextPasswordHash, now, user.id]
      )
      user = await db.queryOne<UserRow>(`SELECT * FROM users WHERE id = ?`, [user.id])
    } else if (user.password_failed_attempts || user.password_locked_until) {
      await db.run(
        `UPDATE users SET password_failed_attempts = 0, password_locked_until = NULL WHERE id = ?`,
        [user.id]
      )
      user = await db.queryOne<UserRow>(`SELECT * FROM users WHERE id = ?`, [user.id])
    }
    if (!user) {
      return c.json({ ok: false, error: '创建账号失败，请稍后重试' }, 500)
    }

    const autoGrantedCount = await claimPendingGrantsForUser(user, now)
    const reg = await registerOrUpdateDevice({ user, deviceKey, deviceName, platform, now })
    if (!reg.ok) {
      const replaceToken = await signHmacToken(
        {
          typ: 'replace_device',
          uid: user.id,
          email: user.email,
          dkey: deviceKey,
          dname: deviceName,
          platform,
          iat: now,
          exp: now + REPLACE_TOKEN_TTL_MS,
        } satisfies ReplaceTokenPayload,
        config.authSecret
      )
      return c.json(
        {
          ok: false,
          code: 'DEVICE_LIMIT_REACHED',
          error: `该账号已绑定 ${maxDevices} 台常用设备，请选择移除一台旧设备后继续登录`,
          maxDevices,
          replaceToken,
          devices: reg.activeDevices.map((d) => rowToDevice(d)),
        },
        409
      )
    }

    const session = await issueSessionPayload(user, reg.device, reg.refreshToken, now)
    return c.json({ ...session, autoGrantedCount })
  })

  // ==================== 2b. 邮箱 + 密码直接登录 ====================
  app.post('/api/v1/auth/login-password', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>
    const email = normalizeEmail(body.email)
    const password = typeof body.password === 'string' ? body.password : ''
    const { deviceKey, deviceName, platform } = sanitizeDeviceMeta(body)

    if (!isValidEmailFormat(email)) {
      return c.json({ ok: false, error: '请输入有效的电子邮箱地址' }, 400)
    }
    if (!password) {
      return c.json({ ok: false, error: '请输入登录密码' }, 400)
    }
    if (!deviceKey) {
      return c.json({ ok: false, error: '缺少设备标识（deviceKey）' }, 400)
    }

    const now = getNow()
    const user = await db.queryOne<UserRow>(`SELECT * FROM users WHERE email = ?`, [email])
    if (!user || !user.password_hash) {
      return c.json(
        {
          ok: false,
          code: 'PASSWORD_NOT_SET',
          error: '该邮箱尚未设置登录密码，请通过邮箱验证码设置密码',
        },
        400
      )
    }

    const lockedUntil =
      user.password_locked_until === null || user.password_locked_until === undefined
        ? 0
        : Number(user.password_locked_until)
    if (lockedUntil > now) {
      const waitMin = Math.max(1, Math.ceil((lockedUntil - now) / 60_000))
      return c.json(
        {
          ok: false,
          code: 'PASSWORD_LOCKED',
          error: `密码错误次数过多，请 ${waitMin} 分钟后再试，或使用邮箱验证码登录重置`,
        },
        429
      )
    }

    const matched = await verifyPassword(password, user.password_hash, config.authSecret)
    if (!matched) {
      const nextAttempts = Number(user.password_failed_attempts ?? 0) + 1
      if (nextAttempts >= MAX_PASSWORD_ATTEMPTS) {
        await db.run(
          `UPDATE users SET password_failed_attempts = 0, password_locked_until = ? WHERE id = ?`,
          [now + PASSWORD_LOCK_MS, user.id]
        )
        return c.json(
          {
            ok: false,
            code: 'PASSWORD_LOCKED',
            error: '密码连续错误次数过多，已临时锁定 15 分钟，可使用邮箱验证码登录重置',
          },
          429
        )
      }
      await db.run(`UPDATE users SET password_failed_attempts = ? WHERE id = ?`, [
        nextAttempts,
        user.id,
      ])
      return c.json({ ok: false, error: '邮箱或密码不正确' }, 401)
    }

    if (user.password_failed_attempts || user.password_locked_until) {
      await db.run(
        `UPDATE users SET password_failed_attempts = 0, password_locked_until = NULL WHERE id = ?`,
        [user.id]
      )
    }

    const autoGrantedCount = await claimPendingGrantsForUser(user, now)
    const reg = await registerOrUpdateDevice({ user, deviceKey, deviceName, platform, now })
    if (!reg.ok) {
      const replaceToken = await signHmacToken(
        {
          typ: 'replace_device',
          uid: user.id,
          email: user.email,
          dkey: deviceKey,
          dname: deviceName,
          platform,
          iat: now,
          exp: now + REPLACE_TOKEN_TTL_MS,
        } satisfies ReplaceTokenPayload,
        config.authSecret
      )
      return c.json(
        {
          ok: false,
          code: 'DEVICE_LIMIT_REACHED',
          error: `该账号已绑定 ${maxDevices} 台常用设备，请选择移除一台旧设备后继续登录`,
          maxDevices,
          replaceToken,
          devices: reg.activeDevices.map((d) => rowToDevice(d)),
        },
        409
      )
    }

    const session = await issueSessionPayload(user, reg.device, reg.refreshToken, now)
    return c.json({ ...session, autoGrantedCount })
  })

  // ==================== 3. 超限时替换旧设备并完成登录 ====================
  app.post('/api/v1/auth/replace-device', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>
    const replaceToken = typeof body.replaceToken === 'string' ? body.replaceToken.trim() : ''
    const revokeDeviceId = typeof body.revokeDeviceId === 'string' ? body.revokeDeviceId.trim() : ''

    if (!replaceToken || !revokeDeviceId) {
      return c.json({ ok: false, error: '参数不完整' }, 400)
    }

    const payload = await verifyHmacToken<ReplaceTokenPayload>(
      replaceToken,
      config.authSecret,
      getNow()
    )
    if (!payload || payload.typ !== 'replace_device') {
      return c.json({ ok: false, error: '设备替换会话已超时，请重新获取验证码登录' }, 401)
    }

    const now = getNow()
    const user = await db.queryOne<UserRow>(`SELECT * FROM users WHERE id = ?`, [payload.uid])
    if (!user) {
      return c.json({ ok: false, error: '账号不存在' }, 404)
    }

    const revoked = await db.run(
      `UPDATE devices SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL`,
      [now, revokeDeviceId, user.id]
    )
    if (revoked.changes !== 1) {
      return c.json({ ok: false, error: '所选旧设备已失效或不存在' }, 404)
    }

    const reg = await registerOrUpdateDevice({
      user,
      deviceKey: payload.dkey,
      deviceName: payload.dname,
      platform: payload.platform,
      now,
    })
    if (!reg.ok) {
      return c.json({ ok: false, error: '当前绑定设备仍超过上限，请重试' }, 409)
    }

    const session = await issueSessionPayload(user, reg.device, reg.refreshToken, now)
    return c.json(session)
  })

  // ==================== 4. 刷新登录态与离线授权证书 ====================
  app.post('/api/v1/auth/refresh', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>
    const refreshToken = typeof body.refreshToken === 'string' ? body.refreshToken.trim() : ''
    const { deviceKey, deviceName, platform } = sanitizeDeviceMeta(body)

    if (!refreshToken || !deviceKey) {
      return c.json({ ok: false, error: '缺少刷新凭证或设备标识' }, 400)
    }

    const refreshHash = await sha256Hex(refreshToken)
    const device = await db.queryOne<DeviceRow>(
      `SELECT * FROM devices WHERE device_key = ? AND refresh_token_hash = ?`,
      [deviceKey, refreshHash]
    )
    if (!device) {
      return c.json(
        { ok: false, code: 'REFRESH_INVALID', error: '登录凭证已失效，请重新登录' },
        401
      )
    }
    if (device.revoked_at !== null) {
      return c.json(
        { ok: false, code: 'DEVICE_REVOKED', error: '当前设备已被解绑，请重新登录' },
        401
      )
    }

    const user = await db.queryOne<UserRow>(`SELECT * FROM users WHERE id = ?`, [device.user_id])
    if (!user) {
      return c.json({ ok: false, code: 'ACCOUNT_NOT_FOUND', error: '账号不存在' }, 401)
    }

    const now = getNow()
    const autoGrantedCount = await claimPendingGrantsForUser(user, now)
    const nextRefreshToken = randomToken('rt')
    const nextRefreshHash = await sha256Hex(nextRefreshToken)

    await db.run(
      `UPDATE devices SET refresh_token_hash = ?, device_name = ?, platform = ?, last_seen_at = ? WHERE id = ?`,
      [
        nextRefreshHash,
        body.deviceName ? deviceName : device.device_name,
        body.platform ? platform : device.platform,
        now,
        device.id,
      ]
    )
    const updatedDevice = (await db.queryOne<DeviceRow>(`SELECT * FROM devices WHERE id = ?`, [
      device.id,
    ]))!

    const session = await issueSessionPayload(user, updatedDevice, nextRefreshToken, now)
    return c.json({ ...session, autoGrantedCount })
  })

  // ==================== 5. 退出登录（自动释放当前设备名额） ====================
  app.post('/api/v1/auth/logout', async (c) => {
    const auth = await requireAuth(c.req.header('Authorization'))
    if (!auth.ok) {
      return c.json({ ok: false, code: auth.code, error: auth.error }, auth.status)
    }
    await db.run(`UPDATE devices SET revoked_at = ? WHERE id = ? AND user_id = ?`, [
      getNow(),
      auth.device.id,
      auth.user.id,
    ])
    return c.json({ ok: true })
  })

  // ==================== 6. 获取账号详情与设备列表 ====================
  app.get('/api/v1/account/me', async (c) => {
    const auth = await requireAuth(c.req.header('Authorization'))
    if (!auth.ok) {
      return c.json({ ok: false, code: auth.code, error: auth.error }, auth.status)
    }
    const now = getNow()
    const autoGrantedCount = await claimPendingGrantsForUser(auth.user, now)
    await db.run(`UPDATE devices SET last_seen_at = ? WHERE id = ?`, [now, auth.device.id])
    const activeLicense = await resolveBestActiveLicense(auth.user.id, now)
    const certificate = await buildSignedCertificate(auth.user, auth.device, activeLicense, now)
    const activeDevices = await listActiveDevices(auth.user.id)
    return c.json({
      ok: true,
      user: rowToAccount(auth.user),
      license: activeLicense,
      isPro: Boolean(activeLicense && activeLicense.tier === 'pro'),
      certificate,
      devices: activeDevices.map((d) => rowToDevice(d, auth.device.id)),
      maxDevices,
      autoGrantedCount,
    })
  })

  // ==================== 6b. 更新用户昵称与自定义头像 ====================
  const handleUpdateProfile = async (c: {
    req: { header: (name: string) => string | undefined; json: () => Promise<unknown> }
    json: (data: unknown, status?: 200 | 400 | 401 | 500) => Response
  }) => {
    const auth = await requireAuth(c.req.header('Authorization'))
    if (!auth.ok) {
      return c.json({ ok: false, code: auth.code, error: auth.error }, auth.status)
    }
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>

    let nextNickname = auth.user.nickname
    if (body.nickname !== undefined) {
      if (typeof body.nickname !== 'string') {
        return c.json({ ok: false, error: '昵称格式无效' }, 400)
      }
      const trimmed = body.nickname.trim()
      if (!trimmed || trimmed.length > 24) {
        return c.json({ ok: false, error: '昵称长度需在 1 到 24 个字符之间' }, 400)
      }
      nextNickname = trimmed
    }

    let nextAvatar = typeof auth.user.avatar === 'string' ? auth.user.avatar : ''
    if (body.avatar !== undefined) {
      if (typeof body.avatar !== 'string') {
        return c.json({ ok: false, error: '头像格式无效' }, 400)
      }
      const rawAvatar = body.avatar.trim()
      if (rawAvatar === '') {
        nextAvatar = ''
      } else {
        const validDataUrl = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(
          rawAvatar
        )
        if (!validDataUrl) {
          return c.json({ ok: false, error: '仅支持 PNG / JPG / WebP 头像图片' }, 400)
        }
        if (rawAvatar.length > 48_000) {
          return c.json({ ok: false, error: '头像图片过大，请选择更小图片或重新裁剪' }, 400)
        }
        nextAvatar = rawAvatar
      }
    }

    const now = getNow()
    await db.run(
      `UPDATE users SET nickname = ?, avatar = ?, updated_at = ? WHERE id = ?`,
      [nextNickname, nextAvatar, now, auth.user.id]
    )
    const updated = await db.queryOne<UserRow>(`SELECT * FROM users WHERE id = ?`, [auth.user.id])
    if (!updated) {
      return c.json({ ok: false, error: '更新资料失败' }, 500)
    }
    return c.json({
      ok: true,
      user: rowToAccount(updated),
    })
  }

  app.post('/api/v1/account/profile', (c) => handleUpdateProfile(c))
  app.patch('/api/v1/account/profile', (c) => handleUpdateProfile(c))

  // ==================== 6c. 设置或修改登录密码 ====================
  const handleUpdatePassword = async (c: {
    req: { header: (name: string) => string | undefined; json: () => Promise<unknown> }
    json: (data: unknown, status?: 200 | 400 | 401 | 500) => Response
  }) => {
    const auth = await requireAuth(c.req.header('Authorization'))
    if (!auth.ok) {
      return c.json({ ok: false, code: auth.code, error: auth.error }, auth.status)
    }
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>
    const pwCheck = validatePasswordInput(body.password)
    if (!pwCheck.ok) {
      return c.json({ ok: false, error: pwCheck.error }, 400)
    }

    if (auth.user.password_hash) {
      const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : ''
      if (!currentPassword) {
        return c.json({ ok: false, error: '请输入当前密码' }, 400)
      }
      const matched = await verifyPassword(
        currentPassword,
        auth.user.password_hash,
        config.authSecret
      )
      if (!matched) {
        return c.json({ ok: false, error: '当前密码不正确' }, 401)
      }
    }

    const now = getNow()
    const nextHash = await hashPassword(pwCheck.value, config.authSecret)
    await db.run(
      `UPDATE users
       SET password_hash = ?, password_failed_attempts = 0, password_locked_until = NULL, updated_at = ?
       WHERE id = ?`,
      [nextHash, now, auth.user.id]
    )
    const updated = await db.queryOne<UserRow>(`SELECT * FROM users WHERE id = ?`, [auth.user.id])
    if (!updated) {
      return c.json({ ok: false, error: '更新密码失败' }, 500)
    }
    return c.json({
      ok: true,
      user: rowToAccount(updated),
    })
  }

  app.post('/api/v1/account/password', (c) => handleUpdatePassword(c))
  app.patch('/api/v1/account/password', (c) => handleUpdatePassword(c))

  // ==================== 7. 自助解绑设备 ====================
  app.delete('/api/v1/account/devices/:deviceId', async (c) => {
    const auth = await requireAuth(c.req.header('Authorization'))
    if (!auth.ok) {
      return c.json({ ok: false, code: auth.code, error: auth.error }, auth.status)
    }
    const targetId = c.req.param('deviceId')
    const now = getNow()
    const res = await db.run(
      `UPDATE devices SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL`,
      [now, targetId, auth.user.id]
    )
    if (res.changes !== 1) {
      return c.json({ ok: false, error: '设备不存在或已解绑' }, 404)
    }
    const activeDevices = await listActiveDevices(auth.user.id)
    return c.json({
      ok: true,
      revokedSelf: targetId === auth.device.id,
      devices: activeDevices.map((d) => rowToDevice(d, auth.device.id)),
      maxDevices,
    })
  })

  // ==================== 8. 通用激活码兑换（小红书千帆 / 活动赠码） ====================
  app.post('/api/v1/licenses/redeem', async (c) => {
    const auth = await requireAuth(c.req.header('Authorization'))
    if (!auth.ok) {
      return c.json({ ok: false, code: auth.code, error: auth.error }, auth.status)
    }
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>
    const rawCode = typeof body.code === 'string' ? body.code : ''
    const code = normalizeRedeemCode(rawCode)
    if (!code) {
      return c.json({ ok: false, error: '请输入激活码' }, 400)
    }

    const record = await db.queryOne<RedeemCodeRow>(
      `SELECT * FROM redeem_codes WHERE code = ? AND app_id = ?`,
      [code, appId]
    )
    if (!record) {
      return c.json({ ok: false, error: '激活码不存在，请核对后重试' }, 404)
    }

    const maxUses = record.max_uses === undefined ? 1 : Number(record.max_uses)
    if (maxUses < 0) {
      return c.json({ ok: false, error: '该激活码已停用' }, 409)
    }

    const now = getNow()

    if (maxUses === 1) {
      if (record.redeemed_by_user_id) {
        if (record.redeemed_by_user_id === auth.user.id) {
          const activeLicense = await resolveBestActiveLicense(auth.user.id, now)
          const certificate = await buildSignedCertificate(auth.user, auth.device, activeLicense, now)
          return c.json({
            ok: true,
            alreadyOwned: true,
            message: '该激活码已绑定到你的当前账号，已为你同步最新授权状态',
            license: activeLicense,
            isPro: Boolean(activeLicense && activeLicense.tier === 'pro'),
            certificate,
          })
        }
        return c.json({ ok: false, error: '该激活码已被其他账号使用' }, 409)
      }

      const locked = await db.run(
        `UPDATE redeem_codes
         SET redeemed_by_user_id = ?, redeemed_at = ?, used_count = 1
         WHERE code = ? AND app_id = ? AND redeemed_by_user_id IS NULL`,
        [auth.user.id, now, code, appId]
      )
      if (locked.changes !== 1) {
        return c.json({ ok: false, error: '该激活码刚被兑换，请刷新状态后重试' }, 409)
      }
      await db.run(
        `INSERT OR IGNORE INTO redeem_code_redemptions (code, user_id, redeemed_at) VALUES (?, ?, ?)`,
        [code, auth.user.id, now]
      )
    } else {
      const existingRedemption = await db.queryOne<{ code: string }>(
        `SELECT code FROM redeem_code_redemptions WHERE code = ? AND user_id = ?`,
        [code, auth.user.id]
      )
      if (existingRedemption || record.redeemed_by_user_id === auth.user.id) {
        const activeLicense = await resolveBestActiveLicense(auth.user.id, now)
        const certificate = await buildSignedCertificate(auth.user, auth.device, activeLicense, now)
        return c.json({
          ok: true,
          alreadyOwned: true,
          message: '该激活码已绑定到你的当前账号，已为你同步最新授权状态',
          license: activeLicense,
          isPro: Boolean(activeLicense && activeLicense.tier === 'pro'),
          certificate,
        })
      }

      const inserted = await db.run(
        `INSERT OR IGNORE INTO redeem_code_redemptions (code, user_id, redeemed_at) VALUES (?, ?, ?)`,
        [code, auth.user.id, now]
      )
      if (inserted.changes !== 1) {
        const activeLicense = await resolveBestActiveLicense(auth.user.id, now)
        const certificate = await buildSignedCertificate(auth.user, auth.device, activeLicense, now)
        return c.json({
          ok: true,
          alreadyOwned: true,
          message: '该激活码已绑定到你的当前账号，已为你同步最新授权状态',
          license: activeLicense,
          isPro: Boolean(activeLicense && activeLicense.tier === 'pro'),
          certificate,
        })
      }

      const updated =
        maxUses === 0
          ? await db.run(
              `UPDATE redeem_codes
               SET used_count = used_count + 1, redeemed_at = ?
               WHERE code = ? AND app_id = ? AND max_uses = 0`,
              [now, code, appId]
            )
          : await db.run(
              `UPDATE redeem_codes
               SET used_count = used_count + 1, redeemed_at = ?
               WHERE code = ? AND app_id = ? AND max_uses > 0 AND used_count < max_uses`,
              [now, code, appId]
            )

      if (updated.changes !== 1) {
        await db.run(`DELETE FROM redeem_code_redemptions WHERE code = ? AND user_id = ?`, [
          code,
          auth.user.id,
        ])
        return c.json({ ok: false, error: '该激活码已达到使用次数上限或已停用' }, 409)
      }
    }

    await grantLicenseToUser({
      userId: auth.user.id,
      tier: record.tier === 'pro' ? 'pro' : 'free',
      plan: record.plan === 'monthly' || record.plan === 'yearly' ? record.plan : 'lifetime',
      durationDays: record.duration_days === null ? null : Number(record.duration_days),
      source: 'redeem_code',
      sourceRef: code,
      now,
    })

    const activeLicense = await resolveBestActiveLicense(auth.user.id, now)
    const certificate = await buildSignedCertificate(auth.user, auth.device, activeLicense, now)
    return c.json({
      ok: true,
      message: '激活成功！已解锁 TavernChat Pro 永久买断版',
      license: activeLicense,
      isPro: Boolean(activeLicense && activeLicense.tier === 'pro'),
      certificate,
    })
  })

  // ==================== 9. 爱发电订单号一键认领 ====================
  app.post('/api/v1/licenses/claim-afdian', async (c) => {
    const auth = await requireAuth(c.req.header('Authorization'))
    if (!auth.ok) {
      return c.json({ ok: false, code: auth.code, error: auth.error }, auth.status)
    }
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>
    const outTradeNo = typeof body.outTradeNo === 'string' ? body.outTradeNo.trim() : ''
    if (!outTradeNo || outTradeNo.length < 6 || outTradeNo.length > 64) {
      return c.json({ ok: false, error: '请输入有效的爱发电订单号' }, 400)
    }

    const now = getNow()
    const existing = await db.queryOne<AfdianOrderRow>(
      `SELECT * FROM afdian_orders WHERE out_trade_no = ?`,
      [outTradeNo]
    )
    if (existing) {
      if (existing.claimed_by_user_id === auth.user.id) {
        const activeLicense = await resolveBestActiveLicense(auth.user.id, now)
        const certificate = await buildSignedCertificate(auth.user, auth.device, activeLicense, now)
        return c.json({
          ok: true,
          alreadyOwned: true,
          message: '该爱发电订单已绑定到当前账号，已同步最新授权',
          license: activeLicense,
          isPro: Boolean(activeLicense && activeLicense.tier === 'pro'),
          certificate,
        })
      }
      if (existing.claimed_by_user_id) {
        return c.json({ ok: false, error: '该爱发电订单号已被其他账号认领' }, 409)
      }

      const claimed = await db.run(
        `UPDATE afdian_orders SET claimed_by_user_id = ?, claimed_at = ? WHERE out_trade_no = ? AND claimed_by_user_id IS NULL`,
        [auth.user.id, now, outTradeNo]
      )
      if (claimed.changes !== 1) {
        return c.json({ ok: false, error: '该订单号已被其他账号认领' }, 409)
      }
      await db.run(
        `UPDATE pending_grants SET claimed_by_user_id = ?, claimed_at = ? WHERE app_id = ? AND source = 'afdian_webhook' AND source_ref = ? AND claimed_at IS NULL`,
        [auth.user.id, now, appId, outTradeNo]
      )
      await grantLicenseToUser({
        userId: auth.user.id,
        tier: 'pro',
        plan: 'lifetime',
        durationDays: null,
        source: 'afdian_claim',
        sourceRef: outTradeNo,
        now,
      })
      const activeLicense = await resolveBestActiveLicense(auth.user.id, now)
      const certificate = await buildSignedCertificate(auth.user, auth.device, activeLicense, now)
      return c.json({
        ok: true,
        message: '认领成功！已解锁 TavernChat Pro 永久买断版',
        license: activeLicense,
        isPro: Boolean(activeLicense && activeLicense.tier === 'pro'),
        certificate,
      })
    }

    if (!afdianClient.isConfigured()) {
      return c.json(
        {
          ok: false,
          error: '服务端尚未接入爱发电自动查单接口，请稍后重试或联系作者获取激活码',
        },
        503
      )
    }

    let order
    try {
      order = await afdianClient.queryOrder(outTradeNo)
    } catch (err) {
      return c.json(
        { ok: false, error: err instanceof Error ? err.message : '查询爱发电订单失败' },
        502
      )
    }
    if (!order) {
      return c.json({ ok: false, error: '未查询到该爱发电订单号，请核对是否复制完整' }, 404)
    }

    const check = isQualifyingAfdianOrder(order, config.afdian)
    if (!check.ok) {
      return c.json({ ok: false, error: check.reason }, 400)
    }

    try {
      await db.run(
        `INSERT INTO afdian_orders (out_trade_no, app_id, plan_id, plan_title, total_amount, remark, claimed_by_user_id, claimed_at, raw_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          order.outTradeNo,
          appId,
          order.planId,
          order.planTitle,
          order.totalAmount,
          order.remark,
          auth.user.id,
          now,
          JSON.stringify(order.raw),
          now,
        ]
      )
    } catch {
      return c.json({ ok: false, error: '该爱发电订单号刚被认领，请刷新查看状态' }, 409)
    }

    await grantLicenseToUser({
      userId: auth.user.id,
      tier: 'pro',
      plan: 'lifetime',
      durationDays: null,
      source: 'afdian_claim',
      sourceRef: order.outTradeNo,
      now,
    })

    const activeLicense = await resolveBestActiveLicense(auth.user.id, now)
    const certificate = await buildSignedCertificate(auth.user, auth.device, activeLicense, now)
    return c.json({
      ok: true,
      message: '爱发电订单验证通过！已解锁 TavernChat Pro 永久买断版',
      license: activeLicense,
      isPro: Boolean(activeLicense && activeLicense.tier === 'pro'),
      certificate,
    })
  })

  // ==================== 10. 爱发电官方 Webhook（自动入账 / 未注册预留挂账） ====================
  app.post('/api/v1/webhooks/afdian', async (c) => {
    const expectedSecret = config.afdian.webhookSecret?.trim()
    if (expectedSecret) {
      const token = c.req.query('token')?.trim() ?? ''
      if (!token || !constantTimeEqual(token, expectedSecret)) {
        return c.json({ ec: 403, em: 'invalid webhook token' }, 403)
      }
    }

    const body = (await c.req.json().catch(() => ({}))) as {
      data?: { type?: string; order?: unknown }
    }
    const incomingOrder = parseAfdianOrderObject(body.data?.order)
    if (!incomingOrder) {
      return c.json({ ec: 200, em: '' })
    }

    // 若已配置爱发电开发者 Token，则向爱发电官方回查验真，彻底杜绝伪造回调
    let verifiedOrder = incomingOrder
    if (afdianClient.isConfigured()) {
      try {
        const queried = await afdianClient.queryOrder(incomingOrder.outTradeNo)
        if (!queried) {
          return c.json({ ec: 200, em: '' })
        }
        verifiedOrder = queried
      } catch {
        return c.json({ ec: 500, em: 'verify failed' }, 500)
      }
    }

    const check = isQualifyingAfdianOrder(verifiedOrder, config.afdian)
    if (!check.ok) {
      return c.json({ ec: 200, em: '' })
    }

    const now = getNow()
    const existing = await db.queryOne<AfdianOrderRow>(
      `SELECT * FROM afdian_orders WHERE out_trade_no = ?`,
      [verifiedOrder.outTradeNo]
    )
    if (existing?.claimed_by_user_id) {
      return c.json({ ec: 200, em: '' })
    }

    if (!existing) {
      await db.run(
        `INSERT OR IGNORE INTO afdian_orders (out_trade_no, app_id, plan_id, plan_title, total_amount, remark, claimed_by_user_id, claimed_at, raw_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)`,
        [
          verifiedOrder.outTradeNo,
          appId,
          verifiedOrder.planId,
          verifiedOrder.planTitle,
          verifiedOrder.totalAmount,
          verifiedOrder.remark,
          JSON.stringify(verifiedOrder.raw),
          now,
        ]
      )
    }

    const remarkEmail = extractEmailFromRemark(verifiedOrder.remark)
    if (remarkEmail) {
      const user = await db.queryOne<UserRow>(`SELECT * FROM users WHERE email = ?`, [remarkEmail])
      if (user) {
        const locked = await db.run(
          `UPDATE afdian_orders SET claimed_by_user_id = ?, claimed_at = ? WHERE out_trade_no = ? AND claimed_by_user_id IS NULL`,
          [user.id, now, verifiedOrder.outTradeNo]
        )
        if (locked.changes === 1) {
          await grantLicenseToUser({
            userId: user.id,
            tier: 'pro',
            plan: 'lifetime',
            durationDays: null,
            source: 'afdian_webhook',
            sourceRef: verifiedOrder.outTradeNo,
            now,
          })
        }
      } else {
        await db.run(
          `INSERT OR IGNORE INTO pending_grants (id, email, app_id, tier, plan, duration_days, source, source_ref, claimed_by_user_id, claimed_at, created_at)
           VALUES (?, ?, ?, 'pro', 'lifetime', NULL, 'afdian_webhook', ?, NULL, NULL, ?)`,
          [randomId('pg'), remarkEmail, appId, verifiedOrder.outTradeNo, now]
        )
      }
    }

    return c.json({ ec: 200, em: '' })
  })

  // ==================== 11. 管理员卡密批量生成与查询 ====================
  function verifyAdmin(headerValue: string | undefined): boolean {
    const secret = config.adminSecret.trim()
    const supplied = headerValue?.trim() ?? ''
    return Boolean(secret && supplied && constantTimeEqual(supplied, secret))
  }

  app.post('/api/v1/admin/codes/generate', async (c) => {
    if (!verifyAdmin(c.req.header('X-Admin-Secret'))) {
      return c.json({ ok: false, error: '管理员密钥无效' }, 401)
    }
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>
    const count = Math.min(1000, Math.max(1, Number(body.count ?? 10) || 10))
    const prefix = typeof body.prefix === 'string' && body.prefix.trim() ? body.prefix.trim() : 'TC'
    const plan: LicensePlan =
      body.plan === 'monthly' || body.plan === 'yearly' ? body.plan : 'lifetime'
    const durationDays =
      plan === 'lifetime'
        ? null
        : typeof body.durationDays === 'number' && body.durationDays > 0
          ? Math.round(body.durationDays)
          : plan === 'yearly'
            ? 365
            : 30
    const rawMaxUses = body.maxUses
    const maxUses =
      typeof rawMaxUses === 'number' && Number.isFinite(rawMaxUses) && rawMaxUses >= 0
        ? Math.min(100_000, Math.floor(rawMaxUses))
        : 1
    const batchName =
      typeof body.batchName === 'string' && body.batchName.trim()
        ? body.batchName.trim().slice(0, 64)
        : `batch-${new Date(getNow()).toISOString().slice(0, 10)}`
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 120) : ''
    const targetAppId =
      typeof body.appId === 'string' && body.appId.trim() ? body.appId.trim() : appId

    const now = getNow()
    const codes: string[] = []
    let safety = 0
    while (codes.length < count && safety < count * 5) {
      safety += 1
      const candidate = generateRedeemCodeString(prefix)
      const res = await db.run(
        `INSERT OR IGNORE INTO redeem_codes (code, app_id, tier, plan, duration_days, batch_name, note, max_uses, used_count, redeemed_by_user_id, redeemed_at, created_at)
         VALUES (?, ?, 'pro', ?, ?, ?, ?, ?, 0, NULL, NULL, ?)`,
        [candidate, targetAppId, plan, durationDays, batchName, note, maxUses, now]
      )
      if (res.changes === 1) {
        codes.push(candidate)
      }
    }

    return c.json({
      ok: true,
      appId: targetAppId,
      batchName,
      plan,
      durationDays,
      maxUses,
      count: codes.length,
      codes,
    })
  })

  app.post('/api/v1/admin/codes/revoke', async (c) => {
    if (!verifyAdmin(c.req.header('X-Admin-Secret'))) {
      return c.json({ ok: false, error: '管理员密钥无效' }, 401)
    }
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>
    const code = normalizeRedeemCode(typeof body.code === 'string' ? body.code : '')
    if (!code) {
      return c.json({ ok: false, error: '请输入要停用的激活码' }, 400)
    }
    const res = await db.run(
      `UPDATE redeem_codes SET max_uses = -1 WHERE code = ? AND app_id = ?`,
      [code, appId]
    )
    if (res.changes !== 1) {
      return c.json({ ok: false, error: '未找到对应激活码' }, 404)
    }
    return c.json({ ok: true, code, revoked: true })
  })

  app.post('/api/v1/admin/licenses/grant', async (c) => {
    if (!verifyAdmin(c.req.header('X-Admin-Secret'))) {
      return c.json({ ok: false, error: '管理员密钥无效' }, 401)
    }
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>
    const email = normalizeEmail(body.email)
    if (!isValidEmailFormat(email)) {
      return c.json({ ok: false, error: '请输入有效的电子邮箱地址' }, 400)
    }
    const plan: LicensePlan =
      body.plan === 'monthly' || body.plan === 'yearly' ? body.plan : 'lifetime'
    const durationDays =
      plan === 'lifetime'
        ? null
        : typeof body.durationDays === 'number' && body.durationDays > 0
          ? Math.round(body.durationDays)
          : plan === 'yearly'
            ? 365
            : 30
    const note =
      typeof body.note === 'string' && body.note.trim()
        ? body.note.trim().slice(0, 80)
        : 'owner-grant'

    const now = getNow()
    const existingUser = await db.queryOne<UserRow>(`SELECT * FROM users WHERE email = ?`, [email])
    if (existingUser) {
      const existingActive = await resolveBestActiveLicense(existingUser.id, now)
      if (plan === 'lifetime' && existingActive && existingActive.expiresAt === null) {
        return c.json({
          ok: true,
          email,
          mode: 'already_lifetime',
          license: existingActive,
        })
      }
      const license = await grantLicenseToUser({
        userId: existingUser.id,
        tier: 'pro',
        plan,
        durationDays,
        source: 'admin',
        sourceRef: `${note}:${email}`,
        now,
      })
      return c.json({
        ok: true,
        email,
        mode: 'granted_immediately',
        license,
      })
    }

    const sourceRef = `${note}:${email}:${plan}`
    await db.run(
      `INSERT OR IGNORE INTO pending_grants (id, email, app_id, tier, plan, duration_days, source, source_ref, claimed_by_user_id, claimed_at, created_at)
       VALUES (?, ?, ?, 'pro', ?, ?, 'admin', ?, NULL, NULL, ?)`,
      [randomId('pg'), email, appId, plan, durationDays, sourceRef, now]
    )
    return c.json({
      ok: true,
      email,
      mode: 'pending_until_first_login',
      plan,
      durationDays,
    })
  })

  app.get('/api/v1/admin/codes', async (c) => {
    if (!verifyAdmin(c.req.header('X-Admin-Secret'))) {
      return c.json({ ok: false, error: '管理员密钥无效' }, 401)
    }
    const batchName = c.req.query('batch')?.trim()
    const status = c.req.query('status')?.trim()
    const limit = Math.min(500, Math.max(1, Number(c.req.query('limit') ?? 100) || 100))

    const where: string[] = ['app_id = ?']
    const params: Array<string | number | null> = [appId]
    if (batchName) {
      where.push('batch_name = ?')
      params.push(batchName)
    }
    if (status === 'unused') {
      where.push('redeemed_by_user_id IS NULL AND used_count = 0')
    } else if (status === 'used') {
      where.push('(redeemed_by_user_id IS NOT NULL OR used_count > 0)')
    }
    params.push(limit)

    const rows = await db.queryAll<RedeemCodeRow>(
      `SELECT * FROM redeem_codes WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT ?`,
      params
    )
    return c.json({
      ok: true,
      count: rows.length,
      codes: rows.map((r) => ({
        code: r.code,
        appId: r.app_id,
        tier: r.tier,
        plan: r.plan,
        durationDays: r.duration_days,
        batchName: r.batch_name,
        note: r.note,
        maxUses: r.max_uses === undefined ? 1 : Number(r.max_uses),
        usedCount: r.used_count === undefined ? (r.redeemed_by_user_id ? 1 : 0) : Number(r.used_count),
        redeemedByUserId: r.redeemed_by_user_id,
        redeemedAt: r.redeemed_at,
        createdAt: r.created_at,
      })),
    })
  })

  // ==================== 卡牌市场边缘代理（严格主机与路径白名单） ====================
  const MARKET_TEXT_LIMIT = 4 * 1024 * 1024
  const MARKET_BYTES_LIMIT = 6 * 1024 * 1024
  const MARKET_POST_ALLOWED_HOSTS = new Set(['server.pygmalion.chat'])
  const MARKET_IMAGE_ALLOWED_HOSTS = new Set([
    'images.xstavern.com',
    'imagedelivery.net',
    'assets.pygmalion.chat',
    'avatars.charhub.io',
    'bae.ppl.studio',
  ])

  async function readStreamWithLimit(
    body: ReadableStream<Uint8Array>,
    limit: number
  ): Promise<Uint8Array> {
    const reader = body.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > limit) {
          await reader.cancel()
          throw new Error('来源响应超过大小限制')
        }
        chunks.push(value)
      }
    } finally {
      reader.releaseLock()
    }
    const merged = new Uint8Array(size)
    let offset = 0
    for (const chunk of chunks) {
      merged.set(chunk, offset)
      offset += chunk.byteLength
    }
    return merged
  }

  app.post('/api/v1/market/proxy', async (c) => {
    const reqBody = (await c.req.json().catch(() => ({}))) as Record<string, unknown>
    const rawUrl = typeof reqBody.url === 'string' ? reqBody.url.trim() : ''
    const as = reqBody.as === 'bytes' ? 'bytes' : 'text'
    const method = reqBody.method === 'POST' ? 'POST' : 'GET'

    if (!rawUrl || rawUrl.length > 2000) {
      return c.json({ ok: false, error: '缺少有效的来源地址' }, 400)
    }

    let target: URL
    try {
      target = new URL(rawUrl)
    } catch {
      return c.json({ ok: false, error: '来源地址无效' }, 400)
    }

    const plugin = BUILTIN_MARKET_PLUGINS.find(
      (entry) =>
        entry.hosts.includes(target.hostname) &&
        entry.allowedPathPrefixes.some((prefix) => target.pathname.startsWith(prefix))
    )
    if (target.protocol !== 'https:' || !plugin) {
      return c.json({ ok: false, error: '该地址不属于已接入的官方卡牌市场来源' }, 403)
    }
    if (method === 'POST' && !MARKET_POST_ALLOWED_HOSTS.has(target.hostname)) {
      return c.json({ ok: false, error: '该来源不允许 POST 代理请求' }, 403)
    }

    const headers: Record<string, string> = {
      Accept: as === 'bytes' ? 'image/png,application/json;q=0.9,*/*;q=0.8' : 'application/json,text/html;q=0.9,*/*;q=0.8',
      'User-Agent': 'TavernChat-MarketProxy/1.0',
    }
    let upstreamBody: string | undefined
    if (method === 'POST') {
      headers['Content-Type'] = 'application/json'
      upstreamBody = JSON.stringify(reqBody.body ?? {})
    }

    try {
      const upstream = await fetch(target.toString(), {
        method,
        headers,
        body: upstreamBody,
        redirect: 'manual',
        signal: AbortSignal.timeout(25_000),
      })
      if (upstream.status >= 300 && upstream.status < 400) {
        await upstream.body?.cancel().catch(() => {})
        return c.json({ ok: false, error: '来源返回了不受支持的重定向响应' }, 502)
      }
      if (!upstream.ok || !upstream.body) {
        await upstream.body?.cancel().catch(() => {})
        return c.json(
          { ok: false, error: `来源返回 HTTP ${upstream.status}` },
          upstream.status === 401 || upstream.status === 402 || upstream.status === 404
            ? (upstream.status as 401 | 402 | 404)
            : 502
        )
      }

      if (as === 'text') {
        const bytes = await readStreamWithLimit(upstream.body, MARKET_TEXT_LIMIT)
        const text = new TextDecoder().decode(bytes)
        return c.json(
          { ok: true, text },
          200,
          method === 'GET' ? { 'Cache-Control': 'public, max-age=180' } : { 'Cache-Control': 'no-store' }
        )
      }

      const contentType = upstream.headers.get('content-type') ?? ''
      const jsonResponse =
        /application\/json|text\/json/i.test(contentType) ||
        /\.json$/i.test(target.pathname) ||
        /^\/api\/export\/character\/[^/]+\/v2$/i.test(target.pathname)
      if (!jsonResponse && !/image\/png/i.test(contentType)) {
        await upstream.body.cancel().catch(() => {})
        return c.json({ ok: false, error: '来源没有返回 PNG 或 JSON 角色卡' }, 502)
      }

      const bytes = await readStreamWithLimit(upstream.body, MARKET_BYTES_LIMIT)
      if (jsonResponse) {
        try {
          JSON.parse(new TextDecoder().decode(bytes))
        } catch {
          return c.json({ ok: false, error: '下载内容不是有效的 JSON 角色卡' }, 502)
        }
        return new Response(bytes as BodyInit, {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'public, max-age=300',
            'X-Content-Type-Options': 'nosniff',
          },
        })
      }

      try {
        if (!isPngBytes(bytes)) throw new Error('PNG 签名无效')
        JSON.parse(readCharacterJsonFromPng(bytes))
      } catch {
        return c.json({ ok: false, error: '下载内容不是有效的 SillyTavern PNG 角色卡' }, 502)
      }

      return new Response(bytes as BodyInit, {
        status: 200,
        headers: {
          'Content-Type': 'image/png',
          'Cache-Control': 'public, max-age=3600',
          'X-Content-Type-Options': 'nosniff',
        },
      })
    } catch (err) {
      return c.json(
        {
          ok: false,
          error: '读取来源失败：' + (err instanceof Error ? err.message : String(err)),
        },
        502
      )
    }
  })

  app.get('/api/v1/market/image', async (c) => {
    const rawUrl = c.req.query('url')?.trim() ?? ''
    let target: URL
    try {
      target = new URL(rawUrl)
    } catch {
      return c.json({ ok: false, error: '图片地址无效' }, 400)
    }
    if (target.protocol !== 'https:' || !MARKET_IMAGE_ALLOWED_HOSTS.has(target.hostname)) {
      return c.json({ ok: false, error: '图片地址不在受支持的来源范围内' }, 403)
    }
    try {
      const upstream = await fetch(target.toString(), {
        headers: {
          Accept: 'image/avif,image/webp,image/*,*/*;q=0.8',
          ...(target.hostname === 'images.xstavern.com'
            ? { Origin: 'https://chat.xstavern.com', Referer: 'https://chat.xstavern.com/' }
            : {}),
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(20_000),
      })
      if (upstream.status >= 300 && upstream.status < 400) {
        await upstream.body?.cancel().catch(() => {})
        return c.json({ ok: false, error: '图片来源返回了不受支持的重定向响应' }, 502)
      }
      if (!upstream.ok || !upstream.body) {
        await upstream.body?.cancel().catch(() => {})
        return c.json({ ok: false, error: `图片来源返回 HTTP ${upstream.status}` }, 502)
      }
      const bytes = await readStreamWithLimit(upstream.body, MARKET_BYTES_LIMIT)
      return new Response(bytes as BodyInit, {
        status: 200,
        headers: {
          'Content-Type': upstream.headers.get('content-type') || 'image/webp',
          'Cache-Control': 'public, max-age=86400',
          'X-Content-Type-Options': 'nosniff',
        },
      })
    } catch (err) {
      return c.json(
        { ok: false, error: '读取预览图失败：' + (err instanceof Error ? err.message : String(err)) },
        502
      )
    }
  })

  return app
}
