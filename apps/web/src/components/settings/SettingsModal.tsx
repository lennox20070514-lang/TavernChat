import { Capacitor } from '@capacitor/core'
import clsx from 'clsx'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  dismissIosTip,
  getIosInstallContext,
  getLastBackupTime,
  isIosTipDismissed,
  recordLastBackupTime,
} from '../../app/pwaInstall.ts'
import { fetchProviderModels, testProviderConnection } from '../../services/llm/client.ts'
import { useAccountStore } from '../../services/account.ts'
import { requireProFeature } from '../../services/entitlements.ts'
import {
  inspectLocalStorageHealth,
  requestPersistentStorage,
  storage,
  type LocalStorageHealth,
} from '../../services/storage/indexedDbAdapter.ts'
import {
  getActiveProvider,
  PROVIDER_TEMPLATES,
  STUDIO_PALETTES,
  useSettings,
  type ProviderConfig,
  type ProviderFormat,
  type ReadingFontFamily,
  type ReadingFontSize,
  type SendKeyMode,
  type StudioPalette,
  type ThemeMode,
} from '../../services/settings.ts'
import { useAppStore } from '../../services/store.ts'
import {
  CURRENT_ANDROID_VERSION_CODE,
  CURRENT_APP_VERSION,
  useUpdaterStore,
} from '../../services/updater.ts'
import { saveFileBlob } from '../../utils/fileSave.ts'
import {
  IconCheck,
  IconChevronDown,
  IconChevronRight,
  IconDownload,
  IconEdit,
  IconPlus,
  IconRefresh,
  IconTrash,
} from '../base/icons.tsx'
import { confirmDialog } from '../base/ConfirmDialog.tsx'
import { LocalCardDropzone } from '../base/LocalCardDropzone.tsx'
import { Modal } from '../base/Modal.tsx'
import styles from './SettingsModal.module.css'

type SettingsTab = 'service' | 'general' | 'data' | 'update'

type PillMenuState = {
  provider: ProviderConfig
  x: number
  y: number
}

const CONTEXT_TIERS = [
  { tokens: 8192, label: '紧凑', approx: '约 1 万字' },
  { tokens: 32768, label: '标准', approx: '约 4 万字' },
  { tokens: 65536, label: '长篇', approx: '约 8 万字' },
  { tokens: 131072, label: '超长', approx: '约 16 万字' },
] as const

const REPLY_TIERS = [
  { tokens: 1024, label: '简短', approx: '约 1300 字' },
  { tokens: 2048, label: '适中', approx: '约 2600 字' },
  { tokens: 4096, label: '详尽', approx: '约 5200 字' },
  { tokens: 8192, label: '长文', approx: '约 1 万字' },
] as const

function formatApproxChineseChars(tokens: number): string {
  const chars = Math.round(tokens * 1.25)
  if (chars >= 10000) return `≈ ${(chars / 10000).toFixed(1).replace(/\.0$/, '')} 万字`
  return `≈ ${chars} 字`
}

function getKeyPortalLink(provider: ProviderConfig): { url: string; label: string } | null {
  const url = provider.baseUrl.toLowerCase()
  if (url.includes('deepseek.com')) {
    return { url: 'https://platform.deepseek.com/api_keys', label: '获取 Key ↗' }
  }
  if (url.includes('siliconflow.cn')) {
    return { url: 'https://cloud.siliconflow.cn/account/ak', label: '获取 Key ↗' }
  }
  if (url.includes('openrouter.ai')) {
    return { url: 'https://openrouter.ai/keys', label: '获取 Key ↗' }
  }
  return null
}

