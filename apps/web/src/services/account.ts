import { Capacitor, CapacitorHttp } from '@capacitor/core'
import {
  DEFAULT_LICENSE_APP_ID,
  isValidEmailFormat,
  normalizeRedeemCode,
  verifySignedLicenseCertificate,
  type AccountProfile,
  type DeviceRecord,
  type LicenseGrant,
  type SignedLicenseCertificate,
} from '@tavern-chat/core'
import { create } from 'zustand'
import { createTimeoutSignal } from '../utils/compat.ts'
import { useSettings } from './settings.ts'

const ACCOUNT_STORAGE_KEY = 'tavernchat.account.v1'
const DEVICE_KEY_STORAGE_KEY = 'tavernchat.deviceKey.v1'
const DEV_PUBKEY_STORAGE_KEY = 'tavernchat.cloud.devPubKey.v1'
const REQUEST_TIMEOUT_MS = 12_000

export const BUILTIN_CLOUD_API_ORIGIN =
  typeof __DEFAULT_CLOUD_API_ORIGIN__ !== 'undefined' ? __DEFAULT_CLOUD_API_ORIGIN__.trim() : ''

export const BUILTIN_AFDIAN_HOME_URL =
  typeof __AFDIAN_HOME_URL__ !== 'undefined' ? __AFDIAN_HOME_URL__.trim() : ''

export const BUILTIN_PORTAL_HOME_URL =
  typeof __PORTAL_HOME_URL__ !== 'undefined' && __PORTAL_HOME_URL__.trim()
    ? __PORTAL_HOME_URL__.trim()
    : 'https://13022912.xyz'

const PINNED_PUBLIC_KEY_JWK: JsonWebKey | null = (() => {
  try {
    if (typeof __LICENSE_PUBLIC_KEY_JWK__ === 'undefined' || !__LICENSE_PUBLIC_KEY_JWK__.trim()) {
      return null
    }
    const parsed = JSON.parse(__LICENSE_PUBLIC_KEY_JWK__) as JsonWebKey
    return parsed && parsed.kty === 'EC' ? parsed : null
  } catch {
    return null
  }
})()

type PersistedAccountData = {
  user: AccountProfile | null
  accessToken: string
  refreshToken: string
  license: LicenseGrant | null
  certificate: SignedLicenseCertificate | null
  devices: DeviceRecord[]
  maxDevices: number
  lastSyncedAt: number | null
}

export type PendingDeviceReplace = {
  replaceToken: string
  devices: DeviceRecord[]
  maxDevices: number
}

function getOrCreateDeviceKey(): string {
  try {
    const existing = localStorage.getItem(DEVICE_KEY_STORAGE_KEY)
    if (existing && existing.length >= 12) return existing
  } catch {
    // 忽略存储限制
  }
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  const created = `dk_${hex}`
  try {
    localStorage.setItem(DEVICE_KEY_STORAGE_KEY, created)
  } catch {
    // ignore
  }
  return created
}

export function detectDeviceMetadata(): {
  deviceKey: string
  deviceName: string
  platform: string
} {
  const deviceKey = getOrCreateDeviceKey()
  if (typeof window !== 'undefined' && window.tavernDesktop?.isDesktop) {
    return { deviceKey, deviceName: 'Windows 桌面端', platform: 'windows' }
  }
  if (Capacitor.isNativePlatform()) {
    const p = Capacitor.getPlatform()
    return {
      deviceKey,
      deviceName: p === 'android' ? 'Android 手机客户端' : `${p} 客户端`,
      platform: p,
    }
  }
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''
  if (/iPhone/i.test(ua)) return { deviceKey, deviceName: 'iPhone Safari', platform: 'ios-web' }
  if (/iPad/i.test(ua)) return { deviceKey, deviceName: 'iPad Safari', platform: 'ios-web' }
  if (/Android/i.test(ua)) return { deviceKey, deviceName: 'Android 浏览器', platform: 'android-web' }
  if (/Windows/i.test(ua)) return { deviceKey, deviceName: 'Windows 浏览器', platform: 'windows-web' }
  if (/Macintosh|Mac OS/i.test(ua)) return { deviceKey, deviceName: 'Mac 浏览器', platform: 'mac-web' }
  return { deviceKey, deviceName: 'Web 浏览器', platform: 'web' }
}

