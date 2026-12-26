export type LicenseTier = 'free' | 'pro'

export type LicensePlan = 'lifetime' | 'monthly' | 'yearly'

export type LicenseGateMode = 'freemium' | 'required' | 'soft'

export type LicenseSource = 'redeem_code' | 'afdian_webhook' | 'afdian_claim' | 'admin'

export type AccountProfile = {
  id: string
  email: string
  nickname: string
  avatar?: string
  hasPassword?: boolean
  createdAt: number
}

export type DeviceRecord = {
  id: string
  deviceKey: string
  deviceName: string
  platform: string
  lastSeenAt: number
  createdAt: number
  isCurrent?: boolean
}

export type LicenseGrant = {
  id: string
  appId: string
  tier: LicenseTier
  plan: LicensePlan
  status: 'active' | 'revoked'
  source: LicenseSource
  sourceRef: string
  expiresAt: number | null
  createdAt: number
}

export type SignedLicensePayload = {
  v: 1
  appId: string
  userId: string
  email: string
  deviceId: string
  deviceKey: string
  tier: LicenseTier
  plan: LicensePlan
  issuedAt: number
  /** null 表示永久买断，非 null 表示到期时间戳（预留订阅扩展） */
  expiresAt: number | null
  /** 离线验签宽限截止时间戳 */
  offlineValidUntil: number
}

export type SignedLicenseCertificate = {
  alg: 'ES256'
  payload: string
  signature: string
}

export type LicenseJwk = {
  kty?: string
  crv?: string
  x?: string
  y?: string
  d?: string
  ext?: boolean
  key_ops?: string[]
  alg?: string
  use?: string
}

type SubtleCryptoLike = {
  generateKey(
    algorithm: { name: string; namedCurve: string },
    extractable: boolean,
    keyUsages: readonly string[]
  ): Promise<{ publicKey: unknown; privateKey: unknown }>
  exportKey(format: 'jwk', key: unknown): Promise<LicenseJwk>
  importKey(
    format: 'jwk',
    keyData: LicenseJwk,
    algorithm: { name: string; namedCurve: string },
    extractable: boolean,
    keyUsages: readonly string[]
  ): Promise<unknown>
  sign(
    algorithm: { name: string; hash: string },
    key: unknown,
    data: Uint8Array<ArrayBuffer>
  ): Promise<ArrayBuffer>
  verify(
    algorithm: { name: string; hash: string },
    key: unknown,
    signature: Uint8Array<ArrayBuffer>,
    data: Uint8Array<ArrayBuffer>
  ): Promise<boolean>
}

export type LicenseVerificationResult =
  | { valid: true; payload: SignedLicensePayload; isPro: boolean }
  | { valid: false; reason: string }

export const DEFAULT_LICENSE_APP_ID = 'tavernchat'

export const REDEEM_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'

const ES256_KEY_PARAMS = { name: 'ECDSA', namedCurve: 'P-256' } as const
const ES256_SIGN_PARAMS = { name: 'ECDSA', hash: 'SHA-256' } as const

function getSubtleCrypto(): SubtleCryptoLike {
  const c = (globalThis as { crypto?: { subtle?: SubtleCryptoLike } }).crypto
  if (!c?.subtle) {
    throw new Error('当前运行环境不支持 Web Crypto API')
  }
  return c.subtle
}

function utf8ToBytes(text: string): Uint8Array<ArrayBuffer> {
  const encoded = new TextEncoder().encode(text)
  const out = new Uint8Array(new ArrayBuffer(encoded.byteLength))
  out.set(encoded)
  return out
}

function bytesToUtf8(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes)
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!)
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

export function base64UrlDecode(input: string): Uint8Array<ArrayBuffer> {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/')
  const padLen = (4 - (normalized.length % 4)) % 4
  const padded = normalized + '='.repeat(padLen)
  const binary = atob(padded)
  const out = new Uint8Array(new ArrayBuffer(binary.length))
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

/**
 * 规范化激活码（去除空格与常见分隔符、统一大写并补齐标准分组连字符）。
 * 默认格式：TC-XXXX-XXXX-XXXX（同时兼容其他 2~4 位字母前缀，便于未来其他软件复用）。
 */
export function normalizeRedeemCode(raw: string, defaultPrefix = 'TC'): string {
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/[\s_—–·.]+/g, '')
    .replace(/[^A-Z0-9-]/g, '')

  if (!cleaned) return ''

  const compact = cleaned.replace(/-/g, '')
  if (compact.length === 12) {
    return `${defaultPrefix}-${compact.slice(0, 4)}-${compact.slice(4, 8)}-${compact.slice(8, 12)}`
  }

  const prefixMatch = compact.match(/^([A-Z]{2,4})([A-Z0-9]{12})$/)
  if (prefixMatch) {
    const [, prefix, body] = prefixMatch
    return `${prefix}-${body!.slice(0, 4)}-${body!.slice(4, 8)}-${body!.slice(8, 12)}`
  }

  return cleaned
}

export function isValidEmailFormat(raw: string): boolean {
  const email = raw.trim().toLowerCase()
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 254
}

