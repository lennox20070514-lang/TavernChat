import NumberFlow from '@number-flow/react'
import clsx from 'clsx'
import { useMemo } from 'react'
import { useSettings } from '../../services/settings.ts'
import { useAppStore } from '../../services/store.ts'
import {
  IconMenu,
  IconPanelRight,
  IconSearch,
  IconSidebar,
} from '../base/icons.tsx'
import styles from './ActiveStageBar.module.css'

/**
 * 编辑室极简顶栏（参考 LLM Studio 顶部 Telemetry Meter + 快捷指令触发器）：
 * - 左侧会话标题使用衬线排版；
 * - 右侧集成实时上下文 Token 仪表盘（点击可预览完整 Prompt 装配）、⌘K 快捷指令、对话内搜索与右侧组件抽屉。
 */
export const ActiveStageBar = ({
  isMobile,
  onOpenCommand,
}: {
  isMobile: boolean
  onOpenCommand?: () => void
}) => {
  const siderCollapsed = useSettings((s) => s.siderCollapsed)
  const setSiderCollapsed = useSettings((s) => s.setSiderCollapsed)
  const defaultMaxContextTokens = useSettings((s) => s.defaultMaxContextTokens)

  const sessions = useAppStore((s) => s.sessions)
  const components = useAppStore((s) => s.components)
  const messagesBySession = useAppStore((s) => s.messagesBySession)
  const activeSessionId = useAppStore((s) => s.activeSessionId)
  const mountDrawerOpen = useAppStore((s) => s.mountDrawerOpen)
  const setMountDrawerOpen = useAppStore((s) => s.setMountDrawerOpen)
  const chatSearchOpen = useAppStore((s) => s.chatSearchOpen)
  const setChatSearchOpen = useAppStore((s) => s.setChatSearchOpen)
  const setPromptPreviewOpen = useAppStore((s) => s.setPromptPreviewOpen)
  const previewCurrentPrompt = useAppStore((s) => s.previewCurrentPrompt)
  const setMobileSiderOpen = useAppStore((s) => s.setMobileSiderOpen)

  const session = sessions.find((s) => s.id === activeSessionId)
  const sessionMsgs = activeSessionId ? messagesBySession[activeSessionId] : undefined
  const activeCount = session?.mounts.filter((m) => m.enabled).length ?? 0
  const activeCharNames = (session?.mounts ?? [])
    .filter((m) => m.enabled && m.componentId !== session?.userCharacterId)
    .map((m) => components.find((c) => c.id === m.componentId && c.kind === 'character')?.name)
    .filter((n): n is string => Boolean(n))
  const displayTitle =
    activeCharNames.length >= 2 && session?.title === activeCharNames[0]
      ? `群聊（${activeCharNames.length} 人）· ${activeCharNames.slice(0, 2).join('、')}`
      : session?.title || 'TavernChat'

  const contextStats = useMemo(() => {
    const assembled = previewCurrentPrompt()
    const tokens = assembled?.totalTokens ?? 0
    const maxTokens = assembled?.maxContextTokens ?? defaultMaxContextTokens ?? 32768
    const ratio = maxTokens > 0 ? Math.min(1, tokens / maxTokens) : 0
    return { tokens, maxTokens, ratio }
  }, [previewCurrentPrompt, session, components, sessionMsgs, defaultMaxContextTokens])

  const meterTone =
    contextStats.ratio >= 0.88 ? 'hot' : contextStats.ratio >= 0.68 ? 'warm' : 'normal'

  return (
    <header className={styles.bar}>
      <div className={styles.left}>
        {isMobile ? (
          <button
            type="button"
            className={styles.iconBtn}
            aria-label="打开侧边栏"
            onClick={() => setMobileSiderOpen(true)}
          >
            <IconMenu />
          </button>
        ) : siderCollapsed ? (
          <button
            type="button"
            className={styles.iconBtn}
            title="展开左侧对话栏"
            onClick={() => setSiderCollapsed(false)}
          >
            <IconSidebar />
          </button>
        ) : null}

        <span className={styles.title}>{displayTitle}</span>
      </div>

      <div className={styles.right}>
        <button
          type="button"
          className={clsx(
            styles.meterPill,
            meterTone === 'warm' && styles.meterWarm,
            meterTone === 'hot' && styles.meterHot
          )}
          title={`当前上下文占用 ${contextStats.tokens.toLocaleString()} / ${contextStats.maxTokens.toLocaleString()} tokens，点击预览装配详情`}
          onClick={() => setPromptPreviewOpen(true)}
        >
          <span className={styles.meterTrack} aria-hidden="true">
            <span
              className={styles.meterFill}
              style={{ width: `${Math.max(4, Math.round(contextStats.ratio * 100))}%` }}
            />
          </span>
          <span className={styles.meterValue}>
            <NumberFlow value={contextStats.tokens} />
            <span className={styles.meterUnit}> tok</span>
          </span>
        </button>

        {onOpenCommand ? (
          <button
            type="button"
            className={styles.cmdBtn}
            title="快捷指令与全局检索 (Ctrl+K)"
            aria-label="打开快捷指令面板"
            onClick={onOpenCommand}
          >
            <IconSearch size={13} />
            <kbd className={styles.cmdKbd}>⌘K</kbd>
          </button>
        ) : null}

        <button
          type="button"
          className={clsx(styles.iconBtn, chatSearchOpen && styles.iconBtnActive)}
          title="在对话中搜索 (Ctrl+F)"
          aria-label="在对话中搜索"
          onClick={() => setChatSearchOpen(!chatSearchOpen)}
        >
          <IconSearch size={15} />
        </button>

        <button
          type="button"
          className={clsx(styles.drawerBtn, mountDrawerOpen && styles.drawerBtnActive)}
          title={mountDrawerOpen ? '折叠右侧组件栏' : '展开右侧组件栏（选入 / 移除 / 分类管理）'}
          aria-expanded={mountDrawerOpen}
          onClick={() => setMountDrawerOpen(!mountDrawerOpen)}
        >
          <IconPanelRight size={15} />
          <span>组件</span>
          {activeCount > 0 ? <span className={styles.countBadge}>{activeCount}</span> : null}
        </button>
      </div>
    </header>
  )
}