export function resolveCloudApiOrigin(): string {
  const custom = useSettings.getState().cloudApiOrigin.trim().replace(/\/+$/, '')
  if (custom) return custom
  if (BUILTIN_CLOUD_API_ORIGIN) return BUILTIN_CLOUD_API_ORIGIN.replace(/\/+$/, '')
  if (
    typeof window !== 'undefined' &&
    !Capacitor.isNativePlatform() &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
    window.location.port === '8091'
  ) {
    return '/cloud-api'
  }
  return ''
}

function loadDevPublicKey(): JsonWebKey | null {
  try {
    const raw = localStorage.getItem(DEV_PUBKEY_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as JsonWebKey
    return parsed?.kty === 'EC' ? parsed : null
  } catch {
    return null
  }
}

function saveDevPublicKey(jwk: JsonWebKey): void {
  try {
    localStorage.setItem(DEV_PUBKEY_STORAGE_KEY, JSON.stringify(jwk))
  } catch {
    // ignore
  }
}

function loadPersistedAccount(): PersistedAccountData {
  const empty: PersistedAccountData = {
    user: null,
    accessToken: '',
    refreshToken: '',
    license: null,
    certificate: null,
    devices: [],
    maxDevices: 5,
    lastSyncedAt: null,
  }
  try {
    const raw = localStorage.getItem(ACCOUNT_STORAGE_KEY)
    if (!raw) return empty
    const parsed = JSON.parse(raw) as Partial<PersistedAccountData>
    return {
      user: parsed.user ?? null,
      accessToken: typeof parsed.accessToken === 'string' ? parsed.accessToken : '',
      refreshToken: typeof parsed.refreshToken === 'string' ? parsed.refreshToken : '',
      license: parsed.license ?? null,
      certificate: parsed.certificate ?? null,
      devices: Array.isArray(parsed.devices) ? parsed.devices : [],
      maxDevices: typeof parsed.maxDevices === 'number' ? parsed.maxDevices : 5,
      lastSyncedAt: typeof parsed.lastSyncedAt === 'number' ? parsed.lastSyncedAt : null,
    }
  } catch {
    return empty
  }
}

function savePersistedAccount(data: PersistedAccountData): void {
  try {
    localStorage.setItem(ACCOUNT_STORAGE_KEY, JSON.stringify(data))
  } catch {
    // ignore
  }
}

type CloudHttpResult = {
  status: number
  data: Record<string, unknown>
}

async function cloudRequest(
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  options?: { body?: unknown; accessToken?: string }
): Promise<CloudHttpResult> {
  const origin = resolveCloudApiOrigin()
  if (!origin) {
    throw new Error('尚未配置云端账号授权服务地址（可在「设置 → 通用偏好」中填写或构建时注入）')
  }
  const url = `${origin}${path}`
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(options?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(options?.accessToken ? { Authorization: `Bearer ${options.accessToken}` } : {}),
  }

  if (Capacitor.isNativePlatform() && /^https?:\/\//i.test(url)) {
    const res = await CapacitorHttp.request({
      method,
      url,
      headers,
      data: options?.body,
      connectTimeout: REQUEST_TIMEOUT_MS,
      readTimeout: REQUEST_TIMEOUT_MS,
    })
    const data =
      typeof res.data === 'string'
        ? ((JSON.parse(res.data || '{}') as Record<string, unknown>) ?? {})
        : ((res.data as Record<string, unknown>) ?? {})
    return { status: res.status, data }
  }

  const timeout = createTimeoutSignal(REQUEST_TIMEOUT_MS)
  try {
    const res = await fetch(url, {
      method,
      headers,
      cache: 'no-store',
      signal: timeout.signal,
      ...(options?.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    })
    const text = await res.text()
    let data: Record<string, unknown> = {}
    if (text.trim()) {
      try {
        data = JSON.parse(text) as Record<string, unknown>
      } catch {
        data = { error: text.slice(0, 160) }
      }
    }
    return { status: res.status, data }
  } finally {
    timeout.cancel()
  }
}

async function resolveVerifyPublicKey(): Promise<JsonWebKey | null> {
  if (PINNED_PUBLIC_KEY_JWK) return PINNED_PUBLIC_KEY_JWK
  const cached = loadDevPublicKey()
  if (cached) return cached

  const origin = resolveCloudApiOrigin()
  if (!origin) return null
  try {
    const res = await cloudRequest('GET', '/api/v1/health')
    const jwk = res.data.publicKeyJwk as JsonWebKey | undefined
    if (res.status === 200 && jwk?.kty === 'EC') {
      saveDevPublicKey(jwk)
      return jwk
    }
  } catch {
    // 离线无法拉取开发公钥时返回 null
  }
  return null
}

type AccountState = PersistedAccountData & {
  initialized: boolean
  busy: boolean
  isPro: boolean
  offlineVerified: boolean
  offlineValidUntil: number | null
  verifyMessage: string
  error: string
  notice: string
  devCodeHint: string
  pendingDeviceReplace: PendingDeviceReplace | null
  modalOpen: boolean
  modalPromptReason: string

  initAccount: () => Promise<void>
  openAccountModal: (reason?: string) => void
  closeAccountModal: () => void
  clearMessages: () => void
  cancelDeviceReplace: () => void

  sendLoginCode: (email: string) => Promise<{ ok: boolean; cooldownSec?: number; devCode?: string }>
  verifyLoginCode: (email: string, code: string, password?: string) => Promise<boolean>
  loginWithPassword: (email: string, password: string) => Promise<{ ok: boolean; code?: string }>
  replaceDeviceAndLogin: (revokeDeviceId: string) => Promise<boolean>
  refreshSession: (silent?: boolean) => Promise<boolean>
  updateProfile: (patch: { nickname?: string; avatar?: string }) => Promise<boolean>
  setAccountPassword: (password: string, currentPassword?: string) => Promise<boolean>
  redeemCode: (code: string) => Promise<boolean>
  claimAfdianOrder: (outTradeNo: string) => Promise<boolean>
  revokeDevice: (deviceId: string) => Promise<boolean>
  logout: () => Promise<void>
}

const initialPersisted = loadPersistedAccount()

export const useAccountStore = create<AccountState>((set, get) => {
  const persistCurrent = () => {
    const s = get()
    savePersistedAccount({
      user: s.user,
      accessToken: s.accessToken,
      refreshToken: s.refreshToken,
      license: s.license,
      certificate: s.certificate,
      devices: s.devices,
      maxDevices: s.maxDevices,
      lastSyncedAt: s.lastSyncedAt,
    })
  }

  const verifyAndApplyCertificate = async (cert: SignedLicenseCertificate | null) => {
    if (!cert) {
      set({
        isPro: false,
        offlineVerified: false,
        offlineValidUntil: null,
        verifyMessage: '',
      })
      return
    }
    const pubKey = await resolveVerifyPublicKey()
    if (!pubKey) {
      set({
        isPro: false,
        offlineVerified: false,
        offlineValidUntil: null,
        verifyMessage: '客户端未配置授权验签公钥',
      })
      return
    }
    const { deviceKey } = detectDeviceMetadata()
    const result = await verifySignedLicenseCertificate(cert, pubKey, {
      expectedAppId: DEFAULT_LICENSE_APP_ID,
      expectedDeviceKey: deviceKey,
    })
    if (!result.valid) {
      set({
        isPro: false,
        offlineVerified: false,
        offlineValidUntil: null,
        verifyMessage: result.reason,
      })
      return
    }
    set({
      isPro: result.isPro,
      offlineVerified: true,
      offlineValidUntil: result.payload.offlineValidUntil,
      verifyMessage: result.isPro ? '离线签名凭证校验通过' : '',
    })
  }

  const clearLocalSession = (notice = '') => {
    set({
      user: null,
      accessToken: '',
      refreshToken: '',
      license: null,
      certificate: null,
      devices: [],
      isPro: false,
      offlineVerified: false,
      offlineValidUntil: null,
      verifyMessage: '',
      pendingDeviceReplace: null,
      devCodeHint: '',
      lastSyncedAt: null,
      ...(notice ? { notice } : {}),
    })
    persistCurrent()
  }

  const applyServerSession = async (data: Record<string, unknown>, customNotice?: string) => {
    const user = (data.user as AccountProfile | undefined) ?? get().user
    const accessToken =
      typeof data.accessToken === 'string' && data.accessToken ? data.accessToken : get().accessToken
    const refreshToken =
      typeof data.refreshToken === 'string' && data.refreshToken
        ? data.refreshToken
        : get().refreshToken
    const license = (data.license as LicenseGrant | null | undefined) ?? null
    const certificate = (data.certificate as SignedLicenseCertificate | null | undefined) ?? null
    const devices = Array.isArray(data.devices) ? (data.devices as DeviceRecord[]) : get().devices
    const maxDevices =
      typeof data.maxDevices === 'number' ? data.maxDevices : get().maxDevices || 5

    set({
      user,
      accessToken,
      refreshToken,
      license,
      certificate,
      devices,
      maxDevices,
      lastSyncedAt: Date.now(),
      pendingDeviceReplace: null,
      devCodeHint: '',
      error: '',
      ...(customNotice ? { notice: customNotice } : {}),
    })
    persistCurrent()
    await verifyAndApplyCertificate(certificate)
  }

  const authenticatedRequest = async (
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    body?: unknown
  ): Promise<CloudHttpResult> => {
    const token = get().accessToken
    let res = await cloudRequest(method, path, { body, accessToken: token })
    if (res.status === 401 && res.data.code === 'TOKEN_EXPIRED' && get().refreshToken) {
      const refreshed = await get().refreshSession(true)
      if (refreshed) {
        res = await cloudRequest(method, path, { body, accessToken: get().accessToken })
      }
    }
    if (res.status === 401 && res.data.code === 'DEVICE_REVOKED') {
      clearLocalSession()
      set({ error: '当前设备已被解绑，请重新登录账号' })
    }
    return res
  }

  return {
    ...initialPersisted,
    initialized: false,
    busy: false,
    isPro: false,
    offlineVerified: false,
    offlineValidUntil: null,
    verifyMessage: '',
    error: '',
    notice: '',
    devCodeHint: '',
    pendingDeviceReplace: null,
    modalOpen: false,
    modalPromptReason: '',

    openAccountModal: (reason = '') =>
      set({ modalOpen: true, modalPromptReason: reason, error: '', notice: '' }),

    closeAccountModal: () => set({ modalOpen: false, modalPromptReason: '', error: '' }),

    clearMessages: () => set({ error: '', notice: '' }),

    cancelDeviceReplace: () => set({ pendingDeviceReplace: null, error: '' }),

    initAccount: async () => {
      // 1. 先立即用本地 ES256 离线证书恢复授权状态（断网秒开）
      await verifyAndApplyCertificate(get().certificate)
      set({ initialized: true })

      // 2. 若本地有 Refresh Token 且配置了云端服务，则后台静默同步最新授权与设备状态
      if (get().refreshToken && resolveCloudApiOrigin()) {
        void get().refreshSession(true)
      }
    },

    sendLoginCode: async (rawEmail) => {
      const email = rawEmail.trim().toLowerCase()
      if (!isValidEmailFormat(email)) {
        set({ error: '请输入有效的电子邮箱地址', notice: '' })
        return { ok: false }
      }
      set({ busy: true, error: '', notice: '', devCodeHint: '' })
      try {
        const res = await cloudRequest('POST', '/api/v1/auth/send-code', { body: { email } })
        if (res.status >= 200 && res.status < 300 && res.data.ok) {
          const devCode = typeof res.data.devCode === 'string' ? res.data.devCode : ''
          set({
            devCodeHint: devCode,
            notice: devCode ? `测试验证码：${devCode}` : '验证码已发送，请查收邮箱',
          })
          return {
            ok: true,
            cooldownSec: typeof res.data.cooldownSec === 'number' ? res.data.cooldownSec : 45,
            devCode: devCode || undefined,
          }
        }
        set({ error: String(res.data.error || `发送失败（HTTP ${res.status}）`) })
        return { ok: false }
      } catch (err) {
        set({ error: err instanceof Error ? err.message : '无法连接账号服务' })
        return { ok: false }
      } finally {
        set({ busy: false })
      }
    },

    verifyLoginCode: async (rawEmail, rawCode, rawPassword = '') => {
      const email = rawEmail.trim().toLowerCase()
      const code = rawCode.trim()
      if (!isValidEmailFormat(email)) {
        set({ error: '请输入有效的电子邮箱地址' })
        return false
      }
      if (!/^\d{6}$/.test(code)) {
        set({ error: '请输入 6 位数字验证码' })
        return false
      }
      if (rawPassword && (rawPassword.length < 6 || rawPassword.length > 64)) {
        set({ error: '密码长度需在 6 到 64 位之间' })
        return false
      }
      set({ busy: true, error: '', notice: '' })
      try {
        const meta = detectDeviceMetadata()
        const res = await cloudRequest('POST', '/api/v1/auth/verify-code', {
          body: {
            email,
            code,
            ...(rawPassword ? { password: rawPassword } : {}),
            ...meta,
          },
        })
        if (res.status === 409 && res.data.code === 'DEVICE_LIMIT_REACHED') {
          set({
            pendingDeviceReplace: {
              replaceToken: String(res.data.replaceToken || ''),
              devices: Array.isArray(res.data.devices) ? (res.data.devices as DeviceRecord[]) : [],
              maxDevices: typeof res.data.maxDevices === 'number' ? res.data.maxDevices : 5,
            },
            error: String(res.data.error || '绑定设备数已达上限，请选择移除一台旧设备'),
          })
          return false
        }
        if (res.status >= 200 && res.status < 300 && res.data.ok) {
          const autoGranted = Number(res.data.autoGrantedCount ?? 0)
          const msg = rawPassword
            ? '已登录并保存登录密码'
            : autoGranted > 0 || res.data.isPro
              ? '已登录 · Pro 买断版'
              : '已登录'
          await applyServerSession(res.data, msg)
          return true
        }
        set({ error: String(res.data.error || `验证失败（HTTP ${res.status}）`) })
        return false
      } catch (err) {
        set({ error: err instanceof Error ? err.message : '无法连接账号服务' })
        return false
      } finally {
        set({ busy: false })
      }
    },

    loginWithPassword: async (rawEmail, password) => {
      const email = rawEmail.trim().toLowerCase()
      if (!isValidEmailFormat(email)) {
        set({ error: '请输入有效的电子邮箱地址' })
        return { ok: false }
      }
      if (!password) {
        set({ error: '请输入登录密码' })
        return { ok: false }
      }
      set({ busy: true, error: '', notice: '' })
      try {
        const meta = detectDeviceMetadata()
        const res = await cloudRequest('POST', '/api/v1/auth/login-password', {
          body: {
            email,
            password,
            ...meta,
          },
        })
        if (res.status === 409 && res.data.code === 'DEVICE_LIMIT_REACHED') {
          set({
            pendingDeviceReplace: {
              replaceToken: String(res.data.replaceToken || ''),
              devices: Array.isArray(res.data.devices) ? (res.data.devices as DeviceRecord[]) : [],
              maxDevices: typeof res.data.maxDevices === 'number' ? res.data.maxDevices : 5,
            },
            error: String(res.data.error || '绑定设备数已达上限，请选择移除一台旧设备'),
          })
          return { ok: false, code: 'DEVICE_LIMIT_REACHED' }
        }
        if (res.status >= 200 && res.status < 300 && res.data.ok) {
          const autoGranted = Number(res.data.autoGrantedCount ?? 0)
          const msg = autoGranted > 0 || res.data.isPro ? '已登录 · Pro 买断版' : '已登录'
          await applyServerSession(res.data, msg)
          return { ok: true }
        }
        const code = typeof res.data.code === 'string' ? res.data.code : undefined
        set({ error: String(res.data.error || `登录失败（HTTP ${res.status}）`) })
        return { ok: false, code }
      } catch (err) {
        set({ error: err instanceof Error ? err.message : '无法连接账号服务' })
        return { ok: false }
      } finally {
        set({ busy: false })
      }
    },

    replaceDeviceAndLogin: async (revokeDeviceId) => {
      const pending = get().pendingDeviceReplace
      if (!pending?.replaceToken) return false
      set({ busy: true, error: '', notice: '' })
      try {
        const res = await cloudRequest('POST', '/api/v1/auth/replace-device', {
          body: {
            replaceToken: pending.replaceToken,
            revokeDeviceId,
          },
        })
        if (res.status >= 200 && res.status < 300 && res.data.ok) {
          await applyServerSession(res.data, '已解绑旧设备并完成当前设备登录')
          return true
        }
        set({ error: String(res.data.error || `替换设备失败（HTTP ${res.status}）`) })
        return false
      } catch (err) {
        set({ error: err instanceof Error ? err.message : '无法连接账号服务' })
        return false
      } finally {
        set({ busy: false })
      }
    },

    refreshSession: async (silent = false) => {
      const { refreshToken } = get()
      if (!refreshToken) return false
      if (!silent) set({ busy: true, error: '', notice: '' })
      try {
        const meta = detectDeviceMetadata()
        const res = await cloudRequest('POST', '/api/v1/auth/refresh', {
          body: {
            refreshToken,
            ...meta,
          },
        })
        if (res.status >= 200 && res.status < 300 && res.data.ok) {
          await applyServerSession(res.data, silent ? undefined : '状态已同步')
          return true
        }
        if (res.status === 401) {
          clearLocalSession()
          if (!silent) {
            set({ error: String(res.data.error || '登录状态已失效，请重新登录') })
          }
          return false
        }
        if (!silent) {
          set({ error: String(res.data.error || `同步失败（HTTP ${res.status}）`) })
        }
        return false
      } catch (err) {
        // 断网时保留本地合法离线证书，不打扰用户
        if (!silent) {
          set({ error: err instanceof Error ? err.message : '当前离线，已继续使用本地离线凭证' })
        }
        return false
      } finally {
        if (!silent) set({ busy: false })
      }
    },

    updateProfile: async (patch) => {
      set({ busy: true, error: '', notice: '' })
      try {
        const res = await authenticatedRequest('POST', '/api/v1/account/profile', patch)
        if (res.status >= 200 && res.status < 300 && res.data.ok && res.data.user) {
          set({
            user: res.data.user as AccountProfile,
            notice: '资料已更新',
          })
          persistCurrent()
          return true
        }
        set({ error: String(res.data.error || `保存失败（HTTP ${res.status}）`) })
        return false
      } catch (err) {
        set({ error: err instanceof Error ? err.message : '无法连接账号服务' })
        return false
      } finally {
        set({ busy: false })
      }
    },

    setAccountPassword: async (password, currentPassword) => {
      if (password.length < 6 || password.length > 64) {
        set({ error: '密码长度需在 6 到 64 位之间' })
        return false
      }
      set({ busy: true, error: '', notice: '' })
      try {
        const res = await authenticatedRequest('POST', '/api/v1/account/password', {
          password,
          ...(currentPassword !== undefined ? { currentPassword } : {}),
        })
        if (res.status >= 200 && res.status < 300 && res.data.ok && res.data.user) {
          set({
            user: res.data.user as AccountProfile,
            notice: '登录密码已保存',
          })
          persistCurrent()
          return true
        }
        set({ error: String(res.data.error || `保存失败（HTTP ${res.status}）`) })
        return false
      } catch (err) {
        set({ error: err instanceof Error ? err.message : '无法连接账号服务' })
        return false
      } finally {
        set({ busy: false })
      }
    },

    redeemCode: async (rawCode) => {
      const code = normalizeRedeemCode(rawCode)
      if (!code) {
        set({ error: '请输入激活码（例如 TC-XXXX-XXXX-XXXX）', notice: '' })
        return false
      }
      set({ busy: true, error: '', notice: '' })
      try {
        const res = await authenticatedRequest('POST', '/api/v1/licenses/redeem', { code })
        if (res.status >= 200 && res.status < 300 && res.data.ok) {
          await applyServerSession(
            res.data,
            String(res.data.message || '激活成功！已解锁 TavernChat Pro 永久买断版')
          )
          return true
        }
        set({ error: String(res.data.error || `激活失败（HTTP ${res.status}）`) })
        return false
      } catch (err) {
        set({ error: err instanceof Error ? err.message : '无法连接账号服务' })
        return false
      } finally {
        set({ busy: false })
      }
    },

    claimAfdianOrder: async (rawOrderNo) => {
      const outTradeNo = rawOrderNo.trim()
      if (!outTradeNo) {
        set({ error: '请粘贴你的爱发电订单号', notice: '' })
        return false
      }
      set({ busy: true, error: '', notice: '' })
      try {
        const res = await authenticatedRequest('POST', '/api/v1/licenses/claim-afdian', {
          outTradeNo,
        })
        if (res.status >= 200 && res.status < 300 && res.data.ok) {
          await applyServerSession(
            res.data,
            String(res.data.message || '爱发电订单验证通过！已解锁永久买断版')
          )
          return true
        }
        set({ error: String(res.data.error || `订单认领失败（HTTP ${res.status}）`) })
        return false
      } catch (err) {
        set({ error: err instanceof Error ? err.message : '无法连接账号服务' })
        return false
      } finally {
        set({ busy: false })
      }
    },

    revokeDevice: async (deviceId) => {
      set({ busy: true, error: '', notice: '' })
      try {
        const res = await authenticatedRequest(
          'DELETE',
          `/api/v1/account/devices/${encodeURIComponent(deviceId)}`
        )
        if (res.status >= 200 && res.status < 300 && res.data.ok) {
          if (res.data.revokedSelf) {
            clearLocalSession('已解绑当前设备并退出登录')
            return true
          }
          set({
            devices: Array.isArray(res.data.devices) ? (res.data.devices as DeviceRecord[]) : [],
            notice: '已解绑所选设备，释放 1 个设备名额',
          })
          persistCurrent()
          return true
        }
        set({ error: String(res.data.error || `解绑失败（HTTP ${res.status}）`) })
        return false
      } catch (err) {
        set({ error: err instanceof Error ? err.message : '无法连接账号服务' })
        return false
      } finally {
        set({ busy: false })
      }
    },

    logout: async () => {
      set({ busy: true, error: '', notice: '' })
      try {
        if (get().accessToken && resolveCloudApiOrigin()) {
          await cloudRequest('POST', '/api/v1/auth/logout', {
            accessToken: get().accessToken,
          }).catch(() => undefined)
        }
      } finally {
        clearLocalSession('已安全退出登录并释放当前设备名额')
        set({ busy: false })
      }
    },
  }
})
