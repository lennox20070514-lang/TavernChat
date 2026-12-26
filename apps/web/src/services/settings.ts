import { create } from 'zustand'
import type { ContextCompressionMode, TavernSyncSettings } from '@tavern-chat/core'

export type ProviderFormat = 'openai' | 'anthropic' | 'ollama'
export type ThemeMode = 'system' | 'light' | 'dark'
export type StudioPalette = 'warm' | 'ice' | 'sage' | 'mist' | 'lavender' | 'blush'
export type ReadingFontSize = 'sm' | 'md' | 'lg' | 'xl'
export type ReadingFontFamily = 'sans' | 'serif'
export type SendKeyMode = 'enter' | 'ctrl_enter'

export const STUDIO_PALETTES: Array<{
  id: StudioPalette
  label: string
  swatch: string
  darkSwatch: string
  pageLight: string
  pageDark: string
}> = [
  { id: 'ice', label: '经典蓝', swatch: '#2563eb', darkSwatch: '#60a5fa', pageLight: '#ffffff', pageDark: '#12151c' },
  { id: 'warm', label: '暖纸', swatch: '#d97757', darkSwatch: '#e08666', pageLight: '#faf9f5', pageDark: '#191816' },
  { id: 'sage', label: '苍松', swatch: '#4a8268', darkSwatch: '#6cb090', pageLight: '#f3f7f4', pageDark: '#131816' },
  { id: 'mist', label: '雾灰', swatch: '#4f5968', darkSwatch: '#909bad', pageLight: '#f5f6f8', pageDark: '#151618' },
  { id: 'lavender', label: '暮紫', swatch: '#7a64ab', darkSwatch: '#9e8ad0', pageLight: '#f6f4fb', pageDark: '#16141c' },
  { id: 'blush', label: '霞粉', swatch: '#b86b7d', darkSwatch: '#d4899a', pageLight: '#faf4f6', pageDark: '#1a1517' },
]

export type ProviderConfig = {
  id: string
  name: string
  format: ProviderFormat
  baseUrl: string
  apiKey: string
  model: string
  models: string[]
  isRelay?: boolean
}

export type ProviderPresetTemplate = {
  key: string
  name: string
  format: ProviderFormat
  baseUrl: string
  defaultModel: string
  models: string[]
  hint: string
  isRelay?: boolean
}

export const PROVIDER_TEMPLATES: ProviderPresetTemplate[] = [
  {
    key: 'deepseek',
    name: 'DeepSeek',
    format: 'openai',
    baseUrl: 'https://api.deepseek.com',
    defaultModel: 'deepseek-flash',
    models: ['deepseek-flash', 'deepseek-v4-pro'],
    hint: '官方直连 · 1M 上下文',
  },
  {
    key: 'relay',
    name: '第三方中转站',
    format: 'openai',
    baseUrl: '',
    defaultModel: 'deepseek-chat',
    models: ['deepseek-chat', 'gpt-4o', 'claude-sonnet-4-5', 'gemini-2.5-pro'],
    hint: 'OneAPI / NewAPI 兼容',
    isRelay: true,
  },
  {
    key: 'openai',
    name: 'OpenAI',
    format: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o',
    models: ['gpt-4o', 'gpt-4o-mini', 'gpt-4.1'],
    hint: '官方或兼容接口',
    isRelay: true,
  },
  {
    key: 'anthropic',
    name: 'Anthropic Claude',
    format: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    defaultModel: 'claude-sonnet-4-5',
    models: ['claude-sonnet-4-5', 'claude-3-7-sonnet-latest', 'claude-3-5-haiku-latest'],
    hint: '细腻长文与角色扮演',
  },
  {
    key: 'gemini',
    name: 'Google Gemini',
    format: 'openai',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.5-pro',
    models: ['gemini-2.5-pro', 'gemini-2.5-flash'],
    hint: '超大上下文窗口',
  },
  {
    key: 'openrouter',
    name: 'OpenRouter',
    format: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'deepseek/deepseek-chat-v3-0324',
    models: ['deepseek/deepseek-chat-v3-0324', 'anthropic/claude-sonnet-4', 'google/gemini-2.5-pro'],
    hint: '聚合主流云端模型',
  },
  {
    key: 'siliconflow',
    name: '硅基流动',
    format: 'openai',
    baseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'deepseek-ai/DeepSeek-V3',
    models: ['deepseek-ai/DeepSeek-V3', 'deepseek-ai/DeepSeek-R1', 'Qwen/Qwen2.5-72B-Instruct'],
    hint: '国内直连低延迟',
  },
  {
    key: 'ollama',
    name: 'Ollama / LM Studio',
    format: 'ollama',
    baseUrl: 'http://127.0.0.1:11434',
    defaultModel: 'qwen2.5:14b',
    models: ['qwen2.5:14b', 'llama3.1:8b'],
    hint: '本机离线运行',
  },
]

