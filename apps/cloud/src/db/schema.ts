import type { SqlDb } from './types.ts'

export const SCHEMA_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    nickname TEXT NOT NULL,
    avatar TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL DEFAULT '',
    password_failed_attempts INTEGER NOT NULL DEFAULT 0,
    password_locked_until INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS email_codes (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    purpose TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    expires_at INTEGER NOT NULL,
    consumed_at INTEGER,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_email_codes_email_created ON email_codes (email, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS devices (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    device_key TEXT NOT NULL,
    device_name TEXT NOT NULL,
    platform TEXT NOT NULL,
    refresh_token_hash TEXT NOT NULL,
    last_seen_at INTEGER NOT NULL,
    revoked_at INTEGER,
    created_at INTEGER NOT NULL,
    UNIQUE(user_id, device_key)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_devices_user_active ON devices (user_id, revoked_at)`,
  `CREATE TABLE IF NOT EXISTS licenses (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    app_id TEXT NOT NULL,
    tier TEXT NOT NULL,
    plan TEXT NOT NULL,
    status TEXT NOT NULL,
    source TEXT NOT NULL,
    source_ref TEXT NOT NULL,
    expires_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_licenses_user_app ON licenses (user_id, app_id, status)`,
  `CREATE TABLE IF NOT EXISTS redeem_codes (
    code TEXT PRIMARY KEY,
    app_id TEXT NOT NULL,
    tier TEXT NOT NULL,
    plan TEXT NOT NULL,
    duration_days INTEGER,
    batch_name TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    max_uses INTEGER NOT NULL DEFAULT 1,
    used_count INTEGER NOT NULL DEFAULT 0,
    redeemed_by_user_id TEXT,
    redeemed_at INTEGER,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_redeem_codes_batch ON redeem_codes (batch_name, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS redeem_code_redemptions (
    code TEXT NOT NULL,
    user_id TEXT NOT NULL,
    redeemed_at INTEGER NOT NULL,
    PRIMARY KEY (code, user_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_redeem_code_redemptions_user ON redeem_code_redemptions (user_id, redeemed_at DESC)`,
  `CREATE TABLE IF NOT EXISTS afdian_orders (
    out_trade_no TEXT PRIMARY KEY,
    app_id TEXT NOT NULL,
    plan_id TEXT NOT NULL DEFAULT '',
    plan_title TEXT NOT NULL DEFAULT '',
    total_amount TEXT NOT NULL DEFAULT '0',
    remark TEXT NOT NULL DEFAULT '',
    claimed_by_user_id TEXT,
    claimed_at INTEGER,
    raw_json TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS pending_grants (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    app_id TEXT NOT NULL,
    tier TEXT NOT NULL,
    plan TEXT NOT NULL,
    duration_days INTEGER,
    source TEXT NOT NULL,
    source_ref TEXT NOT NULL,
    claimed_by_user_id TEXT,
    claimed_at INTEGER,
    created_at INTEGER NOT NULL,
    UNIQUE(app_id, source, source_ref)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_pending_grants_email ON pending_grants (email, claimed_at)`,
]

export const SCHEMA_SQL = `${SCHEMA_STATEMENTS.join(';\n\n')};\n`

export async function ensureCloudSchema(db: SqlDb): Promise<void> {
  for (const stmt of SCHEMA_STATEMENTS) {
    await db.exec(stmt)
  }
  const cols = await db.queryAll<{ name?: string }>(`PRAGMA table_info(users)`)
  if (!cols.some((c) => c.name === 'avatar')) {
    await db.exec(`ALTER TABLE users ADD COLUMN avatar TEXT NOT NULL DEFAULT ''`)
  }
  if (!cols.some((c) => c.name === 'password_hash')) {
    await db.exec(`ALTER TABLE users ADD COLUMN password_hash TEXT NOT NULL DEFAULT ''`)
  }
  if (!cols.some((c) => c.name === 'password_failed_attempts')) {
    await db.exec(
      `ALTER TABLE users ADD COLUMN password_failed_attempts INTEGER NOT NULL DEFAULT 0`
    )
  }
  if (!cols.some((c) => c.name === 'password_locked_until')) {
    await db.exec(`ALTER TABLE users ADD COLUMN password_locked_until INTEGER`)
  }
  const codeCols = await db.queryAll<{ name?: string }>(`PRAGMA table_info(redeem_codes)`)
  if (!codeCols.some((c) => c.name === 'max_uses')) {
    await db.exec(`ALTER TABLE redeem_codes ADD COLUMN max_uses INTEGER NOT NULL DEFAULT 1`)
  }
  if (!codeCols.some((c) => c.name === 'used_count')) {
    await db.exec(`ALTER TABLE redeem_codes ADD COLUMN used_count INTEGER NOT NULL DEFAULT 0`)
  }
}