function maskApiKey(key: string): string {
  const trimmed = key.trim()
  if (trimmed.length <= 8) return '••••••••'
  return `${trimmed.slice(0, 4)}••••••••${trimmed.slice(-4)}`
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

export const SettingsModal = () => {
  const open = useAppStore((s) => s.settingsOpen)
  const settingsInitialTab = useAppStore((s) => s.settingsInitialTab)
  const setOpen = useAppStore((s) => s.setSettingsOpen)
  const exportFullBackupJson = useAppStore((s) => s.exportFullBackupJson)
  const clearAllLocalData = useAppStore((s) => s.clearAllLocalData)
  const showToast = useAppStore((s) => s.showToast)
  const sessionsCount = useAppStore((s) => s.sessions.length)
  const componentsCount = useAppStore((s) => s.components.length)

  const settings = useSettings()
  const active = getActiveProvider(settings)
  const accountUser = useAccountStore((s) => s.user)
  const isPro = useAccountStore((s) => s.isPro)
  const openAccountModal = useAccountStore((s) => s.openAccountModal)

  const [tab, setTab] = useState<SettingsTab>('service')
  const [fetchingModels, setFetchingModels] = useState(false)
  const [testingConn, setTestingConn] = useState(false)
  const [connStatus, setConnStatus] = useState<{
    ok: boolean
    latencyMs?: number
    modelCount?: number
    error?: string
  } | null>(null)
  const [storageHealth, setStorageHealth] = useState<LocalStorageHealth | null>(null)
  const [totalMessagesCount, setTotalMessagesCount] = useState<number | null>(null)
  const [requestingPersist, setRequestingPersist] = useState(false)
  const [addingServiceOpen, setAddingServiceOpen] = useState(false)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [customModelOpen, setCustomModelOpen] = useState(false)
  const [editingKey, setEditingKey] = useState(() => !active.apiKey.trim())
  const [keyDraft, setKeyDraft] = useState(active.apiKey)
  const [customContextOpen, setCustomContextOpen] = useState(
    () => !CONTEXT_TIERS.some((t) => t.tokens === settings.defaultMaxContextTokens)
  )
  const [customReplyOpen, setCustomReplyOpen] = useState(
    () => !REPLY_TIERS.some((t) => t.tokens === settings.defaultMaxResponseTokens)
  )
  const [iosTipDismissed, setIosTipDismissed] = useState(() => isIosTipDismissed())
  const [lastBackupAt, setLastBackupAt] = useState<number | null>(() => getLastBackupTime())
  const [pillMenu, setPillMenu] = useState<PillMenuState | null>(null)
  const checkingUpdate = useUpdaterStore((s) => s.checking)
  const availableUpdate = useUpdaterStore((s) => s.availableUpdate)
  const updateError = useUpdaterStore((s) => s.lastError)
  const openUpdatePrompt = useUpdaterStore((s) => s.openPrompt)
  const checkForUpdates = useUpdaterStore((s) => s.checkForUpdates)
  const nameInputRef = useRef<HTMLInputElement>(null)
  const longPressTimerRef = useRef<number | null>(null)
  const pressOriginRef = useRef<{ x: number; y: number } | null>(null)
  const longPressTriggeredRef = useRef(false)

  useEffect(() => {
    setKeyDraft(active.apiKey)
    setEditingKey(!active.apiKey.trim())
    setCustomModelOpen(false)
    setConnStatus(null)
  }, [active.id, active.apiKey, active.baseUrl, active.format])

  useEffect(() => {
    if (!open || tab !== 'data') return
    let cancelled = false
    void Promise.all([
      inspectLocalStorageHealth(),
      storage.listAllMessages().then((list) => list.length).catch(() => null),
    ]).then(([health, msgCount]) => {
      if (cancelled) return
      setStorageHealth(health)
      setTotalMessagesCount(msgCount)
    })
    return () => {
      cancelled = true
    }
  }, [open, tab, sessionsCount, componentsCount])

  useEffect(() => {
    if (open) {
      setTab(settingsInitialTab)
    } else {
      setPillMenu(null)
    }
  }, [open, settingsInitialTab])

  useEffect(() => {
    if (!pillMenu) return
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPillMenu(null)
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [pillMenu])

  useEffect(
    () => () => {
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current)
      }
    },
    []
  )

  if (!open) return null

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current)
      longPressTimerRef.current = null
    }
    pressOriginRef.current = null
  }

  const openPillMenuAt = (provider: ProviderConfig, clientX: number, clientY: number) => {
    const x = Math.min(Math.max(12, clientX), Math.max(12, window.innerWidth - 204))
    const y = Math.min(Math.max(12, clientY), Math.max(12, window.innerHeight - 170))
    setPillMenu({ provider, x, y })
  }

  const handleDeleteProvider = async (provider: ProviderConfig) => {
    if (settings.providers.length <= 1) {
      showToast('至少保留一个模型服务配置', 'info')
      return
    }
    const ok = await confirmDialog({
      title: `删除模型服务「${provider.name}」？`,
      description: provider.apiKey.trim()
        ? '此服务的接口地址与本机保存的 API Key 将一并移除。'
        : '将移除该模型服务配置，后续可随时从模板重新添加。',
      confirmLabel: '确认删除',
      tone: 'danger',
    })
    if (!ok) return
    settings.deleteProvider(provider.id)
    setPillMenu(null)
    showToast(`已删除「${provider.name}」`, 'success')
  }

  const iosContext = getIosInstallContext()
  const isStaticWeb = !Capacitor.isNativePlatform() && !(typeof window !== 'undefined' && window.tavernDesktop?.isDesktop)

  const handleRefreshStaticWeb = async () => {
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations()
        await Promise.all(regs.map((reg) => reg.update().catch(() => undefined)))
      }
      if ('caches' in window) {
        const keys = await caches.keys()
        await Promise.all(keys.map((k) => caches.delete(k).catch(() => undefined)))
      }
      showToast('已拉取最新静态网页资源，正在刷新页面…', 'success')
      window.setTimeout(() => window.location.reload(), 450)
    } catch {
      window.location.reload()
    }
  }
  const keyPortal = getKeyPortalLink(active)
  const showRelayUrlUpfront = Boolean(
    active.isRelay ||
      active.format === 'ollama' ||
      active.id.startsWith('prov_relay') ||
      active.id.startsWith('prov_openai') ||
      !active.baseUrl.trim()
  )
  const contextMatchedTier = CONTEXT_TIERS.some(
    (t) => t.tokens === settings.defaultMaxContextTokens
  )
  const replyMatchedTier = REPLY_TIERS.some(
    (t) => t.tokens === settings.defaultMaxResponseTokens
  )
  const modelChips = Array.from(new Set([active.model, ...active.models].filter(Boolean))).slice(
    0,
    18
  )

  const updateActive = (patch: Partial<ProviderConfig>) => {
    settings.upsertProvider({ ...active, ...patch })
  }

  const commitKeyDraft = () => {
    const cleaned = keyDraft.trim()
    updateActive({ apiKey: cleaned })
    if (cleaned) {
      setEditingKey(false)
      showToast('API Key 已保存到本机', 'success')
    }
  }

  const addFromTemplate = (tplKey: string) => {
    const tpl = PROVIDER_TEMPLATES.find((t) => t.key === tplKey)
    if (!tpl) return
    const next: ProviderConfig = {
      id: `prov_${tpl.key}_${Date.now().toString(36)}`,
      name: tpl.name,
      format: tpl.format,
      baseUrl: tpl.baseUrl,
      isRelay: tpl.isRelay,
      apiKey: '',
      model: tpl.defaultModel,
      models: [...tpl.models],
    }
    settings.upsertProvider(next)
    setAddingServiceOpen(false)
    showToast(`已切换到新增的「${tpl.name}」`, 'success')
  }

  const handleFetchModels = async () => {
    const candidateKey = editingKey ? keyDraft.trim() : active.apiKey.trim()
    const targetProvider =
      candidateKey !== active.apiKey ? { ...active, apiKey: candidateKey } : active
    if (targetProvider.format !== 'ollama' && !targetProvider.apiKey.trim()) {
      showToast('请先填写 API Key，再刷新模型列表', 'info')
      return
    }
    if (candidateKey !== active.apiKey) {
      updateActive({ apiKey: candidateKey })
      setEditingKey(false)
    }
    setFetchingModels(true)
    try {
      const models = await fetchProviderModels(targetProvider, settings.customGatewayOrigin)
      if (models.length === 0) {
        showToast('连接成功，但接口未返回可选模型', 'info')
      } else {
        updateActive({
          apiKey: targetProvider.apiKey,
          models,
          model: models.includes(targetProvider.model) ? targetProvider.model : models[0]!,
        })
        showToast(`已获取 ${models.length} 个可用模型`, 'success')
      }
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err)
      showToast(`刷新模型失败：${raw}`, 'error')
    } finally {
      setFetchingModels(false)
    }
  }

  const handleTestConnection = async () => {
    const candidateKey = editingKey ? keyDraft.trim() : active.apiKey.trim()
    const targetProvider =
      candidateKey !== active.apiKey ? { ...active, apiKey: candidateKey } : active
    if (targetProvider.format !== 'ollama' && !targetProvider.apiKey.trim()) {
      showToast('请先填写 API Key 再测试连接', 'info')
      return
    }
    if (candidateKey !== active.apiKey) {
      updateActive({ apiKey: candidateKey })
      setEditingKey(false)
    }
    setTestingConn(true)
    setConnStatus(null)
    try {
      const { latencyMs, models } = await testProviderConnection(
        targetProvider,
        settings.customGatewayOrigin
      )
      if (models.length > 0) {
        updateActive({
          apiKey: targetProvider.apiKey,
          models,
          model: models.includes(targetProvider.model) ? targetProvider.model : models[0]!,
        })
      }
      setConnStatus({ ok: true, latencyMs, modelCount: models.length })
      showToast(`连接正常 · ${latencyMs} ms`, 'success')
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setConnStatus({ ok: false, error: msg })
      showToast(`连接失败：${msg}`, 'error')
    } finally {
      setTestingConn(false)
    }
  }

  const handleRequestPersist = async () => {
    setRequestingPersist(true)
    try {
      const granted = await requestPersistentStorage()
      const fresh = await inspectLocalStorageHealth()
      setStorageHealth(fresh)
      if (granted || fresh.persisted) {
        showToast('已开启持久存储保护', 'success')
      } else {
        showToast('浏览器暂未授予持久保护，建议定期导出备份', 'info')
      }
    } finally {
      setRequestingPersist(false)
    }
  }

  const handleExportBackup = async () => {
    const json = await exportFullBackupJson()
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
    const res = await saveFileBlob(
      blob,
      `tavernchat-backup-${new Date().toISOString().slice(0, 10)}.json`
    )
    if (res !== 'cancelled') {
      recordLastBackupTime()
      setLastBackupAt(Date.now())
      showToast(res === 'shared' ? '已调起系统分享保存备份' : '已导出全量本地备份', 'success')
    }
  }

  return (
    <Modal open={open} title="设置" size="md" onClose={() => setOpen(false)}>
      <div className={styles.shell}>
        <nav className={styles.nav}>
          <button
            type="button"
            className={clsx(styles.navBtn, tab === 'service' && styles.navActive)}
            onClick={() => setTab('service')}
          >
            模型服务
          </button>
          <button
            type="button"
            className={clsx(styles.navBtn, tab === 'general' && styles.navActive)}
            onClick={() => setTab('general')}
          >
            通用偏好
          </button>
          <button
            type="button"
            className={clsx(styles.navBtn, tab === 'data' && styles.navActive)}
            onClick={() => setTab('data')}
          >
            数据与导入
          </button>
          <button
            type="button"
            className={clsx(styles.navBtn, tab === 'update' && styles.navActive)}
            onClick={() => setTab('update')}
          >
            <span>检查更新</span>
            {availableUpdate ? <span className={styles.navDot} aria-label="有新版本" /> : null}
          </button>
        </nav>

        <div className={styles.content}>
          {tab === 'service' ? (
            <>
              <div className={styles.providerHeader}>
                <div className={styles.providerPills}>
                  {settings.providers.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      title={settings.providers.length > 1 ? '点击切换，长按或右键可管理/删除' : p.name}
                      className={clsx(styles.pill, p.id === active.id && styles.pillActive)}
                      onPointerDown={(e) => {
                        if (e.button !== 0 && e.pointerType === 'mouse') return
                        longPressTriggeredRef.current = false
                        clearLongPress()
                        pressOriginRef.current = { x: e.clientX, y: e.clientY }
                        longPressTimerRef.current = window.setTimeout(() => {
                          longPressTriggeredRef.current = true
                          openPillMenuAt(p, e.clientX, e.clientY)
                        }, 450)
                      }}
                      onPointerMove={(e) => {
                        if (!pressOriginRef.current || longPressTimerRef.current === null) return
                        const dx = Math.abs(e.clientX - pressOriginRef.current.x)
                        const dy = Math.abs(e.clientY - pressOriginRef.current.y)
                        if (dx > 8 || dy > 8) {
                          clearLongPress()
                        }
                      }}
                      onPointerUp={() => clearLongPress()}
                      onPointerCancel={() => clearLongPress()}
                      onContextMenu={(e) => {
                        e.preventDefault()
                        clearLongPress()
                        openPillMenuAt(p, e.clientX, e.clientY)
                      }}
                      onClick={() => {
                        if (longPressTriggeredRef.current) {
                          longPressTriggeredRef.current = false
                          return
                        }
                        settings.setActiveProvider(p.id)
                      }}
                    >
                      {p.name}
                    </button>
                  ))}
                  <button
                    type="button"
                    className={clsx(
                      styles.addServiceBtn,
                      addingServiceOpen && styles.addServiceBtnOpen
                    )}
                    onClick={() => setAddingServiceOpen((prev) => !prev)}
                  >
                    <IconPlus size={13} />
                    <span>添加其他服务</span>
                  </button>
                </div>
                {addingServiceOpen ? (
                  <div className={styles.presetGrid}>
                    {PROVIDER_TEMPLATES.map((t) => (
                      <button
                        key={t.key}
                        type="button"
                        className={styles.presetCard}
                        onClick={() => addFromTemplate(t.key)}
                      >
                        <div className={styles.presetName}>{t.name}</div>
                        <div className={styles.presetHint}>{t.hint}</div>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              <div className={styles.card}>
                <div className={styles.cardTopRow}>
                  <div className={styles.cardTitle}>{active.name}</div>
                  <div className={styles.cardTopActions}>
                    <button
                      type="button"
                      className={styles.testConnBtn}
                      disabled={testingConn}
                      onClick={() => void handleTestConnection()}
                    >
                      <IconCheck size={13} />
                      <span>{testingConn ? '测试中…' : '测试连接'}</span>
                    </button>
                    {settings.providers.length > 1 ? (
                      <button
                        type="button"
                        className={styles.iconDeleteBtn}
                        title="删除此服务"
                        aria-label="删除此服务"
                        onClick={() => void handleDeleteProvider(active)}
                      >
                        <IconTrash size={14} />
                        <span>删除</span>
                      </button>
                    ) : null}
                  </div>
                </div>

                {connStatus ? (
                  <div
                    className={clsx(
                      styles.connBanner,
                      connStatus.ok ? styles.connBannerOk : styles.connBannerErr
                    )}
                  >
                    {connStatus.ok
                      ? `✓ 连接正常 · ${connStatus.latencyMs} ms${connStatus.modelCount ? ` · 已同步 ${connStatus.modelCount} 个模型` : ''}`
                      : `✕ ${connStatus.error}`}
                  </div>
                ) : null}

                {showRelayUrlUpfront ? (
                  <>
                    <div className={styles.field}>
                      <label className={styles.label}>
                        {active.format === 'ollama' ? 'Ollama 地址' : '接口地址（Base URL）'}
                      </label>
                      <input
                        className={styles.input}
                        placeholder={
                          active.format === 'ollama'
                            ? 'http://127.0.0.1:11434'
                            : 'https://api.your-relay.com/v1'
                        }
                        value={active.baseUrl}
                        onChange={(e) => updateActive({ baseUrl: e.target.value })}
                      />
                    </div>

                    <div className={styles.field}>
                      <label className={styles.label}>协议格式</label>
                      <div className={styles.tierGrid}>
                        {(
                          [
                            { id: 'openai', label: 'OpenAI 兼容' },
                            { id: 'anthropic', label: 'Claude' },
                            { id: 'ollama', label: 'Ollama' },
                          ] as Array<{ id: ProviderFormat; label: string }>
                        ).map((fmt) => (
                          <button
                            key={fmt.id}
                            type="button"
                            className={clsx(
                              styles.tierBtn,
                              active.format === fmt.id && styles.tierBtnActive
                            )}
                            onClick={() => updateActive({ format: fmt.id })}
                          >
                            <span className={styles.tierTitle}>{fmt.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </>
                ) : null}

                <div className={styles.field}>
                  <div className={styles.labelRow}>
                    <label className={styles.label}>API Key</label>
                    {keyPortal ? (
                      <a
                        className={styles.guideLink}
                        href={keyPortal.url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {keyPortal.label}
                      </a>
                    ) : null}
                  </div>
                  {active.apiKey.trim() && !editingKey ? (
                    <div className={styles.keySavedRow}>
                      <span className={styles.keyMask}>{maskApiKey(active.apiKey)}</span>
                      <button
                        type="button"
                        className={styles.inlineActionBtn}
                        onClick={() => {
                          setKeyDraft(active.apiKey)
                          setEditingKey(true)
                        }}
                      >
                        <IconEdit size={13} />
                        <span>修改</span>
                      </button>
                    </div>
                  ) : (
                    <div className={styles.keyInputShell}>
                      <input
                        className={styles.keyInputInner}
                        type="password"
                        autoComplete="off"
                        spellCheck={false}
                        placeholder={
                          active.format === 'ollama' ? '本地模型可留空' : 'sk-...'
                        }
                        value={keyDraft}
                        onChange={(e) => {
                          setKeyDraft(e.target.value)
                          if (active.format === 'ollama' || e.target.value.trim() === '') {
                            updateActive({ apiKey: e.target.value.trim() })
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                            commitKeyDraft()
                          }
                        }}
                      />
                      {keyDraft.trim() ? (
                        <button
                          type="button"
                          className={styles.confirmKeyBtn}
                          onClick={commitKeyDraft}
                        >
                          <IconCheck size={13} />
                          <span>保存</span>
                        </button>
                      ) : null}
                    </div>
                  )}
                </div>

                <div className={styles.field}>
                  <div className={styles.labelRow}>
                    <label className={styles.label}>选择模型</label>
                    <div className={styles.labelActions}>
                      <button
                        type="button"
                        className={styles.linkAction}
                        disabled={fetchingModels}
                        onClick={() => void handleFetchModels()}
                      >
                        <IconRefresh size={12} />
                        <span>{fetchingModels ? '刷新中…' : '刷新模型列表'}</span>
                      </button>
                      <button
                        type="button"
                        className={styles.linkAction}
                        onClick={() => setCustomModelOpen((v) => !v)}
                      >
                        {customModelOpen ? '收起手动输入' : '手动填写模型'}
                      </button>
                    </div>
                  </div>

                  {modelChips.length > 0 ? (
                    <div className={styles.modelChipGrid}>
                      {modelChips.map((m) => (
                        <button
                          key={m}
                          type="button"
                          className={clsx(
                            styles.modelChip,
                            active.model === m && styles.modelChipActive
                          )}
                          onClick={() => updateActive({ model: m })}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  ) : null}

                  {customModelOpen ? (
                    <input
                      className={styles.input}
                      placeholder="输入自定义模型 ID，例如 deepseek-flash"
                      value={active.model}
                      onChange={(e) => {
                        const model = e.target.value
                        const models = active.models.includes(model)
                          ? active.models
                          : [model, ...active.models].filter(Boolean)
                        updateActive({ model, models })
                      }}
                    />
                  ) : null}
                </div>
              </div>

              <div className={styles.accordionCard}>
                <button
                  type="button"
                  className={styles.accordionTrigger}
                  aria-expanded={advancedOpen}
                  onClick={() => setAdvancedOpen((v) => !v)}
                >
                  <span className={styles.cardTitle}>高级设置</span>
                  <span className={styles.accordionChevron}>
                    {advancedOpen ? <IconChevronDown size={15} /> : <IconChevronRight size={15} />}
                  </span>
                </button>

                {advancedOpen ? (
                  <div className={styles.accordionBody}>
                    <div className={styles.field}>
                      <label className={styles.label}>显示名称</label>
                      <input
                        ref={nameInputRef}
                        className={styles.input}
                        value={active.name}
                        onChange={(e) => updateActive({ name: e.target.value })}
                      />
                    </div>

                    <div className={styles.field}>
                      <label className={styles.label}>协议格式</label>
                      <div className={styles.tierGrid}>
                        {(
                          [
                            { id: 'openai', label: 'OpenAI 兼容' },
                            { id: 'anthropic', label: 'Claude 协议' },
                            { id: 'ollama', label: '本地 Ollama' },
                          ] as Array<{ id: ProviderFormat; label: string }>
                        ).map((fmt) => (
                          <button
                            key={fmt.id}
                            type="button"
                            className={clsx(
                              styles.tierBtn,
                              active.format === fmt.id && styles.tierBtnActive
                            )}
                            onClick={() => updateActive({ format: fmt.id })}
                          >
                            <span className={styles.tierTitle}>{fmt.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className={styles.field}>
                      <label className={styles.label}>接口地址（Base URL）</label>
                      <input
                        className={styles.input}
                        placeholder="https://api.deepseek.com"
                        value={active.baseUrl}
                        onChange={(e) => updateActive({ baseUrl: e.target.value })}
                      />
                    </div>

                    {settings.providers.length > 1 ? (
                      <div>
                        <button
                          type="button"
                          className={clsx(styles.btn, styles.btnDanger)}
                          onClick={() => void handleDeleteProvider(active)}
                        >
                          <IconTrash size={14} />
                          <span>删除此服务</span>
                        </button>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </>
          ) : null}

          {tab === 'general' ? (
            <>
              <div className={styles.card}>
                <div className={styles.field}>
                  <label className={styles.label}>外观主题</label>
                  <div className={styles.segmentedRow}>
                    {(['system', 'light', 'dark'] as ThemeMode[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        className={clsx(
                          styles.segmentedBtn,
                          settings.theme === mode && styles.segmentedBtnActive
                        )}
                        onClick={() => settings.setTheme(mode)}
                      >
                        {mode === 'system' ? '跟随系统' : mode === 'light' ? '浅色' : '深色'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className={styles.field}>
                  <label className={styles.label}>主题色</label>
                  <div className={styles.paletteGrid}>
                    {STUDIO_PALETTES.map((p) => {
                      const isActive = settings.palette === p.id
                      return (
                        <button
                          key={p.id}
                          type="button"
                          className={clsx(
                            styles.paletteCard,
                            isActive && styles.paletteCardActive
                          )}
                          onClick={() => settings.setPalette(p.id as StudioPalette)}
                        >
                          <span
                            className={styles.paletteDot}
                            style={{ background: p.swatch }}
                            aria-hidden="true"
                          />
                          <span className={styles.paletteName}>{p.label}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>

                <div className={styles.field}>
                  <label className={styles.label}>正文字号</label>
                  <div className={styles.tierGrid}>
                    {(
                      [
                        { id: 'sm', label: '紧凑', sub: '14px' },
                        { id: 'md', label: '标准', sub: '15px' },
                        { id: 'lg', label: '舒适', sub: '16.5px' },
                        { id: 'xl', label: '大字', sub: '18px' },
                      ] as Array<{ id: ReadingFontSize; label: string; sub: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className={clsx(
                          styles.tierBtn,
                          settings.readingFontSize === opt.id && styles.tierBtnActive
                        )}
                        onClick={() => settings.updateGeneral({ readingFontSize: opt.id })}
                      >
                        <span className={styles.tierTitle}>{opt.label}</span>
                        <span className={styles.tierSub}>{opt.sub}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className={styles.field}>
                  <label className={styles.label}>阅读字体与发送键</label>
                  <div className={styles.tierGrid}>
                    {(
                      [
                        { id: 'sans', label: '现代无衬线' },
                        { id: 'serif', label: '书卷衬线' },
                      ] as Array<{ id: ReadingFontFamily; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className={clsx(
                          styles.tierBtn,
                          settings.readingFontFamily === opt.id && styles.tierBtnActive
                        )}
                        onClick={() => settings.updateGeneral({ readingFontFamily: opt.id })}
                      >
                        <span className={styles.tierTitle}>{opt.label}</span>
                      </button>
                    ))}
                    {(
                      [
                        { id: 'enter', label: 'Enter 发送' },
                        { id: 'ctrl_enter', label: 'Ctrl+Enter 发送' },
                      ] as Array<{ id: SendKeyMode; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className={clsx(
                          styles.tierBtn,
                          settings.sendKeyMode === opt.id && styles.tierBtnActive
                        )}
                        onClick={() => settings.updateGeneral({ sendKeyMode: opt.id })}
                      >
                        <span className={styles.tierTitle}>{opt.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className={styles.switchFieldRow}>
                  <span className={styles.switchFieldLabel}>对话引号着色</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.highlightDialogue}
                    className={clsx(
                      styles.toggleSwitch,
                      settings.highlightDialogue && styles.toggleSwitchOn
                    )}
                    onClick={() =>
                      settings.updateGeneral({ highlightDialogue: !settings.highlightDialogue })
                    }
                  >
                    <span className={styles.toggleThumb} />
                  </button>
                </div>

                <div className={styles.field}>
                  <label className={styles.label}>上下文容量</label>
                  <div className={styles.tierGrid}>
                    {CONTEXT_TIERS.map((tier) => {
                      const activeTier =
                        !customContextOpen && settings.defaultMaxContextTokens === tier.tokens
                      return (
                        <button
                          key={tier.tokens}
                          type="button"
                          className={clsx(styles.tierBtn, activeTier && styles.tierBtnActive)}
                          onClick={() => {
                            setCustomContextOpen(false)
                            settings.updateGeneral({ defaultMaxContextTokens: tier.tokens })
                          }}
                        >
                          <span className={styles.tierTitle}>{tier.label}</span>
                          <span className={styles.tierSub}>{tier.approx}</span>
                        </button>
                      )
                    })}
                    <button
                      type="button"
                      className={clsx(
                        styles.tierBtn,
                        (customContextOpen || !contextMatchedTier) && styles.tierBtnActive
                      )}
                      onClick={() => setCustomContextOpen(true)}
                    >
                      <span className={styles.tierTitle}>自定义</span>
                      <span className={styles.tierSub}>
                        {formatApproxChineseChars(settings.defaultMaxContextTokens)}
                      </span>
                    </button>
                  </div>

                  {customContextOpen || !contextMatchedTier ? (
                    <div className={styles.customInputRow}>
                      <input
                        className={styles.input}
                        type="number"
                        min={2048}
                        step={2048}
                        value={settings.defaultMaxContextTokens}
                        onChange={(e) =>
                          settings.updateGeneral({
                            defaultMaxContextTokens: Math.max(2048, Number(e.target.value) || 32768),
                          })
                        }
                      />
                      <span className={styles.metaChip}>
                        {formatApproxChineseChars(settings.defaultMaxContextTokens)}
                      </span>
                    </div>
                  ) : null}
                </div>

                <div className={styles.field}>
                  <label className={styles.label}>单次回复篇幅</label>
                  <div className={styles.tierGrid}>
                    {REPLY_TIERS.map((tier) => {
                      const activeTier =
                        !customReplyOpen && settings.defaultMaxResponseTokens === tier.tokens
                      return (
                        <button
                          key={tier.tokens}
                          type="button"
                          className={clsx(styles.tierBtn, activeTier && styles.tierBtnActive)}
                          onClick={() => {
                            setCustomReplyOpen(false)
                            settings.updateGeneral({ defaultMaxResponseTokens: tier.tokens })
                          }}
                        >
                          <span className={styles.tierTitle}>{tier.label}</span>
                          <span className={styles.tierSub}>{tier.approx}</span>
                        </button>
                      )
                    })}
                    <button
                      type="button"
                      className={clsx(
                        styles.tierBtn,
                        (customReplyOpen || !replyMatchedTier) && styles.tierBtnActive
                      )}
                      onClick={() => setCustomReplyOpen(true)}
                    >
                      <span className={styles.tierTitle}>自定义</span>
                      <span className={styles.tierSub}>
                        {formatApproxChineseChars(settings.defaultMaxResponseTokens)}
                      </span>
                    </button>
                  </div>

                  {customReplyOpen || !replyMatchedTier ? (
                    <div className={styles.customInputRow}>
                      <input
                        className={styles.input}
                        type="number"
                        min={256}
                        step={256}
                        value={settings.defaultMaxResponseTokens}
                        onChange={(e) =>
                          settings.updateGeneral({
                            defaultMaxResponseTokens: Math.max(256, Number(e.target.value) || 2048),
                          })
                        }
                      />
                      <span className={styles.metaChip}>
                        {formatApproxChineseChars(settings.defaultMaxResponseTokens)}
                      </span>
                    </div>
                  ) : null}
                </div>

                <div className={styles.field}>
                  <label className={styles.label}>长对话记忆整理</label>
                  <div className={styles.segmentedRow}>
                    {(['off', 'balanced', 'extended'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        className={clsx(
                          styles.segmentedBtn,
                          settings.contextCompression === mode && styles.segmentedBtnActive
                        )}
                        onClick={() => {
                          if (mode !== 'off' && !requireProFeature('context_compaction')) {
                            setOpen(false)
                            return
                          }
                          settings.updateGeneral({ contextCompression: mode })
                        }}
                      >
                        {mode === 'off' ? '关闭' : mode === 'balanced' ? '均衡' : '长记忆'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className={styles.switchFieldRow}>
                  <span className={styles.switchFieldLabel}>选入角色时自动带入开场白</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.autoInsertGreeting}
                    className={clsx(
                      styles.toggleSwitch,
                      settings.autoInsertGreeting && styles.toggleSwitchOn
                    )}
                    onClick={() =>
                      settings.updateGeneral({ autoInsertGreeting: !settings.autoInsertGreeting })
                    }
                  >
                    <span className={styles.toggleThumb} />
                  </button>
                </div>
              </div>

              <div className={styles.card}>
                <div className={styles.cardTopRow}>
                  <div className={styles.versionBlock}>
                    <div className={styles.sectionTitle}>账号与授权</div>
                    <span className={styles.metaChip}>
                      {accountUser
                        ? `${accountUser.nickname || accountUser.email} · ${isPro ? 'Pro' : '体验版'}`
                        : '未登录'}
                    </span>
                  </div>
                  <button
                    type="button"
                    className={clsx(styles.btn, styles.btnPrimary)}
                    onClick={() => {
                      setOpen(false)
                      openAccountModal()
                    }}
                  >
                    <span>{accountUser ? '管理账号' : '登录 / 激活'}</span>
                  </button>
                </div>
              </div>
            </>
          ) : null}

          {tab === 'update' ? (
            <div className={styles.card}>
              <div className={styles.cardTopRow}>
                <div className={styles.versionBlock}>
                  <div className={styles.sectionTitle}>TavernChat v{CURRENT_APP_VERSION}</div>
                  <span className={styles.metaChip}>
                    {isStaticWeb ? 'Web / PWA' : `Build ${CURRENT_ANDROID_VERSION_CODE}`}
                  </span>
                </div>
                {isStaticWeb ? (
                  <button
                    type="button"
                    className={clsx(styles.btn, styles.btnPrimary)}
                    onClick={() => void handleRefreshStaticWeb()}
                  >
                    <IconRefresh size={14} />
                    <span>刷新最新资源</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className={clsx(styles.btn, styles.btnPrimary)}
                    disabled={checkingUpdate}
                    onClick={async () => {
                      const outcome = await checkForUpdates({ force: true, silent: false })
                      if (outcome.status === 'unconfigured') {
                        showToast('当前为本地构建版', 'info')
                      } else if (outcome.status === 'latest') {
                        showToast(`已是最新版 v${outcome.version}`, 'success')
                      } else if (outcome.status === 'error') {
                        showToast('检查更新失败：' + outcome.message, 'error')
                      } else if (outcome.status === 'update') {
                        setOpen(false)
                      }
                    }}
                  >
                    <IconRefresh size={14} />
                    <span>{checkingUpdate ? '检查中…' : '检查更新'}</span>
                  </button>
                )}
              </div>

              {!isStaticWeb && availableUpdate ? (
                <div className={styles.updateHighlight}>
                  <div className={styles.updateHighlightBody}>
                    <strong>v{availableUpdate.manifest.version} 已就绪</strong>
                    <span className={styles.metaChip}>
                      {availableUpdate.viaMirror ? '加速线路' : '官方发布'}
                    </span>
                  </div>
                  <button
                    type="button"
                    className={clsx(styles.btn, styles.btnPrimary)}
                    onClick={() => {
                      openUpdatePrompt(availableUpdate)
                      setOpen(false)
                    }}
                  >
                    <IconDownload size={14} />
                    <span>立即更新</span>
                  </button>
                </div>
              ) : null}

              {!isStaticWeb && updateError ? (
                <div className={clsx(styles.connBanner, styles.connBannerErr)}>{updateError}</div>
              ) : null}
            </div>
          ) : null}

          {tab === 'data' ? (
            <>
              <div className={styles.card}>
                <div className={styles.cardTopRow}>
                  <div className={styles.sectionTitle}>本地存储</div>
                  {storageHealth?.persisted === true ? (
                    <span className={styles.storageBadgeOk}>持久保护已开启</span>
                  ) : storageHealth?.persisted === false ? (
                    <button
                      type="button"
                      className={styles.inlineActionBtn}
                      disabled={requestingPersist}
                      onClick={() => void handleRequestPersist()}
                    >
                      {requestingPersist ? '申请中…' : '开启持久保护'}
                    </button>
                  ) : null}
                </div>
                <div className={styles.statGrid}>
                  <div className={styles.statTile}>
                    <span className={styles.statValue}>{sessionsCount}</span>
                    <span className={styles.statLabel}>本地对话</span>
                  </div>
                  <div className={styles.statTile}>
                    <span className={styles.statValue}>
                      {totalMessagesCount === null ? '—' : totalMessagesCount}
                    </span>
                    <span className={styles.statLabel}>消息记录</span>
                  </div>
                  <div className={styles.statTile}>
                    <span className={styles.statValue}>{componentsCount}</span>
                    <span className={styles.statLabel}>卡牌与规则</span>
                  </div>
                </div>
                {storageHealth?.usageBytes !== null && storageHealth?.usageBytes !== undefined ? (
                  <div className={styles.storageMetaRow}>
                    <span className={styles.metaChip}>
                      占用 {formatBytes(storageHealth.usageBytes)}
                      {storageHealth.quotaBytes ? ` / ${formatBytes(storageHealth.quotaBytes)}` : ''}
                    </span>
                    <span className={styles.metaChip}>100% 本机存储</span>
                  </div>
                ) : null}
              </div>

              <div className={styles.card}>
                <div className={styles.sectionTitle}>导入本地资产</div>
                <LocalCardDropzone compact />
              </div>

              {iosContext !== 'none' && !iosTipDismissed ? (
                <div className={styles.card}>
                  <div className={styles.cardTopRow}>
                    <div className={styles.sectionTitle}>主屏幕独立模式</div>
                    <button
                      type="button"
                      className={styles.inlineActionBtn}
                      onClick={() => {
                        dismissIosTip()
                        setIosTipDismissed(true)
                      }}
                    >
                      知道了
                    </button>
                  </div>
                  <div className={styles.metaChip}>
                    {iosContext === 'wechat_qq'
                      ? '右上角「…」→ Safari 打开 → 分享 → 添加到主屏幕'
                      : 'Safari 底部「分享」→「添加到主屏幕」'}
                  </div>
                </div>
              ) : null}

              <div className={styles.card}>
                <div className={styles.cardTopRow}>
                  <div className={styles.sectionTitle}>备份与重置</div>
                  <span className={styles.metaChip}>
                    {lastBackupAt
                      ? `上次备份 ${new Date(lastBackupAt).toLocaleDateString()}`
                      : '尚未备份'}
                  </span>
                </div>
                <div className={styles.row}>
                  <button
                    type="button"
                    className={styles.btn}
                    onClick={() => void handleExportBackup()}
                  >
                    <IconDownload size={14} />
                    <span>导出全量 JSON 备份</span>
                  </button>
                  <button
                    type="button"
                    className={clsx(styles.btn, styles.btnDanger)}
                    onClick={async () => {
                      const ok = await confirmDialog({
                        title: '清空全部本地数据？',
                        description: '本机保存的所有角色卡、世界书与对话记录将被永久删除且不可恢复。',
                        confirmLabel: '确认清空',
                        tone: 'danger',
                      })
                      if (ok) void clearAllLocalData()
                    }}
                  >
                    <IconTrash size={14} />
                    <span>清空本地数据</span>
                  </button>
                </div>
              </div>
            </>
          ) : null}
        </div>
      </div>

      {pillMenu
        ? createPortal(
            <div
              className={styles.pillMenuOverlay}
              onClick={() => setPillMenu(null)}
              onContextMenu={(e) => {
                e.preventDefault()
                setPillMenu(null)
              }}
            >
              <div
                className={styles.pillMenuCard}
                style={{ left: `${pillMenu.x}px`, top: `${pillMenu.y}px` }}
                onClick={(e) => e.stopPropagation()}
              >
                <div className={styles.pillMenuTitle}>{pillMenu.provider.name}</div>
                {pillMenu.provider.id !== active.id ? (
                  <button
                    type="button"
                    className={styles.pillMenuItem}
                    onClick={() => {
                      settings.setActiveProvider(pillMenu.provider.id)
                      setPillMenu(null)
                    }}
                  >
                    <IconCheck size={14} />
                    <span>设为当前使用服务</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  className={styles.pillMenuItem}
                  onClick={() => {
                    settings.setActiveProvider(pillMenu.provider.id)
                    setAdvancedOpen(true)
                    setPillMenu(null)
                    window.requestAnimationFrame(() => nameInputRef.current?.focus())
                  }}
                >
                  <IconEdit size={14} />
                  <span>重命名与高级配置</span>
                </button>
                {settings.providers.length > 1 ? (
                  <button
                    type="button"
                    className={clsx(styles.pillMenuItem, styles.pillMenuDanger)}
                    onClick={() => void handleDeleteProvider(pillMenu.provider)}
                  >
                    <IconTrash size={14} />
                    <span>删除此服务</span>
                  </button>
                ) : null}
              </div>
            </div>,
            document.body
          )
        : null}
    </Modal>
  )
}