export type SettingsState = {
  theme: ThemeMode
  palette: StudioPalette
  paletteVersion?: number
  siderCollapsed: boolean
  readingFontSize: ReadingFontSize
  readingFontFamily: ReadingFontFamily
  highlightDialogue: boolean
  sendKeyMode: SendKeyMode
  providers: ProviderConfig[]
  activeProviderId: string
  defaultMaxContextTokens: number
  defaultMaxResponseTokens: number
  /** 上下文压缩：关闭 / 均衡 / 长记忆 */
  contextCompression: ContextCompressionMode
  autoInsertGreeting: boolean
  /** 可选自定义远端/局域网网关地址（如手机连接电脑桌面端网关） */
  customGatewayOrigin: string
  /** 可选自定义云端账号与买断授权服务地址（留空使用内置地址或本地开发代理） */
  cloudApiOrigin: string
  /** GitHub Release 版本清单 latest.json 地址（留空可使用默认仓库发布配置或手动填写） */
  updateManifestUrl: string
  /** 国内镜像站 latest.json 地址，或 GitHub 加速前缀（如 https://cdn.example.com/） */
  updateMirrorUrl: string
  /** 已忽略提示的版本号 */
  dismissedUpdateVersion: string
  /** 设置最近修改时间，用于多设备双向同步判断先后 */
  settingsUpdatedAt: number
}

const STORAGE_KEY = 'tavernchat.settings.v1'

const DEFAULT_PROVIDERS: ProviderConfig[] = [
  {
    id: 'prov_deepseek',
    name: 'DeepSeek',
    format: 'openai',
    baseUrl: 'https://api.deepseek.com',
    apiKey: '',
    model: 'deepseek-flash',
    models: ['deepseek-flash', 'deepseek-v4-pro'],
  },
]

const LEGACY_DEEPSEEK_MODELS = new Set(['deepseek-chat', 'deepseek-reasoner'])

function migrateProvider(provider: ProviderConfig): ProviderConfig {
  if (!/api\.deepseek\.com/i.test(provider.baseUrl)) return provider
  const hasLegacy =
    LEGACY_DEEPSEEK_MODELS.has(provider.model) ||
    provider.models.some((model) => LEGACY_DEEPSEEK_MODELS.has(model))
  if (!hasLegacy) return provider
  const model =
    provider.model === 'deepseek-chat'
      ? 'deepseek-flash'
      : provider.model === 'deepseek-reasoner'
        ? 'deepseek-v4-pro'
        : provider.model
  const custom = provider.models.filter(
    (entry) =>
      !LEGACY_DEEPSEEK_MODELS.has(entry) &&
      entry !== 'deepseek-flash' &&
      entry !== 'deepseek-v4-pro'
  )
  return { ...provider, model, models: ['deepseek-flash', 'deepseek-v4-pro', ...custom] }
}

