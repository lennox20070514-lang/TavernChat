import { Command } from 'cmdk'
import { useEffect, useMemo } from 'react'
import { STUDIO_PALETTES, useSettings, type StudioPalette } from '../../services/settings.ts'
import { useAccountStore } from '../../services/account.ts'
import { useAppStore } from '../../services/store.ts'
import {
  IconDevices,
  IconDownload,
  IconEye,
  IconGlobe,
  IconLayers,
  IconPlus,
  IconSearch,
  IconSettings,
  IconSparkles,
  IconUser,
} from './icons.tsx'
import { saveFileBlob } from '../../utils/fileSave.ts'
import styles from './CommandPalette.module.css'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export const CommandPalette = ({ open, onOpenChange }: Props) => {
  const sessions = useAppStore((s) => s.sessions)
  const components = useAppStore((s) => s.components)
  const createSession = useAppStore((s) => s.createSession)
  const selectSession = useAppStore((s) => s.selectSession)
  const setMarketOpen = useAppStore((s) => s.setMarketOpen)
  const openLibrary = useAppStore((s) => s.openLibrary)
  const setMountDrawerOpen = useAppStore((s) => s.setMountDrawerOpen)
  const setPromptPreviewOpen = useAppStore((s) => s.setPromptPreviewOpen)
  const setLanConnectOpen = useAppStore((s) => s.setLanConnectOpen)
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen)
  const toggleMountComponent = useAppStore((s) => s.toggleMountComponent)
  const exportSessionMarkdown = useAppStore((s) => s.exportSessionMarkdown)
  const exportSessionJsonl = useAppStore((s) => s.exportSessionJsonl)
  const showToast = useAppStore((s) => s.showToast)

  const openAccountModal = useAccountStore((s) => s.openAccountModal)
  const theme = useSettings((s) => s.theme)
  const palette = useSettings((s) => s.palette)
  const readingFontFamily = useSettings((s) => s.readingFontFamily)
  const setTheme = useSettings((s) => s.setTheme)
  const setPalette = useSettings((s) => s.setPalette)
  const updateGeneral = useSettings((s) => s.updateGeneral)

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        onOpenChange(!open)
      } else if (e.key === 'Escape' && open) {
        e.preventDefault()
        onOpenChange(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onOpenChange])

  const recentSessions = useMemo(
    () => [...sessions].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 8),
    [sessions]
  )

  const searchableCards = useMemo(
    () => components.filter((c) => c.kind !== 'persona').slice(0, 16),
    [components]
  )

  if (!open) return null

  const run = (fn: () => void) => {
    onOpenChange(false)
    fn()
  }

  return (
    <div
      className={styles.overlay}
      role="dialog"
      aria-modal="true"
      aria-label="快捷指令面板"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onOpenChange(false)
      }}
    >
      <Command className={styles.dialog} label="快捷指令与全局检索">
        <div className={styles.inputRow}>
          <IconSearch size={16} className={styles.searchIcon} />
          <Command.Input
            autoFocus
            className={styles.input}
            placeholder="搜索对话、卡牌或指令…"
          />
          <kbd className={styles.kbd}>ESC</kbd>
        </div>

        <Command.List className={styles.list}>
          <Command.Empty className={styles.empty}>没有找到匹配的指令或卡牌</Command.Empty>

          <Command.Group heading="常用操作" className={styles.group}>
            <Command.Item
              value="新建对话 new chat"
              className={styles.item}
              onSelect={() => run(() => void createSession())}
            >
              <IconPlus size={15} />
              <span>新建对话</span>
            </Command.Item>
            <Command.Item
              value="打开卡牌市场 market explore"
              className={styles.item}
              onSelect={() => run(() => setMarketOpen(true))}
            >
              <IconGlobe size={15} />
              <span>打开卡牌市场</span>
            </Command.Item>
            <Command.Item
              value="打开卡牌库 导入本地角色卡 library import"
              className={styles.item}
              onSelect={() => run(() => openLibrary('all'))}
            >
              <IconLayers size={15} />
              <span>打开卡牌库</span>
            </Command.Item>
            <Command.Item
              value="查看 Prompt 装配与 Token 分布 preview"
              className={styles.item}
              onSelect={() => run(() => setPromptPreviewOpen(true))}
            >
              <IconEye size={15} />
              <span>查看 Prompt 预览</span>
            </Command.Item>
            <Command.Item
              value="右侧组件挂载抽屉 mount drawer"
              className={styles.item}
              onSelect={() => run(() => setMountDrawerOpen(true))}
            >
              <IconSparkles size={15} />
              <span>展开组件面板</span>
            </Command.Item>
            <Command.Item
              value="多设备局域网同步 lan sync"
              className={styles.item}
              onSelect={() => run(() => setLanConnectOpen(true))}
            >
              <IconDevices size={15} />
              <span>多设备同步</span>
            </Command.Item>
            <Command.Item
              value="导出对话 markdown story export"
              className={styles.item}
              onSelect={() =>
                run(() => {
                  void exportSessionMarkdown().then(async (res) => {
                    if (!res) return
                    const blob = new Blob([res.content], { type: 'text/markdown;charset=utf-8' })
                    const saved = await saveFileBlob(blob, res.fileName)
                    if (saved !== 'cancelled') showToast('已导出 Markdown 故事稿', 'success')
                  })
                })
              }
            >
              <IconDownload size={15} />
              <span>导出当前对话为 Markdown</span>
            </Command.Item>
            <Command.Item
              value="导出对话 jsonl sillytavern export"
              className={styles.item}
              onSelect={() =>
                run(() => {
                  void exportSessionJsonl().then(async (res) => {
                    if (!res) return
                    const blob = new Blob([res.content], {
                      type: 'application/x-ndjson;charset=utf-8',
                    })
                    const saved = await saveFileBlob(blob, res.fileName)
                    if (saved !== 'cancelled') showToast('已导出酒馆 JSONL', 'success')
                  })
                })
              }
            >
              <IconDownload size={15} />
              <span>导出当前对话为酒馆 JSONL</span>
            </Command.Item>
            <Command.Item
              value="账号与 Pro 权益 account"
              className={styles.item}
              onSelect={() => run(() => openAccountModal())}
            >
              <IconUser size={15} />
              <span>账号管理</span>
            </Command.Item>
            <Command.Item
              value="系统设置 模型接口 settings"
              className={styles.item}
              onSelect={() => run(() => setSettingsOpen(true))}
            >
              <IconSettings size={15} />
              <span>设置</span>
            </Command.Item>
          </Command.Group>

          <Command.Group heading="外观" className={styles.group}>
            <Command.Item
              value="切换书卷衬线 无衬线阅读字体 font serif sans"
              className={styles.item}
              onSelect={() =>
                run(() => {
                  const next = readingFontFamily === 'serif' ? 'sans' : 'serif'
                  updateGeneral({ readingFontFamily: next })
                  showToast(`已切换为${next === 'serif' ? '书卷衬线' : '现代无衬线'}阅读字体`, 'info')
                })
              }
            >
              <span className={styles.dotPreview} style={{ background: 'var(--accent)' }} />
              <span>切换阅读字体</span>
              <span className={styles.badge}>{readingFontFamily === 'serif' ? '衬线' : '无衬线'}</span>
            </Command.Item>
            <Command.Item
              value="切换浅色深色模式 toggle dark light theme"
              className={styles.item}
              onSelect={() =>
                run(() => {
                  const isDark =
                    theme === 'dark' ||
                    (theme === 'system' &&
                      window.matchMedia?.('(prefers-color-scheme: dark)').matches)
                  const next = isDark ? 'light' : 'dark'
                  setTheme(next)
                  showToast(`已切换为${next === 'dark' ? '深色' : '浅色'}模式`, 'info')
                })
              }
            >
              <span className={styles.dotPreview} style={{ background: 'var(--text-primary)' }} />
              <span>切换浅色 / 深色模式</span>
            </Command.Item>
            {STUDIO_PALETTES.map((p) => (
              <Command.Item
                key={p.id}
                value={`色板 主题 palette ${p.id} ${p.label}`}
                className={styles.item}
                onSelect={() =>
                  run(() => {
                    setPalette(p.id as StudioPalette)
                    showToast(`已切换「${p.label}」主题色板`, 'info')
                  })
                }
              >
                <span className={styles.dotPreview} style={{ background: p.swatch }} />
                <span>切换色板：{p.label}</span>
                {palette === p.id ? <span className={styles.badge}>当前</span> : null}
              </Command.Item>
            ))}
          </Command.Group>

          {recentSessions.length > 0 ? (
            <Command.Group heading="快速切换对话" className={styles.group}>
              {recentSessions.map((s) => (
                <Command.Item
                  key={s.id}
                  value={`对话 session ${s.title}`}
                  className={styles.item}
                  onSelect={() => run(() => void selectSession(s.id))}
                >
                  <span className={styles.itemTitle}>{s.title}</span>
                  <span className={styles.badge}>{s.mounts.filter((m) => m.enabled).length} 卡</span>
                </Command.Item>
              ))}
            </Command.Group>
          ) : null}

          {searchableCards.length > 0 ? (
            <Command.Group heading="卡牌库 · 回车挂载" className={styles.group}>
              {searchableCards.map((c) => (
                <Command.Item
                  key={c.id}
                  value={`卡牌 card ${c.name} ${c.tags.join(' ')}`}
                  className={styles.item}
                  onSelect={() =>
                    run(() => {
                      void toggleMountComponent(c.id)
                      showToast(`已切换「${c.name}」的挂载状态`, 'info')
                    })
                  }
                >
                  <span className={styles.itemTitle}>{c.name}</span>
                  <span className={styles.badge}>
                    {c.kind === 'character' ? '角色' : c.kind === 'world' ? '世界书' : '规则'}
                  </span>
                </Command.Item>
              ))}
            </Command.Group>
          ) : null}
        </Command.List>
      </Command>
    </div>
  )
}
