import {
  base64UrlDecode,
  base64UrlEncode,
  REDEEM_CODE_ALPHABET,
} from '@tavern-chat/core'

function utf8Bytes(text: string): Uint8Array<ArrayBuffer> {
  const encoded = new TextEncoder().encode(text)
  const out = new Uint8Array(new ArrayBuffer(encoded.byteLength))
  out.set(encoded)
  return out
}

function bytesToHex(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i]!.toString(16).padStart(2, '0')
  }
  return out
}

export function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const buf = new Uint8Array(new ArrayBuffer(length))
  globalThis.crypto.getRandomValues(buf)
  return buf
}

export function randomId(prefix: string): string {
  return `${prefix}_${base64UrlEncode(randomBytes(12))}`
}

export function randomToken(prefix: string, bytes = 28): string {
  return `${prefix}_${base64UrlEncode(randomBytes(bytes))}`
}

export function randomNumericCode(digits = 6): string {
  const bytes = randomBytes(digits)
  let out = ''
  for (let i = 0; i < digits; i += 1) {
    out += String(bytes[i]! % 10)
  }
  return out
}

export function generateRedeemCodeString(prefix = 'TC'): string {
  const cleanPrefix = prefix.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4) || 'TC'
  const bytes = randomBytes(12)
  let body = ''
  for (let i = 0; i < 12; i += 1) {
    body += REDEEM_CODE_ALPHABET[bytes[i]! % REDEEM_CODE_ALPHABET.length]!
  }
  return `${cleanPrefix}-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8, 12)}`
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', utf8Bytes(text))
  return bytesToHex(new Uint8Array(digest))
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return diff === 0
}

const DEFAULT_PBKDF2_ITERATIONS = 60_000

async function derivePasswordHash(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  pepper: string,
  iterations: number
): Promise<string> {
  const hmacKey = await importHmacKey(pepper)
  const peppered = await globalThis.crypto.subtle.sign('HMAC', hmacKey, utf8Bytes(password))
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    'raw',
    new Uint8Array(peppered),
    'PBKDF2',
    false,
    ['deriveBits']
  )
  const bits = await globalThis.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  )
  return base64UrlEncode(new Uint8Array(bits))
}

/**
 * 使用 HMAC Pepper + PBKDF2-SHA256(60,000 次迭代 + 16 字节随机盐) 安全哈希密码。
 * 兼容 Node.js 与 Cloudflare Workers Free（严格低于 100,000 迭代上限与 10ms CPU 限制）。
 */
export async function hashPassword(
  password: string,
  pepper: string,
  iterations = DEFAULT_PBKDF2_ITERATIONS
): Promise<string> {
  const salt = randomBytes(16)
  const derived = await derivePasswordHash(password, salt, pepper, iterations)
  return `pbkdf2_v1$${iterations}$${base64UrlEncode(salt)}$${derived}`
}

export async function verifyPassword(
  password: string,
  storedHash: string,
  pepper: string
): Promise<boolean> {
  const parts = storedHash.split('$')
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_v1') return false
  const iterations = Number(parts[1])
  if (!Number.isInteger(iterations) || iterations < 1000 || iterations > 100_000) return false
  const saltPart = parts[2]
  const expectedPart = parts[3]
  if (!saltPart || !expectedPart) return false
  try {
    const rawSalt = base64UrlDecode(saltPart)
    const salt = new Uint8Array(new ArrayBuffer(rawSalt.byteLength))
    salt.set(rawSalt)
    const actual = await derivePasswordHash(password, salt, pepper, iterations)
    return constantTimeEqual(actual, expectedPart)
  } catch {
    return false
  }
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return globalThis.crypto.subtle.importKey(
    'raw',
    utf8Bytes(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  )
}

export async function signHmacToken(
  payload: Record<string, unknown>,
  secret: string
): Promise<string> {
  const headerPart = base64UrlEncode(utf8Bytes(JSON.stringify({ alg: 'HS256', typ: 'JWT' })))
  const payloadPart = base64UrlEncode(utf8Bytes(JSON.stringify(payload)))
  const signingInput = `${headerPart}.${payloadPart}`
  const key = await importHmacKey(secret)
  const sig = await globalThis.crypto.subtle.sign('HMAC', key, utf8Bytes(signingInput))
  return `${signingInput}.${base64UrlEncode(new Uint8Array(sig))}`
}

export async function verifyHmacToken<T extends Record<string, unknown>>(
  token: string,
  secret: string,
  now = Date.now()
): Promise<T | null> {
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const [headerPart, payloadPart, sigPart] = parts
  if (!headerPart || !payloadPart || !sigPart) return null

  try {
    const key = await importHmacKey(secret)
    const sigBytes = base64UrlDecode(sigPart)
    const valid = await globalThis.crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes,
      utf8Bytes(`${headerPart}.${payloadPart}`)
    )
    if (!valid) return null
    const parsed = JSON.parse(new TextDecoder().decode(base64UrlDecode(payloadPart))) as T
    if (typeof parsed.exp === 'number' && parsed.exp < now) {
      return null
    }
    return parsed
  } catch {
    return null
  }
}

/**
 * 纯 TypeScript RFC 1321 MD5（用于爱发电 Open API 签名，兼容 Node.js 与 Cloudflare Workers）
 */
export function md5Hex(input: string): string {
  const bytes = new TextEncoder().encode(input)
  const bitLen = bytes.length * 8
  const paddedLen = (((bytes.length + 8) >> 6) + 1) << 6
  const padded = new Uint8Array(paddedLen)
  padded.set(bytes)
  padded[bytes.length] = 0x80

  const view = new DataView(padded.buffer)
  view.setUint32(paddedLen - 8, bitLen >>> 0, true)
  view.setUint32(paddedLen - 4, Math.floor(bitLen / 0x100000000) >>> 0, true)

  let a0 = 0x67452301
  let b0 = 0xefcdab89
  let c0 = 0x98badcfe
  let d0 = 0x10325476

  const shifts = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ]
  const k = new Uint32Array(64)
  for (let i = 0; i < 64; i += 1) {
    k[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0
  }

  const m = new Uint32Array(16)
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let j = 0; j < 16; j += 1) {
      m[j] = view.getUint32(offset + j * 4, true)
    }

    let a = a0
    let b = b0
    let c = c0
    let d = d0

    for (let i = 0; i < 64; i += 1) {
      let f: number
      let g: number
      if (i < 16) {
        f = (b & c) | (~b & d)
        g = i
      } else if (i < 32) {
        f = (d & b) | (~d & c)
        g = (5 * i + 1) % 16
      } else if (i < 48) {
        f = b ^ c ^ d
        g = (3 * i + 5) % 16
      } else {
        f = c ^ (b | ~d)
        g = (7 * i) % 16
      }
      const temp = d
      d = c
      c = b
      const sum = (a + f + k[i]! + m[g]!) >>> 0
      const s = shifts[i]!
      const rotated = ((sum << s) | (sum >>> (32 - s))) >>> 0
      b = (b + rotated) >>> 0
      a = temp
    }

    a0 = (a0 + a) >>> 0
    b0 = (b0 + b) >>> 0
    c0 = (c0 + c) >>> 0
    d0 = (d0 + d) >>> 0
  }

  const out = new Uint8Array(16)
  const outView = new DataView(out.buffer)
  outView.setUint32(0, a0, true)
  outView.setUint32(4, b0, true)
  outView.setUint32(8, c0, true)
  outView.setUint32(12, d0, true)
  return bytesToHex(out)
}