function loadSettings(): SettingsState {
  const defaults: SettingsState = {
    theme: 'system',
    palette: 'ice',
    paletteVersion: 2,
    siderCollapsed: false,
    readingFontSize: 'md',
    readingFontFamily: 'sans',
    highlightDialogue: true,
    sendKeyMode: 'enter',
    providers: DEFAULT_PROVIDERS,
    activeProviderId: DEFAULT_PROVIDERS[0]!.id,
    defaultMaxContextTokens: 32768,
    defaultMaxResponseTokens: 2048,
    contextCompression: 'balanced',
    autoInsertGreeting: true,
    customGatewayOrigin: '',
    cloudApiOrigin: '',
    updateManifestUrl:
      typeof __DEFAULT_UPDATE_MANIFEST_URL__ !== 'undefined'
        ? __DEFAULT_UPDATE_MANIFEST_URL__
        : '',
    updateMirrorUrl:
      typeof __DEFAULT_UPDATE_MIRROR_URL__ !== 'undefined' ? __DEFAULT_UPDATE_MIRROR_URL__ : '',
    dismissedUpdateVersion: '',
    settingsUpdatedAt: 0,
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return defaults
    const parsed = JSON.parse(raw) as Partial<SettingsState>
    const providers =
      Array.isArray(parsed.providers) && parsed.providers.length > 0
        ? parsed.providers.map(migrateProvider)
        : defaults.providers
    const activeId =
      typeof parsed.activeProviderId === 'string' &&
      providers.some((p) => p.id === parsed.activeProviderId)
        ? parsed.activeProviderId
        : providers[0]!.id
    // 一次性从旧默认 warm 平滑切换到新版默认经典蓝（ice），之后完全尊重用户手动选择
    const needsDefaultBlueUpgrade = (parsed.paletteVersion ?? 1) < 2 && parsed.palette === 'warm'
    const validPalette = needsDefaultBlueUpgrade
      ? 'ice'
      : STUDIO_PALETTES.some((p) => p.id === parsed.palette)
        ? (parsed.palette as StudioPalette)
        : defaults.palette
    return {
      ...defaults,
      ...parsed,
      palette: validPalette,
      paletteVersion: 2,
      providers,
      activeProviderId: activeId,
    }
  } catch {
    return defaults
  }
}

function saveSettings(state: SettingsState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    // 忽略隐私模式配额错误
  }
}

export function applyThemeToDom(theme: ThemeMode, palette: StudioPalette = 'ice'): void {
  const prefersDark =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-color-scheme: dark)').matches
  const isDark = theme === 'dark' || (theme === 'system' && prefersDark)
  document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light')
  document.documentElement.setAttribute('data-palette', palette)
  const paletteDef = STUDIO_PALETTES.find((p) => p.id === palette) ?? STUDIO_PALETTES[0]!
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) {
    meta.setAttribute('content', isDark ? paletteDef.pageDark : paletteDef.pageLight)
  }
}

type SettingsActions = {
  setTheme: (theme: ThemeMode) => void
  setPalette: (palette: StudioPalette) => void
  setSiderCollapsed: (collapsed: boolean) => void
  setActiveProvider: (id: string) => void
  upsertProvider: (provider: ProviderConfig) => void
  deleteProvider: (id: string) => void
  updateGeneral: (
    patch: Partial<
      Pick<
        SettingsState,
        | 'defaultMaxContextTokens'
        | 'defaultMaxResponseTokens'
        | 'contextCompression'
        | 'autoInsertGreeting'
        | 'readingFontSize'
        | 'readingFontFamily'
        | 'highlightDialogue'
        | 'sendKeyMode'
        | 'customGatewayOrigin'
        | 'cloudApiOrigin'
        | 'updateManifestUrl'
        | 'updateMirrorUrl'
        | 'dismissedUpdateVersion'
      >
    >
  ) => void
  applySyncedSettings: (remote: TavernSyncSettings) => boolean
}

