import {
  DEFAULT_LICENSE_APP_ID,
  isValidEmailFormat,
  normalizeRedeemCode,
  verifySignedLicenseCertificate,
  type AccountProfile,
  type DeviceRecord,
  type LicenseGrant,
  type LicenseJwk,
  type SignedLicenseCertificate,
} from '@tavern-chat/core'
import { create } from 'zustand'

const STORAGE_KEY = 'lennox.portal.auth.v1'
const DEVICE_KEY_STORAGE = 'lennox.portal.deviceKey.v1'

export const CLOUD_API_ORIGIN = (
  typeof __PORTAL_CLOUD_API_ORIGIN__ !== 'undefined'
    ? __PORTAL_CLOUD_API_ORIGIN__
    : 'https://auth.13022912.xyz'
).replace(/\/+$/, '')

const PUBLIC_KEY_JWK: LicenseJwk | null = (() => {
  try {
    if (typeof __PORTAL_LICENSE_PUBLIC_KEY_JWK__ === 'undefined') return null
    const parsed = JSON.parse(__PORTAL_LICENSE_PUBLIC_KEY_JWK__) as LicenseJwk
    return parsed?.kty === 'EC' ? parsed : null
  } catch {
    return null
  }
})()

type Persisted = {
  user: AccountProfile | null
  accessToken: string
  refreshToken: string
  license: LicenseGrant | null
  certificate: SignedLicenseCertificate | null
  devices: DeviceRecord[]
  maxDevices: number
}

export type PendingReplace = {
  replaceToken: string
  devices: DeviceRecord[]
  maxDevices: number
}

function getOrCreateDeviceKey(): string {
  try {
    const saved = localStorage.getItem(DEVICE_KEY_STORAGE)
    if (saved && saved.length >= 12) return saved
  } catch {
    // ignore
  }
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  const key = `pk_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`
  try {
    localStorage.setItem(DEVICE_KEY_STORAGE, key)
  } catch {
    // ignore
  }
  return key
}

function detectDeviceMeta() {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''
  const deviceKey = getOrCreateDeviceKey()
  if (/iPhone|iPad/i.test(ua)) return { deviceKey, deviceName: 'iOS Safari', platform: 'ios-web' }
  if (/Android/i.test(ua)) return { deviceKey, deviceName: 'Android 浏览器', platform: 'android-web' }
  if (/Macintosh|Mac OS/i.test(ua)) return { deviceKey, deviceName: 'Mac 浏览器', platform: 'mac-web' }
  if (/Windows/i.test(ua)) return { deviceKey, deviceName: 'Windows 浏览器', platform: 'windows-web' }
  return { deviceKey, deviceName: 'Web 浏览器', platform: 'web' }
}

function loadPersisted(): Persisted {
  const empty: Persisted = {
    user: null,
    accessToken: '',
    refreshToken: '',
    license: null,
    certificate: null,
    devices: [],
    maxDevices: 5,
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return empty
    const parsed = JSON.parse(raw) as Partial<Persisted>
    return {
      user: parsed.user ?? null,
      accessToken: typeof parsed.accessToken === 'string' ? parsed.accessToken : '',
      refreshToken: typeof parsed.refreshToken === 'string' ? parsed.refreshToken : '',
      license: parsed.license ?? null,
      certificate: parsed.certificate ?? null,
      devices: Array.isArray(parsed.devices) ? parsed.devices : [],
      maxDevices: typeof parsed.maxDevices === 'number' ? parsed.maxDevices : 5,
    }
  } catch {
    return empty
  }
}

function savePersisted(data: Persisted): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
  } catch {
    // ignore
  }
}

