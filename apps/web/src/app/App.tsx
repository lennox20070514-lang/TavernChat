import { App as CapacitorApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import clsx from 'clsx'
import { useEffect, useState } from 'react'
import { Toaster } from 'sonner'
import { AccountGateScreen, AccountModal } from '../components/account/AccountModal.tsx'
import { CommandPalette } from '../components/base/CommandPalette.tsx'
import { ConfirmDialog, useConfirmStore } from '../components/base/ConfirmDialog.tsx'
import { ChatWorkspace } from '../components/chat/ChatWorkspace.tsx'
import { LibraryModal } from '../components/library/LibraryModal.tsx'
import { MarketModal } from '../components/market/MarketModal.tsx'
import { LanConnectModal } from '../components/settings/LanConnectModal.tsx'
import { SettingsModal } from '../components/settings/SettingsModal.tsx'
import { UpdatePromptModal } from '../components/settings/UpdatePromptModal.tsx'
import { MobileSider, Sider } from '../components/sider/Sider.tsx'
import { ActiveStageBar } from '../components/stage/ActiveStageBar.tsx'
import { MountDrawer } from '../components/stage/MountDrawer.tsx'
import { PromptPreviewModal } from '../components/stage/PromptPreviewModal.tsx'
import { useAccountStore } from '../services/account.ts'
import { isAppHardLocked } from '../services/entitlements.ts'
import { applyThemeToDom, useSettings } from '../services/settings.ts'
import { useAppStore } from '../services/store.ts'
import { useSyncStore } from '../services/sync.ts'
import { useUpdaterStore } from '../services/updater.ts'
import styles from './App.module.css'

function useIsMobile(): boolean {
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== 'undefined' && window.innerWidth < 820
  )
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 819px)')
    const onChange = () => setIsMobile(mq.matches)
    onChange()
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  return isMobile
}

export const App = () => {
  const isMobile = useIsMobile()
  const [commandOpen, setCommandOpen] = useState(false)
  const theme = useSettings((s) => s.theme)
  const palette = useSettings((s) => s.palette)
  const siderCollapsed = useSettings((s) => s.siderCollapsed) && !isMobile
  const ready = useAppStore((s) => s.ready)
  const init = useAppStore((s) => s.init)
  const accountInitialized = useAccountStore((s) => s.initialized)
  const accountUser = useAccountStore((s) => s.user)
  const isPro = useAccountStore((s) => s.isPro)
  const initAccount = useAccountStore((s) => s.initAccount)

  useEffect(() => {
    applyThemeToDom(theme, palette)
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onSystemChange = () => {
      const cur = useSettings.getState()
      if (cur.theme === 'system') applyThemeToDom('system', cur.palette)
    }
    mq.addEventListener('change', onSystemChange)
    return () => mq.removeEventListener('change', onSystemChange)
  }, [theme, palette])

  useEffect(() => {
    void init()
    void initAccount()
  }, [init, initAccount])

  // 初始化多设备局域网同步检测（如从电脑浏览器访问手机端网址，或本机已有运行中的主机）
  useEffect(() => {
    if (!ready) return
    void useSyncStore.getState().initSyncSession()
  }, [ready])

  // 首次进入 TavernChat 且尚未登录时，温和弹出一次登录引导（用户可一键跳过先免费体验，之后不再打扰）
  useEffect(() => {
    if (!ready || !accountInitialized || accountUser || isAppHardLocked(isPro)) return
    const promptKey = 'tavernchat.auth.firstVisitPrompted.v1'
    try {
      if (localStorage.getItem(promptKey) === '1') return
      localStorage.setItem(promptKey, '1')
    } catch {
      return
    }
    const timer = window.setTimeout(() => {
      const state = useAccountStore.getState()
      if (!state.user && !state.modalOpen) {
        state.openAccountModal()
      }
    }, 450)
    return () => window.clearTimeout(timer)
  }, [ready, accountInitialized, accountUser, isPro])

  // 全局快捷键：Ctrl/Cmd + \ 一键切换沉浸专注模式（收起/恢复双侧栏）
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === '\\') {
        e.preventDefault()
        const settings = useSettings.getState()
        const app = useAppStore.getState()
        const enteringFocus = !settings.siderCollapsed || app.mountDrawerOpen
        settings.setSiderCollapsed(enteringFocus)
        if (enteringFocus) app.setMountDrawerOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  // 安卓端启动后静默检查一次应用更新（每 12 小时节流，未配置更新地址时直接跳过）
  useEffect(() => {
    if (!ready || Capacitor.getPlatform() !== 'android') return
    const timer = window.setTimeout(() => {
      void useUpdaterStore.getState().checkForUpdates({ silent: true })
    }, 2500)
    return () => window.clearTimeout(timer)
  }, [ready])

  // 安卓 Capacitor 硬件返回键优雅逐层关闭面板
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    let cleanup: (() => void) | null = null
    void CapacitorApp.addListener('backButton', () => {
      const confirm = useConfirmStore.getState()
      if (confirm.active) return confirm.settle(false)
      const account = useAccountStore.getState()
      if (account.modalOpen) return account.closeAccountModal()
      const updater = useUpdaterStore.getState()
      if (updater.promptOpen) return updater.closePrompt()
      const s = useAppStore.getState()
      if (s.promptPreviewOpen) return s.setPromptPreviewOpen(false)
      if (s.marketOpen) return s.setMarketOpen(false)
      if (s.lanConnectOpen) return s.setLanConnectOpen(false)
      if (s.settingsOpen) return s.setSettingsOpen(false)
      if (s.libraryOpen) return s.closeLibrary()
      if (s.chatSearchOpen) return s.setChatSearchOpen(false)
      if (s.mountDrawerOpen) return s.setMountDrawerOpen(false)
      if (s.mobileSiderOpen) return s.setMobileSiderOpen(false)
      void CapacitorApp.minimizeApp()
    }).then((h) => {
      cleanup = () => void h.remove()
    })
    return () => cleanup?.()
  }, [])

  if (!ready || !accountInitialized) {
    return <div className={styles.loading}>正在初始化 TavernChat 本地空间…</div>
  }

  const sonnerTheme = theme === 'system' ? 'system' : theme

  if (isAppHardLocked(isPro)) {
    return (
      <>
        <AccountGateScreen />
        <SettingsModal />
        <ConfirmDialog />
        <Toaster position="top-center" theme={sonnerTheme} richColors closeButton />
      </>
    )
  }

  return (
    <div className={styles.frame}>
      {isMobile ? (
        <MobileSider />
      ) : (
        <div
          className={clsx(styles.siderShell, siderCollapsed && styles.siderShellCollapsed)}
          aria-hidden={siderCollapsed}
        >
          <Sider />
        </div>
      )}
      <div className={styles.main}>
        <ActiveStageBar isMobile={isMobile} onOpenCommand={() => setCommandOpen(true)} />
        <div className={styles.body}>
          <ChatWorkspace />
          <MountDrawer isMobile={isMobile} />
        </div>
      </div>

      <CommandPalette open={commandOpen} onOpenChange={setCommandOpen} />
      <AccountModal />
      <LibraryModal />
      <MarketModal />
      <LanConnectModal />
      <SettingsModal />
      <UpdatePromptModal />
      <PromptPreviewModal />
      <ConfirmDialog />
      <Toaster position="top-center" theme={sonnerTheme} richColors closeButton />
    </div>
  )
}