export const useSettings = create<SettingsState & SettingsActions>((set, get) => ({
  ...loadSettings(),

  setTheme: (theme) => {
    set({ theme })
    applyThemeToDom(theme, get().palette)
    saveSettings(extractData(get()))
  },

  setPalette: (palette) => {
    set({ palette, paletteVersion: 2 })
    applyThemeToDom(get().theme, palette)
    saveSettings(extractData(get()))
  },

  setSiderCollapsed: (siderCollapsed) => {
    set({ siderCollapsed })
    saveSettings(extractData(get()))
  },

  setActiveProvider: (activeProviderId) => {
    set({ activeProviderId, settingsUpdatedAt: Date.now() })
    saveSettings(extractData(get()))
  },

  upsertProvider: (provider) => {
    const prev = get().providers
    const exists = prev.some((p) => p.id === provider.id)
    const providers = exists
      ? prev.map((p) => (p.id === provider.id ? provider : p))
      : [...prev, provider]
    set({ providers, activeProviderId: provider.id, settingsUpdatedAt: Date.now() })
    saveSettings(extractData(get()))
  },

  deleteProvider: (id) => {
    const remaining = get().providers.filter((p) => p.id !== id)
    if (remaining.length === 0) return
    const activeProviderId =
      get().activeProviderId === id ? remaining[0]!.id : get().activeProviderId
    set({ providers: remaining, activeProviderId, settingsUpdatedAt: Date.now() })
    saveSettings(extractData(get()))
  },

  updateGeneral: (patch) => {
    const touchesSyncedPref =
      patch.defaultMaxContextTokens !== undefined ||
      patch.defaultMaxResponseTokens !== undefined ||
      patch.contextCompression !== undefined ||
      patch.autoInsertGreeting !== undefined
    set({
      ...patch,
      ...(touchesSyncedPref ? { settingsUpdatedAt: Date.now() } : {}),
    })
    saveSettings(extractData(get()))
  },

  applySyncedSettings: (remote) => {
    const localUpdatedAt = get().settingsUpdatedAt
    if (!remote || remote.updatedAt <= localUpdatedAt) return false
    const providers =
      Array.isArray(remote.providers) && remote.providers.length > 0
        ? (remote.providers as ProviderConfig[]).map(migrateProvider)
        : get().providers
    const activeProviderId = providers.some((p) => p.id === remote.activeProviderId)
      ? remote.activeProviderId
      : providers[0]!.id
    set({
      providers,
      activeProviderId,
      defaultMaxContextTokens: remote.defaultMaxContextTokens,
      defaultMaxResponseTokens: remote.defaultMaxResponseTokens,
      contextCompression: remote.contextCompression,
      autoInsertGreeting: remote.autoInsertGreeting,
      settingsUpdatedAt: remote.updatedAt,
    })
    saveSettings(extractData(get()))
    return true
  },
}))

function extractData(s: SettingsState & SettingsActions): SettingsState {
  return {
    theme: s.theme,
    palette: s.palette,
    paletteVersion: s.paletteVersion ?? 2,
    siderCollapsed: s.siderCollapsed,
    readingFontSize: s.readingFontSize,
    readingFontFamily: s.readingFontFamily,
    highlightDialogue: s.highlightDialogue,
    sendKeyMode: s.sendKeyMode,
    providers: s.providers,
    activeProviderId: s.activeProviderId,
    defaultMaxContextTokens: s.defaultMaxContextTokens,
    defaultMaxResponseTokens: s.defaultMaxResponseTokens,
    contextCompression: s.contextCompression,
    autoInsertGreeting: s.autoInsertGreeting,
    customGatewayOrigin: s.customGatewayOrigin,
    cloudApiOrigin: s.cloudApiOrigin,
    updateManifestUrl: s.updateManifestUrl,
    updateMirrorUrl: s.updateMirrorUrl,
    dismissedUpdateVersion: s.dismissedUpdateVersion,
    settingsUpdatedAt: s.settingsUpdatedAt,
  }
}

export function toSyncSettingsSnapshot(state: SettingsState): TavernSyncSettings {
  return {
    providers: state.providers,
    activeProviderId: state.activeProviderId,
    defaultMaxContextTokens: state.defaultMaxContextTokens,
    defaultMaxResponseTokens: state.defaultMaxResponseTokens,
    contextCompression: state.contextCompression,
    autoInsertGreeting: state.autoInsertGreeting,
    updatedAt: state.settingsUpdatedAt,
  }
}

export function getActiveProvider(state: SettingsState): ProviderConfig {
  return state.providers.find((p) => p.id === state.activeProviderId) ?? state.providers[0]!
}