export function normalizeLicenseGateMode(raw: unknown): LicenseGateMode {
  if (raw === 'required' || raw === 'soft' || raw === 'freemium') {
    return raw
  }
  return 'freemium'
}

export function parseLicenseCertificatePayload(
  cert: SignedLicenseCertificate | null | undefined
): SignedLicensePayload | null {
  if (!cert || cert.alg !== 'ES256' || !cert.payload || !cert.signature) {
    return null
  }
  try {
    const raw = JSON.parse(bytesToUtf8(base64UrlDecode(cert.payload))) as Record<string, unknown>
    if (
      raw.v !== 1 ||
      typeof raw.appId !== 'string' ||
      typeof raw.userId !== 'string' ||
      typeof raw.email !== 'string' ||
      typeof raw.deviceId !== 'string' ||
      typeof raw.deviceKey !== 'string' ||
      (raw.tier !== 'free' && raw.tier !== 'pro') ||
      (raw.plan !== 'lifetime' && raw.plan !== 'monthly' && raw.plan !== 'yearly') ||
      typeof raw.issuedAt !== 'number' ||
      typeof raw.offlineValidUntil !== 'number' ||
      (raw.expiresAt !== null && typeof raw.expiresAt !== 'number')
    ) {
      return null
    }
    return {
      v: 1,
      appId: raw.appId,
      userId: raw.userId,
      email: raw.email,
      deviceId: raw.deviceId,
      deviceKey: raw.deviceKey,
      tier: raw.tier,
      plan: raw.plan,
      issuedAt: raw.issuedAt,
      expiresAt: raw.expiresAt,
      offlineValidUntil: raw.offlineValidUntil,
    }
  } catch {
    return null
  }
}

export async function generateLicenseKeyPair(): Promise<{
  publicKeyJwk: LicenseJwk
  privateKeyJwk: LicenseJwk
}> {
  const subtle = getSubtleCrypto()
  const keyPair = await subtle.generateKey(ES256_KEY_PARAMS, true, ['sign', 'verify'])
  const [publicKeyJwk, privateKeyJwk] = await Promise.all([
    subtle.exportKey('jwk', keyPair.publicKey),
    subtle.exportKey('jwk', keyPair.privateKey),
  ])
  return { publicKeyJwk, privateKeyJwk }
}

export async function signLicensePayload(
  payload: SignedLicensePayload,
  privateKeyJwk: LicenseJwk
): Promise<SignedLicenseCertificate> {
  const subtle = getSubtleCrypto()
  const privateKey = await subtle.importKey('jwk', privateKeyJwk, ES256_KEY_PARAMS, false, [
    'sign',
  ])
  const encodedPayload = base64UrlEncode(utf8ToBytes(JSON.stringify(payload)))
  const sigBuf = await subtle.sign(ES256_SIGN_PARAMS, privateKey, utf8ToBytes(encodedPayload))
  return {
    alg: 'ES256',
    payload: encodedPayload,
    signature: base64UrlEncode(new Uint8Array(sigBuf)),
  }
}

export async function verifySignedLicenseCertificate(
  cert: SignedLicenseCertificate | null | undefined,
  publicKeyJwk: LicenseJwk | null | undefined,
  options?: {
    now?: number
    expectedAppId?: string
    expectedDeviceKey?: string
  }
): Promise<LicenseVerificationResult> {
  if (!cert || cert.alg !== 'ES256' || !cert.payload || !cert.signature) {
    return { valid: false, reason: '授权证书缺失或格式不正确' }
  }
  if (!publicKeyJwk || publicKeyJwk.kty !== 'EC') {
    return { valid: false, reason: '客户端未配置有效的授权验签公钥' }
  }

  const parsed = parseLicenseCertificatePayload(cert)
  if (!parsed) {
    return { valid: false, reason: '授权证书内容损坏' }
  }

  try {
    const subtle = getSubtleCrypto()
    const publicKey = await subtle.importKey('jwk', publicKeyJwk, ES256_KEY_PARAMS, false, [
      'verify',
    ])
    const sigBytes = base64UrlDecode(cert.signature)
    const ok = await subtle.verify(
      ES256_SIGN_PARAMS,
      publicKey,
      sigBytes,
      utf8ToBytes(cert.payload)
    )
    if (!ok) {
      return { valid: false, reason: '授权证书签名校验未通过' }
    }
  } catch (err) {
    return {
      valid: false,
      reason: err instanceof Error ? err.message : '授权证书验签异常',
    }
  }

  const now = options?.now ?? Date.now()
  if (options?.expectedAppId && parsed.appId !== options.expectedAppId) {
    return { valid: false, reason: '授权证书与当前应用不匹配' }
  }
  if (options?.expectedDeviceKey && parsed.deviceKey !== options.expectedDeviceKey) {
    return { valid: false, reason: '授权证书与当前设备不匹配，请重新登录刷新' }
  }
  if (parsed.offlineValidUntil < now) {
    return { valid: false, reason: '离线授权凭证已超宽限期，请联网自动刷新' }
  }
  const notExpired = parsed.expiresAt === null || parsed.expiresAt > now
  return {
    valid: true,
    payload: parsed,
    isPro: parsed.tier === 'pro' && notExpired,
  }
}