async function apiRequest(
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  path: string,
  options?: { body?: unknown; accessToken?: string }
): Promise<{ status: number; data: Record<string, unknown> }> {
  const res = await fetch(`${CLOUD_API_ORIGIN}${path}`, {
    method,
    cache: 'no-store',
    headers: {
      Accept: 'application/json',
      ...(options?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(options?.accessToken ? { Authorization: `Bearer ${options.accessToken}` } : {}),
    },
    ...(options?.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  })
  const text = await res.text()
  let data: Record<string, unknown> = {}
  if (text.trim()) {
    try {
      data = JSON.parse(text) as Record<string, unknown>
    } catch {
      data = { error: text.slice(0, 140) }
    }
  }
  return { status: res.status, data }
}

type PortalAuthState = Persisted & {
  apiOnline: boolean | null
  busy: boolean
  isPro: boolean
  offlineValidUntil: number | null
  error: string
  notice: string
  pendingReplace: PendingReplace | null
  modalOpen: boolean

  init: () => Promise<void>
  openModal: () => void
  closeModal: () => void
  clearMessages: () => void
  cancelReplace: () => void
  sendCode: (email: string) => Promise<{ ok: boolean; cooldownSec?: number }>
  verifyCode: (email: string, code: string, password?: string) => Promise<boolean>
  loginWithPassword: (email: string, password: string) => Promise<{ ok: boolean; code?: string }>
  replaceDevice: (revokeDeviceId: string) => Promise<boolean>
  refresh: (silent?: boolean) => Promise<boolean>
  updateProfile: (patch: { nickname?: string; avatar?: string }) => Promise<boolean>
  setPassword: (password: string, currentPassword?: string) => Promise<boolean>
  redeemCode: (code: string) => Promise<boolean>
  revokeDevice: (deviceId: string) => Promise<boolean>
  logout: () => Promise<void>
}

export const usePortalAuth = create<PortalAuthState>((set, get) => {
  const persist = () => {
    const s = get()
    savePersisted({
      user: s.user,
      accessToken: s.accessToken,
      refreshToken: s.refreshToken,
      license: s.license,
      certificate: s.certificate,
      devices: s.devices,
      maxDevices: s.maxDevices,
    })
  }

  const verifyCert = async (cert: SignedLicenseCertificate | null) => {
    if (!cert || !PUBLIC_KEY_JWK) {
      set({ isPro: false, offlineValidUntil: null })
      return
    }
    const { deviceKey } = detectDeviceMeta()
    const res = await verifySignedLicenseCertificate(cert, PUBLIC_KEY_JWK, {
      expectedAppId: DEFAULT_LICENSE_APP_ID,
      expectedDeviceKey: deviceKey,
    })
    if (!res.valid) {
      set({ isPro: false, offlineValidUntil: null })
      return
    }
    set({ isPro: res.isPro, offlineValidUntil: res.payload.offlineValidUntil })
  }

  const clearLocal = (notice = '') => {
    set({
      user: null,
      accessToken: '',
      refreshToken: '',
      license: null,
      certificate: null,
      devices: [],
      isPro: false,
      offlineValidUntil: null,
      pendingReplace: null,
      ...(notice ? { notice } : {}),
    })
    persist()
  }

  const applySession = async (data: Record<string, unknown>, notice?: string) => {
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
    const maxDevices = typeof data.maxDevices === 'number' ? data.maxDevices : get().maxDevices || 5

    set({
      user,
      accessToken,
      refreshToken,
      license,
      certificate,
      devices,
      maxDevices,
      pendingReplace: null,
      error: '',
      ...(notice ? { notice } : {}),
    })
    persist()
    await verifyCert(certificate)
  }

  const authRequest = async (
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    path: string,
    body?: unknown
  ) => {
    let res = await apiRequest(method, path, { body, accessToken: get().accessToken })
    if (res.status === 401 && res.data.code === 'TOKEN_EXPIRED' && get().refreshToken) {
      if (await get().refresh(true)) {
        res = await apiRequest(method, path, { body, accessToken: get().accessToken })
      }
    }
    if (res.status === 401 && res.data.code === 'DEVICE_REVOKED') {
      clearLocal()
      set({ error: '当前设备已解绑，请重新登录' })
    }
    return res
  }

  return {
    ...loadPersisted(),
    apiOnline: null,
    busy: false,
    isPro: false,
    offlineValidUntil: null,
    error: '',
    notice: '',
    pendingReplace: null,
    modalOpen: false,

    openModal: () => set({ modalOpen: true, error: '', notice: '' }),
    closeModal: () => set({ modalOpen: false, error: '' }),
    clearMessages: () => set({ error: '', notice: '' }),
    cancelReplace: () => set({ pendingReplace: null, error: '' }),

    init: async () => {
      await verifyCert(get().certificate)
      void apiRequest('GET', '/api/v1/health')
        .then((r) => set({ apiOnline: r.status === 200 && Boolean(r.data.ok) }))
        .catch(() => set({ apiOnline: false }))
      if (get().refreshToken) {
        void get().refresh(true)
      }
    },

    sendCode: async (rawEmail) => {
      const email = rawEmail.trim().toLowerCase()
      if (!isValidEmailFormat(email)) {
        set({ error: '请输入有效的电子邮箱', notice: '' })
        return { ok: false }
      }
      set({ busy: true, error: '', notice: '' })
      try {
        const res = await apiRequest('POST', '/api/v1/auth/send-code', { body: { email } })
        if (res.status >= 200 && res.status < 300 && res.data.ok) {
          set({ notice: '验证码已发送至邮箱，10 分钟内有效' })
          return {
            ok: true,
            cooldownSec: typeof res.data.cooldownSec === 'number' ? res.data.cooldownSec : 45,
          }
        }
        set({ error: String(res.data.error || `发送失败（${res.status}）`) })
        return { ok: false }
      } catch {
        set({ error: '网络异常，请稍后重试' })
        return { ok: false }
      } finally {
        set({ busy: false })
      }
    },

    verifyCode: async (rawEmail, rawCode, rawPassword = '') => {
      const email = rawEmail.trim().toLowerCase()
      const code = rawCode.trim()
      if (!isValidEmailFormat(email) || !/^\d{6}$/.test(code)) {
        set({ error: '请输入邮箱和 6 位数字验证码' })
        return false
      }
      if (rawPassword && (rawPassword.length < 6 || rawPassword.length > 64)) {
        set({ error: '密码长度需在 6 到 64 位之间' })
        return false
      }
      set({ busy: true, error: '', notice: '' })
      try {
        const res = await apiRequest('POST', '/api/v1/auth/verify-code', {
          body: {
            email,
            code,
            ...(rawPassword ? { password: rawPassword } : {}),
            ...detectDeviceMeta(),
          },
        })
        if (res.status === 409 && res.data.code === 'DEVICE_LIMIT_REACHED') {
          set({
            pendingReplace: {
              replaceToken: String(res.data.replaceToken || ''),
              devices: Array.isArray(res.data.devices) ? (res.data.devices as DeviceRecord[]) : [],
              maxDevices: typeof res.data.maxDevices === 'number' ? res.data.maxDevices : 5,
            },
            error: String(res.data.error || '绑定设备已达上限，请替换一台旧设备'),
          })
          return false
        }
        if (res.status >= 200 && res.status < 300 && res.data.ok) {
          await applySession(
            res.data,
            rawPassword
              ? '登录成功并已保存密码'
              : res.data.isPro
                ? '登录成功，已同步 Pro 授权'
                : '登录成功'
          )
          return true
        }
        set({ error: String(res.data.error || `登录失败（${res.status}）`) })
        return false
      } catch {
        set({ error: '网络异常，请稍后重试' })
        return false
      } finally {
        set({ busy: false })
      }
    },

    loginWithPassword: async (rawEmail, password) => {
      const email = rawEmail.trim().toLowerCase()
      if (!isValidEmailFormat(email)) {
        set({ error: '请输入有效的电子邮箱' })
        return { ok: false }
      }
      if (!password) {
        set({ error: '请输入登录密码' })
        return { ok: false }
      }
      set({ busy: true, error: '', notice: '' })
      try {
        const res = await apiRequest('POST', '/api/v1/auth/login-password', {
          body: { email, password, ...detectDeviceMeta() },
        })
        if (res.status === 409 && res.data.code === 'DEVICE_LIMIT_REACHED') {
          set({
            pendingReplace: {
              replaceToken: String(res.data.replaceToken || ''),
              devices: Array.isArray(res.data.devices) ? (res.data.devices as DeviceRecord[]) : [],
              maxDevices: typeof res.data.maxDevices === 'number' ? res.data.maxDevices : 5,
            },
            error: String(res.data.error || '绑定设备已达上限，请替换一台旧设备'),
          })
          return { ok: false, code: 'DEVICE_LIMIT_REACHED' }
        }
        if (res.status >= 200 && res.status < 300 && res.data.ok) {
          await applySession(res.data, res.data.isPro ? '登录成功，已同步 Pro 授权' : '登录成功')
          return { ok: true }
        }
        const code = typeof res.data.code === 'string' ? res.data.code : undefined
        set({ error: String(res.data.error || `登录失败（${res.status}）`) })
        return { ok: false, code }
      } catch {
        set({ error: '网络异常，请稍后重试' })
        return { ok: false }
      } finally {
        set({ busy: false })
      }
    },

    replaceDevice: async (revokeDeviceId) => {
      const pending = get().pendingReplace
      if (!pending?.replaceToken) return false
      set({ busy: true, error: '', notice: '' })
      try {
        const res = await apiRequest('POST', '/api/v1/auth/replace-device', {
          body: { replaceToken: pending.replaceToken, revokeDeviceId },
        })
        if (res.status >= 200 && res.status < 300 && res.data.ok) {
          await applySession(res.data, '已替换旧设备并登录')
          return true
        }
        set({ error: String(res.data.error || `替换失败（${res.status}）`) })
        return false
      } catch {
        set({ error: '网络异常，请稍后重试' })
        return false
      } finally {
        set({ busy: false })
      }
    },

    refresh: async (silent = false) => {
      if (!get().refreshToken) return false
      if (!silent) set({ busy: true, error: '', notice: '' })
      try {
        const res = await apiRequest('POST', '/api/v1/auth/refresh', {
          body: { refreshToken: get().refreshToken, ...detectDeviceMeta() },
        })
        if (res.status >= 200 && res.status < 300 && res.data.ok) {
          await applySession(res.data, silent ? undefined : '状态已刷新')
          return true
        }
        if (res.status === 401) {
          clearLocal()
        }
        return false
      } catch {
        return false
      } finally {
        if (!silent) set({ busy: false })
      }
    },

    updateProfile: async (patch) => {
      set({ busy: true, error: '', notice: '' })
      try {
        const res = await authRequest('POST', '/api/v1/account/profile', patch)
        if (res.status >= 200 && res.status < 300 && res.data.ok && res.data.user) {
          set({
            user: res.data.user as AccountProfile,
            notice: '资料已保存',
          })
          persist()
          return true
        }
        set({ error: String(res.data.error || `保存失败（${res.status}）`) })
        return false
      } catch {
        set({ error: '网络异常，请稍后重试' })
        return false
      } finally {
        set({ busy: false })
      }
    },

    setPassword: async (password, currentPassword) => {
      if (password.length < 6 || password.length > 64) {
        set({ error: '密码长度需在 6 到 64 位之间' })
        return false
      }
      set({ busy: true, error: '', notice: '' })
      try {
        const res = await authRequest('POST', '/api/v1/account/password', {
          password,
          ...(currentPassword !== undefined ? { currentPassword } : {}),
        })
        if (res.status >= 200 && res.status < 300 && res.data.ok && res.data.user) {
          set({
            user: res.data.user as AccountProfile,
            notice: '登录密码已保存',
          })
          persist()
          return true
        }
        set({ error: String(res.data.error || `保存失败（${res.status}）`) })
        return false
      } catch {
        set({ error: '网络异常，请稍后重试' })
        return false
      } finally {
        set({ busy: false })
      }
    },

    redeemCode: async (rawCode) => {
      const code = normalizeRedeemCode(rawCode)
      if (!code) {
        set({ error: '请输入激活码' })
        return false
      }
      set({ busy: true, error: '', notice: '' })
      try {
        const res = await authRequest('POST', '/api/v1/licenses/redeem', { code })
        if (res.status >= 200 && res.status < 300 && res.data.ok) {
          await applySession(res.data, '激活成功，已解锁 Pro 永久版')
          return true
        }
        set({ error: String(res.data.error || `兑换失败（${res.status}）`) })
        return false
      } catch {
        set({ error: '网络异常，请稍后重试' })
        return false
      } finally {
        set({ busy: false })
      }
    },

    revokeDevice: async (deviceId) => {
      set({ busy: true, error: '', notice: '' })
      try {
        const res = await authRequest(
          'DELETE',
          `/api/v1/account/devices/${encodeURIComponent(deviceId)}`
        )
        if (res.status >= 200 && res.status < 300 && res.data.ok) {
          if (res.data.revokedSelf) {
            clearLocal('已移除当前设备并退出')
            return true
          }
          set({
            devices: Array.isArray(res.data.devices) ? (res.data.devices as DeviceRecord[]) : [],
            notice: '已移除设备',
          })
          persist()
          return true
        }
        set({ error: String(res.data.error || `移除失败（${res.status}）`) })
        return false
      } catch {
        set({ error: '网络异常，请稍后重试' })
        return false
      } finally {
        set({ busy: false })
      }
    },

    logout: async () => {
      set({ busy: true, error: '', notice: '' })
      try {
        if (get().accessToken) {
          await apiRequest('POST', '/api/v1/auth/logout', {
            accessToken: get().accessToken,
          }).catch(() => undefined)
        }
      } finally {
        clearLocal('已退出登录')
        set({ busy: false })
      }
    },
  }
})
