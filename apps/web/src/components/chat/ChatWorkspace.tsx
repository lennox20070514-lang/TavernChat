import clsx from 'clsx'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  applyRegexScripts,
  BUILTIN_SELF_CHARACTER_ID,
  resolveGroupChatConfig,
  type CharacterComponent,
  type ChatMessage,
  type RegexScript,
  type RuleComponent,
} from '@tavern-chat/core'
import {
  dismissIosTip,
  getIosInstallContext,
  isIosTipDismissed,
} from '../../app/pwaInstall.ts'
import { getActiveProvider, useSettings } from '../../services/settings.ts'
import {
  getMessageSiblings,
  resolveActivePath,
  useAppStore,
} from '../../services/store.ts'
import {
  IconArrowDown,
  IconBranch,
  IconCheck,
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconChevronUp,
  IconClose,
  IconCopy,
  IconEdit,
  IconGlobe,
  IconLayers,
  IconRefresh,
  IconSearch,
  IconSend,
  IconSettings,
  IconStop,
  IconTrash,
  IconUpload,
} from '../base/icons.tsx'
import { HighlightText, MarkdownText } from './MarkdownText.tsx'
import { copyTextToClipboard } from '../../utils/clipboard.ts'
import styles from './ChatWorkspace.module.css'

export const ChatWorkspace = () => {
  const sessions = useAppStore((s) => s.sessions)
  const activeSessionId = useAppStore((s) => s.activeSessionId)
  const components = useAppStore((s) => s.components)
  const messagesBySession = useAppStore((s) => s.messagesBySession)
  const streamingBySession = useAppStore((s) => s.streamingBySession)
  const activeGroupRoundBySession = useAppStore((s) => s.activeGroupRoundBySession)
  const compactingBySession = useAppStore((s) => s.compactingBySession)

  const sendMessage = useAppStore((s) => s.sendMessage)
  const triggerGroupRound = useAppStore((s) => s.triggerGroupRound)
  const stopStreaming = useAppStore((s) => s.stopStreaming)
  const regenerateMessage = useAppStore((s) => s.regenerateMessage)
  const continueLastMessage = useAppStore((s) => s.continueLastMessage)
  const updateGroupConfig = useAppStore((s) => s.updateGroupConfig)
  const editMessage = useAppStore((s) => s.editMessage)
  const editAndRegenerateUserMessage = useAppStore((s) => s.editAndRegenerateUserMessage)
  const deleteMessage = useAppStore((s) => s.deleteMessage)
  const switchMessageBranch = useAppStore((s) => s.switchMessageBranch)
  const forkSessionFromMessage = useAppStore((s) => s.forkSessionFromMessage)
  const setPromptPreviewOpen = useAppStore((s) => s.setPromptPreviewOpen)
  const setMountDrawerOpen = useAppStore((s) => s.setMountDrawerOpen)
  const chatSearchOpen = useAppStore((s) => s.chatSearchOpen)
  const setChatSearchOpen = useAppStore((s) => s.setChatSearchOpen)
  const searchQuery = useAppStore((s) => s.chatSearchQuery)
  const setSearchQuery = useAppStore((s) => s.setChatSearchQuery)
  const setMarketOpen = useAppStore((s) => s.setMarketOpen)
  const openLibrary = useAppStore((s) => s.openLibrary)
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen)
  const toggleMountComponent = useAppStore((s) => s.toggleMountComponent)
  const insertCharacterGreeting = useAppStore((s) => s.insertCharacterGreeting)
  const importFiles = useAppStore((s) => s.importFiles)
  const showToast = useAppStore((s) => s.showToast)

  const settings = useSettings()
  const activeProvider = getActiveProvider(settings)

  const [draft, setDraft] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingText, setEditingText] = useState('')
  const [modelPopOpen, setModelPopOpen] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [searchMatchCursor, setSearchMatchCursor] = useState(0)
  const [iosBannerHidden, setIosBannerHidden] = useState(() => isIosTipDismissed())
  const iosInstallContext = getIosInstallContext()
  const [autoCountdown, setAutoCountdown] = useState<number | null>(null)
  const [showScrollBottom, setShowScrollBottom] = useState(false)

  const scrollRef = useRef<HTMLDivElement>(null)
  const isNearBottomRef = useRef(true)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const modelPopRef = useRef<HTMLDivElement>(null)
  const msgNodeRefs = useRef<Map<string, HTMLDivElement>>(new Map())

  const session = sessions.find((s) => s.id === activeSessionId)
  const allMessages = useMemo(
    () => (activeSessionId ? (messagesBySession[activeSessionId] ?? []) : []),
    [activeSessionId, messagesBySession]
  )
  const activePath = useMemo(
    () => (session ? resolveActivePath(allMessages, session.activeLeafId) : []),
    [allMessages, session]
  )

  const streaming = activeSessionId ? Boolean(streamingBySession[activeSessionId]) : false
  const groupRoundActive = activeSessionId
    ? Boolean(activeGroupRoundBySession[activeSessionId])
    : false
  const isBusy = streaming || groupRoundActive
  const compacting = activeSessionId ? compactingBySession[activeSessionId] : undefined

  const activeChars = useMemo(() => {
    if (!session) return []
    const map = new Map(components.map((c) => [c.id, c]))
    return session.mounts
      .filter((m) => m.enabled && m.kind === 'character' && m.componentId !== session.userCharacterId)
      .sort((a, b) => a.order - b.order)
      .map((m) => map.get(m.componentId))
      .filter((c): c is CharacterComponent => Boolean(c && c.kind === 'character'))
  }, [session, components])

  const charMountMap = useMemo(
    () => new Map((session?.mounts ?? []).map((m) => [m.componentId, m])),
    [session?.mounts]
  )
  const groupCfg = useMemo(
    () => (session ? resolveGroupChatConfig(session) : undefined),
    [session]
  )
  const visibleGroupChars = useMemo(
    () =>
      groupCfg?.hideMuted
        ? activeChars.filter((c) => !charMountMap.get(c.id)?.muted)
        : activeChars,
    [activeChars, charMountMap, groupCfg?.hideMuted]
  )

  const povCharacter = useMemo(() => {
    if (!session?.userCharacterId) return undefined
    const found = components.find(
      (c) => c.id === session.userCharacterId && c.kind === 'character'
    )
    return found as CharacterComponent | undefined
  }, [session?.userCharacterId, components])

  const quickStartChars = useMemo(() => {
    const mountedIds = new Set(activeChars.map((c) => c.id))
    return components
      .filter(
        (c): c is CharacterComponent =>
          c.kind === 'character' &&
          c.id !== BUILTIN_SELF_CHARACTER_ID &&
          c.id !== session?.userCharacterId
      )
      .sort((a, b) => {
        const am = mountedIds.has(a.id) ? 1 : 0
        const bm = mountedIds.has(b.id) ? 1 : 0
        if (am !== bm) return bm - am
        return b.updatedAt - a.updatedAt
      })
      .slice(0, 4)
  }, [components, activeChars, session?.userCharacterId])

  const needsApiKey = activeProvider.format !== 'ollama' && !activeProvider.apiKey.trim()

  const handleQuickStartChar = async (char: CharacterComponent) => {
    const alreadyMounted = activeChars.some((c) => c.id === char.id)
    if (!alreadyMounted) {
      await toggleMountComponent(char.id)
    } else {
      const hasGreeting =
        char.payload.firstMessage.trim().length > 0 ||
        char.payload.alternateGreetings.some((g) => g.trim().length > 0)
      if (hasGreeting) {
        await insertCharacterGreeting(char.id)
      }
    }
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  // 收集当前会话所有已挂载角色/规则的 display_only 正则脚本（兼容酒馆卡片美化与标签清理）
  const displayRegexScripts = useMemo<RegexScript[]>(() => {
    if (!session) return []
    const byId = new Map(components.map((c) => [c.id, c]))
    const list: RegexScript[] = []
    for (const m of session.mounts) {
      if (!m.enabled) continue
      const comp = byId.get(m.componentId)
      if (!comp) continue
      if (comp.kind === 'character') {
        const scripts = (comp as CharacterComponent).payload.regexScripts
        if (scripts?.length) list.push(...scripts)
      } else if (comp.kind === 'rule') {
        const scripts = (comp as RuleComponent).payload.regexScripts
        if (scripts?.length) list.push(...scripts)
      }
    }
    return list
  }, [session, components])

  // 按会话独立暂存未发送草稿，切换对话绝不丢字
  useEffect(() => {
    if (!activeSessionId) return
    try {
      const saved = sessionStorage.getItem(`tavernchat.draft.${activeSessionId}`) ?? ''
      setDraft(saved)
    } catch {
      setDraft('')
    }
    isNearBottomRef.current = true
    setShowScrollBottom(false)
  }, [activeSessionId])

  const updateDraft = (val: string) => {
    setDraft(val)
    if (!activeSessionId) return
    try {
      if (val) sessionStorage.setItem(`tavernchat.draft.${activeSessionId}`, val)
      else sessionStorage.removeItem(`tavernchat.draft.${activeSessionId}`)
    } catch {
      // ignore
    }
  }

  const canAutoContinue = Boolean(
    session &&
      activeChars.length >= 2 &&
      groupCfg?.autoMode &&
      !isBusy &&
      !compacting &&
      activePath.length > 0 &&
      !draft.trim() &&
      session.multiCharMode !== 'manual' &&
      session.multiCharMode !== 'narrator' &&
      activeChars.some((c) => !charMountMap.get(c.id)?.muted)
  )

  useEffect(() => {
    if (!canAutoContinue || !groupCfg) {
      setAutoCountdown(null)
      return
    }
    const totalSec = Math.max(2, groupCfg.autoModeDelaySec || 4)
    setAutoCountdown(totalSec)
    const timer = window.setInterval(() => {
      setAutoCountdown((prev) => {
        if (prev === null) return null
        if (prev <= 1) {
          window.clearInterval(timer)
          void triggerGroupRound({ isAutoContinuation: true })
          return null
        }
        return prev - 1
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [
    canAutoContinue,
    groupCfg?.autoModeDelaySec,
    activePath.length,
    session?.id,
    triggerGroupRound,
  ])

  const normalizedQuery = chatSearchOpen ? searchQuery.trim().toLowerCase() : ''
  const matchedMessageIds = useMemo(() => {
    if (!normalizedQuery) return []
    return activePath
      .filter((m) => {
        const hay = `${m.speakerName ?? ''}\n${m.content}\n${m.reasoning ?? ''}`.toLowerCase()
        return hay.includes(normalizedQuery)
      })
      .map((m) => m.id)
  }, [activePath, normalizedQuery])

  const activeMatchMessageId =
    matchedMessageIds.length > 0
      ? matchedMessageIds[searchMatchCursor % matchedMessageIds.length]
      : null

  // 打开搜索框时自动聚焦
  useEffect(() => {
    if (chatSearchOpen) {
      setSearchMatchCursor(0)
      requestAnimationFrame(() => searchInputRef.current?.focus())
    } else {
      setSearchMatchCursor(0)
    }
  }, [chatSearchOpen, activeSessionId])

  // Ctrl/Cmd + F 呼出对话内搜索
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        const state = useAppStore.getState()
        if (state.libraryOpen || state.settingsOpen || state.promptPreviewOpen) return
        e.preventDefault()
        setChatSearchOpen(true)
        requestAnimationFrame(() => {
          searchInputRef.current?.focus()
          searchInputRef.current?.select()
        })
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [setChatSearchOpen])

  // 滚动定位到当前高亮命中的消息
  useEffect(() => {
    if (!activeMatchMessageId) return
    const node = msgNodeRefs.current.get(activeMatchMessageId)
    node?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [activeMatchMessageId, searchMatchCursor])

  const stepSearchMatch = (delta: number) => {
    if (matchedMessageIds.length === 0) return
    setSearchMatchCursor(
      (prev) => (prev + delta + matchedMessageIds.length) % matchedMessageIds.length
    )
  }

  const handleScroll = () => {
    const el = scrollRef.current
    if (!el) return
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
    const near = distFromBottom < 120
    isNearBottomRef.current = near
    setShowScrollBottom(distFromBottom > 180)
  }

  const scrollToBottom = (smooth = true) => {
    const el = scrollRef.current
    if (!el) return
    isNearBottomRef.current = true
    setShowScrollBottom(false)
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' })
  }

  useEffect(() => {
    if (chatSearchOpen && normalizedQuery) return
    if (scrollRef.current && isNearBottomRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [activePath.length, activePath.at(-1)?.content.length, streaming, chatSearchOpen, normalizedQuery])

  // 自动调节输入框高度
  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`
  }, [draft])

  // 点击外部或按 Esc 自动收起内联模型切换浮层
  useEffect(() => {
    if (!modelPopOpen) return
    const onPointerDown = (e: PointerEvent) => {
      if (modelPopRef.current && !modelPopRef.current.contains(e.target as Node)) {
        setModelPopOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModelPopOpen(false)
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [modelPopOpen])

  const handleSend = () => {
    if (isBusy) {
      stopStreaming()
      return
    }
    const text = draft.trim()
    // 允许空白输入时若已有消息也直接驱动下一轮互动
    if (!text && activePath.length === 0) return
    updateDraft('')
    isNearBottomRef.current = true
    void sendMessage(text)
  }

  const handleCopy = async (content: string) => {
    const ok = await copyTextToClipboard(content)
    showToast(ok ? '已复制到剪贴板' : '复制失败', ok ? 'success' : 'error')
  }

  const renderMessage = (msg: ChatMessage, idx: number) => {
    const isUser = msg.role === 'user'
    const siblings = getMessageSiblings(allMessages, msg)
    const sibIndex = siblings.findIndex((s) => s.id === msg.id)
    const isEditing = editingId === msg.id
    const isLast = idx === activePath.length - 1
    const isActiveMatch = activeMatchMessageId === msg.id
    const hl = chatSearchOpen ? searchQuery.trim() : undefined

    return (
      <div
        key={msg.id}
        ref={(el) => {
          if (el) msgNodeRefs.current.set(msg.id, el)
          else msgNodeRefs.current.delete(msg.id)
        }}
        className={clsx(styles.msgRow, isUser && styles.msgRowUser, isActiveMatch && styles.msgRowHit)}
      >
        {!isUser ? (() => {
          const matchedChar =
            (msg.speakerId
              ? components.find((c) => c.id === msg.speakerId && c.kind === 'character')
              : undefined) ??
            (msg.speakerName
              ? components.find((c) => c.kind === 'character' && c.name === msg.speakerName)
              : undefined) ??
            (activeChars.length === 1 ? activeChars[0] : undefined)
          const avatarSrc = matchedChar?.avatar || msg.speakerAvatar
          const avatarLabel = (matchedChar?.name || msg.speakerName || 'A').slice(0, 1)
          const avatarNode = avatarSrc ? (
            <img className={styles.msgAvatar} src={avatarSrc} alt="" />
          ) : (
            <div className={styles.msgAvatar}>{avatarLabel}</div>
          )
          return matchedChar ? (
            <button
              type="button"
              className={styles.msgAvatarBtn}
              title={`查看「${matchedChar.name}」设定详情`}
              onClick={() => openLibrary('character', matchedChar.id)}
            >
              {avatarNode}
            </button>
          ) : (
            avatarNode
          )
        })() : null}

        <div className={clsx(styles.msgBody, isUser && styles.msgBodyUser)}>
          {!isUser ? (
            <div className={styles.msgHeader}>
              <span className={styles.speakerName}>
                <HighlightText text={msg.speakerName || 'AI'} query={hl} />
              </span>
              {msg.isGreeting ? <span className={styles.greetingTag}>开场白</span> : null}
              {msg.triggeredWorld && msg.triggeredWorld.length > 0 ? (
                <span
                  className={styles.worldTag}
                  title={msg.triggeredWorld
                    .map((w) => `${w.worldName}·${w.entryName}`)
                    .join(' / ')}
                  onClick={() => setPromptPreviewOpen(true)}
                >
                  世界书 ×{msg.triggeredWorld.length}
                </span>
              ) : null}
            </div>
          ) : null}

          {!isUser && msg.reasoning ? (
            <details
              className={styles.reasoningBox}
              open={Boolean(hl && msg.reasoning.toLowerCase().includes(hl.toLowerCase())) || undefined}
            >
              <summary className={styles.reasoningSummary}>深度思考过程</summary>
              <div className={styles.reasoningText}>
                <HighlightText text={msg.reasoning} query={hl} />
              </div>
            </details>
          ) : null}

          {isEditing ? (
            <div className={styles.editBox}>
              <textarea
                className={styles.editTextarea}
                autoFocus
                value={editingText}
                onChange={(e) => setEditingText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault()
                    setEditingId(null)
                  } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                    e.preventDefault()
                    if (isUser) {
                      void editAndRegenerateUserMessage(msg.id, editingText)
                    } else {
                      void editMessage(msg.id, editingText)
                    }
                    setEditingId(null)
                  }
                }}
              />
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {isUser ? (
                  <button
                    type="button"
                    className={clsx(styles.actionPill, styles.actionPillPrimary)}
                    disabled={isBusy || !editingText.trim()}
                    onClick={() => {
                      void editAndRegenerateUserMessage(msg.id, editingText)
                      setEditingId(null)
                    }}
                  >
                    保存并重新生成
                  </button>
                ) : null}
                <button
                  type="button"
                  className={styles.actionPill}
                  onClick={() => {
                    void editMessage(msg.id, editingText)
                    setEditingId(null)
                  }}
                >
                  {isUser ? '仅保存' : '保存修改'}
                </button>
                <button
                  type="button"
                  className={styles.miniBtn}
                  onClick={() => setEditingId(null)}
                >
                  取消
                </button>
              </div>
            </div>
          ) : isUser ? (
            <div className={styles.userBubble}>
              <HighlightText text={msg.content} query={hl} />
            </div>
          ) : (
            <div className={styles.assistantContent}>
              {msg.content ? (() => {
                const depthFromEnd = Math.max(0, activePath.length - 1 - idx)
                const renderedText =
                  displayRegexScripts.length > 0
                    ? applyRegexScripts(msg.content, displayRegexScripts, 'display_only', depthFromEnd)
                    : msg.content
                const isFailed = msg.content.includes('⚠️ 请求失败')
                return (
                  <>
                    <MarkdownText
                      content={renderedText}
                      highlightQuery={hl}
                      highlightDialogue={settings.highlightDialogue}
                    />
                    {isFailed ? (
                      <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className={styles.actionPill}
                          onClick={() => void regenerateMessage(msg.id)}
                        >
                          <IconRefresh size={13} />
                          <span>重试生成</span>
                        </button>
                        {/API Key|接口地址|401|未配置/i.test(msg.content) ? (
                          <button
                            type="button"
                            className={styles.actionPill}
                            onClick={() => setSettingsOpen(true)}
                          >
                            <IconSettings size={13} />
                            <span>前往设置</span>
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </>
                )
              })() : streaming && isLast ? (
                <span className={styles.typingDot} />
              ) : null}
            </div>
          )}

          {!isEditing && !(streaming && isLast && !isUser) ? (
            <div className={styles.msgActions}>
              {siblings.length > 1 ? (
                <span className={styles.swipeControl}>
                  <button
                    type="button"
                    className={styles.miniBtn}
                    disabled={sibIndex <= 0}
                    onClick={() => void switchMessageBranch(siblings[sibIndex - 1]!.id)}
                    aria-label="上一版本"
                  >
                    <IconChevronLeft size={13} />
                  </button>
                  <span>
                    {sibIndex + 1}/{siblings.length}
                  </span>
                  <button
                    type="button"
                    className={styles.miniBtn}
                    disabled={sibIndex >= siblings.length - 1}
                    onClick={() => void switchMessageBranch(siblings[sibIndex + 1]!.id)}
                    aria-label="下一版本"
                  >
                    <IconChevronRight size={13} />
                  </button>
                </span>
              ) : null}

              <button
                type="button"
                className={styles.miniBtn}
                title="复制"
                onClick={() => void handleCopy(msg.content)}
              >
                <IconCopy size={13} />
              </button>
              <button
                type="button"
                className={styles.miniBtn}
                title="编辑"
                onClick={() => {
                  setEditingId(msg.id)
                  setEditingText(msg.content)
                }}
              >
                <IconEdit size={13} />
              </button>
              {!isUser ? (
                <button
                  type="button"
                  className={styles.miniBtn}
                  title="重新生成（新增版本分支）"
                  onClick={() => void regenerateMessage(msg.id)}
                >
                  <IconRefresh size={13} />
                </button>
              ) : null}
              {!isUser && isLast ? (
                <button
                  type="button"
                  className={styles.miniBtn}
                  title="继续生成"
                  onClick={() => void continueLastMessage()}
                >
                  <span>继续</span>
                </button>
              ) : null}
              <button
                type="button"
                className={styles.miniBtn}
                title="从此处开启新分支对话"
                onClick={() => void forkSessionFromMessage(msg.id)}
              >
                <IconBranch size={13} />
              </button>
              <button
                type="button"
                className={styles.miniBtn}
                title="删除此条及后续分支"
                onClick={() => void deleteMessage(msg.id)}
              >
                <IconTrash size={13} />
              </button>
            </div>
          ) : null}
        </div>

        {isUser ? (() => {
          const userAvatar = povCharacter?.avatar || msg.speakerAvatar
          const userLabel = (povCharacter?.name || msg.speakerName || '我').slice(0, 1)
          return (
            <button
              type="button"
              className={styles.msgAvatarBtn}
              title={povCharacter ? `点击编辑「${povCharacter.name}」的头像或设定` : '点击选择我的视角头像'}
              onClick={() =>
                povCharacter
                  ? openLibrary('character', povCharacter.id)
                  : setMountDrawerOpen(true)
              }
            >
              {userAvatar ? (
                <img className={styles.msgAvatar} src={userAvatar} alt="" />
              ) : (
                <div className={styles.msgAvatar}>{userLabel}</div>
              )}
            </button>
          )
        })() : null}
      </div>
    )
  }

  return (
    <div
      className={styles.workspace}
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        if (e.dataTransfer.files.length > 0) {
          void importFiles(e.dataTransfer.files)
        }
      }}
    >
      {dragging ? (
        <div className={styles.dragOverlay}>
          <IconUpload size={28} />
          <span>松手导入本地卡牌或聊天记录</span>
          <span className={styles.dragFormats}>PNG · WebP · CHARX · ZIP · JSON · JSONL · MD</span>
        </div>
      ) : null}

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".png,.webp,.json,.jsonl,.charx,.zip,.lorebook,.card,.md,.txt"
        style={{ display: 'none' }}
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void importFiles(e.target.files)
            e.target.value = ''
          }
        }}
      />

      {iosInstallContext !== 'none' && !iosBannerHidden ? (
        <div className={styles.iosPwaBanner}>
          <span className={styles.iosPwaText}>
            {iosInstallContext === 'wechat_qq'
              ? '点右上角「…」→ Safari 打开 → 添加到主屏幕'
              : 'Safari 底部「分享」→「添加到主屏幕」，全屏离线使用'}
          </span>
          <button
            type="button"
            className={styles.iosPwaClose}
            aria-label="关闭提示"
            onClick={() => {
              dismissIosTip()
              setIosBannerHidden(true)
            }}
          >
            <IconClose size={13} />
          </button>
        </div>
      ) : null}

      {chatSearchOpen ? (
        <div className={styles.searchBarWrap}>
          <div className={styles.searchBar}>
            <IconSearch size={14} style={{ color: 'var(--text-tertiary)', flexShrink: 0 }} />
            <input
              ref={searchInputRef}
              className={styles.searchInput}
              placeholder="搜索本对话消息内容…"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value)
                setSearchMatchCursor(0)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  stepSearchMatch(e.shiftKey ? -1 : 1)
                } else if (e.key === 'Escape') {
                  setChatSearchOpen(false)
                }
              }}
            />
            {searchQuery.trim() ? (
              <span className={styles.searchStat}>
                {matchedMessageIds.length > 0
                  ? `${(searchMatchCursor % matchedMessageIds.length) + 1} / ${matchedMessageIds.length}`
                  : '0 命中'}
              </span>
            ) : null}
            <button
              type="button"
              className={styles.searchNavBtn}
              disabled={matchedMessageIds.length === 0}
              title="上一条匹配 (Shift+Enter)"
              aria-label="上一条匹配"
              onClick={() => stepSearchMatch(-1)}
            >
              <IconChevronUp size={14} />
            </button>
            <button
              type="button"
              className={styles.searchNavBtn}
              disabled={matchedMessageIds.length === 0}
              title="下一条匹配 (Enter)"
              aria-label="下一条匹配"
              onClick={() => stepSearchMatch(1)}
            >
              <IconChevronDown size={14} />
            </button>
            <button
              type="button"
              className={styles.searchNavBtn}
              title="关闭搜索 (Esc)"
              aria-label="关闭搜索"
              onClick={() => setChatSearchOpen(false)}
            >
              <IconClose size={14} />
            </button>
          </div>
        </div>
      ) : null}

      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className={clsx(
          styles.scrollArea,
          styles[`font_${settings.readingFontSize}`],
          settings.readingFontFamily === 'serif' && styles.readingSerif
        )}
      >
        {activePath.length === 0 ? (
          <div className={styles.welcome}>
            <div className={styles.welcomeBrand}>
              <span className={styles.welcomeMark} aria-hidden="true">
                T
              </span>
              <h1 className={styles.welcomeTitle}>TavernChat</h1>
            </div>

            {needsApiKey ? (
              <div className={styles.guideRail} aria-label="快速上手步骤">
                <button
                  type="button"
                  className={clsx(styles.guideStep, styles.guideStepHighlight)}
                  onClick={() => setSettingsOpen(true)}
                >
                  <span className={styles.guideNum}>1</span>
                  <div className={styles.guideBody}>
                    <span className={styles.guideLabel}>连接模型</span>
                    <span className={styles.guideStatus}>填入 API Key</span>
                  </div>
                  <IconChevronRight size={15} />
                </button>
                <button
                  type="button"
                  className={styles.guideStep}
                  onClick={() => setMarketOpen(true)}
                >
                  <span className={styles.guideNum}>2</span>
                  <div className={styles.guideBody}>
                    <span className={styles.guideLabel}>挑一张角色卡</span>
                    <span className={styles.guideStatus}>
                      {activeChars.length > 0 ? `已选 ${activeChars[0]!.name}` : '下方即点即聊'}
                    </span>
                  </div>
                  <IconChevronRight size={15} />
                </button>
              </div>
            ) : null}

            {quickStartChars.length > 0 ? (
              <div className={styles.starterGrid}>
                {quickStartChars.map((char) => {
                  const preview =
                    char.tags.slice(0, 2).join(' · ') ||
                    char.payload.personality.trim() ||
                    char.payload.description.trim()
                  const isMounted = activeChars.some((c) => c.id === char.id)
                  return (
                    <button
                      key={char.id}
                      type="button"
                      className={clsx(styles.starterCard, isMounted && styles.starterCardActive)}
                      onClick={() => void handleQuickStartChar(char)}
                    >
                      {char.avatar ? (
                        <img className={styles.starterAvatar} src={char.avatar} alt="" />
                      ) : (
                        <span className={styles.starterAvatar}>{char.name.slice(0, 1)}</span>
                      )}
                      <div className={styles.starterMeta}>
                        <span className={styles.starterName}>{char.name}</span>
                        {preview ? <span className={styles.starterPreview}>{preview}</span> : null}
                      </div>
                      <span className={styles.starterGo}>{isMounted ? '继续' : '开聊'}</span>
                    </button>
                  )
                })}
              </div>
            ) : null}

            <div className={styles.welcomeActions}>
              <button
                type="button"
                className={styles.actionPill}
                onClick={() => setMarketOpen(true)}
              >
                <IconGlobe size={14} />
                <span>卡牌市场</span>
              </button>
              <button
                type="button"
                className={styles.actionPill}
                onClick={() => setMountDrawerOpen(true)}
              >
                <IconLayers size={14} />
                <span>对话组件</span>
              </button>
              <button
                type="button"
                className={styles.actionPill}
                onClick={() => fileInputRef.current?.click()}
              >
                <IconUpload size={14} />
                <span>导入文件</span>
              </button>
            </div>
          </div>
        ) : (
          <div className={styles.container}>
            {activePath.map((msg, idx) => renderMessage(msg, idx))}
          </div>
        )}
      </div>

      <div className={styles.composerOuter}>
        {showScrollBottom ? (
          <button
            type="button"
            className={styles.scrollBottomBtn}
            aria-label="回到底部"
            onClick={() => scrollToBottom(true)}
          >
            <IconArrowDown size={14} />
            <span>回到底部</span>
          </button>
        ) : null}

        {activeChars.length >= 2 && session ? (
          <div className={styles.groupBar} aria-label="群聊在场角色点名栏">
            <div className={styles.groupBarScroll}>
              {session.multiCharMode !== 'narrator' ? (
                <button
                  type="button"
                  className={styles.groupRoundBtn}
                  disabled={isBusy || Boolean(compacting) || (activePath.length === 0 && !draft.trim())}
                  title={
                    draft.trim()
                      ? `发送消息并按「随机/设定顺序」让在场角色接力回复`
                      : '让在场角色接着刚才的话继续互聊/斗嘴'
                  }
                  onClick={() => {
                    const text = draft.trim()
                    if (text) {
                      updateDraft('')
                      isNearBottomRef.current = true
                      void sendMessage(text)
                    } else {
                      void triggerGroupRound({ isAutoContinuation: true })
                    }
                  }}
                >
                  {isBusy ? '演绎中…' : '全员接力'}
                </button>
              ) : null}

              {visibleGroupChars.map((char) => {
                const isMuted = Boolean(charMountMap.get(char.id)?.muted)
                return (
                  <button
                    key={char.id}
                    type="button"
                    disabled={isBusy || Boolean(compacting)}
                    className={clsx(styles.groupMemberChip, isMuted && styles.groupMemberMuted)}
                    title={
                      draft.trim()
                        ? `发送输入并点名「${char.name}」回应`
                        : `点名让「${char.name}」说一句`
                    }
                    onClick={() => {
                      const text = draft.trim()
                      if (text) {
                        updateDraft('')
                        isNearBottomRef.current = true
                        void sendMessage(text, { nextSpeakerId: char.id })
                      } else {
                        void triggerGroupRound({ speakerId: char.id })
                      }
                    }}
                  >
                    {char.avatar ? (
                      <img className={styles.groupMemberAvatar} src={char.avatar} alt="" />
                    ) : (
                      <span className={styles.groupMemberAvatar}>{char.name.slice(0, 1)}</span>
                    )}
                    <span className={styles.groupMemberName}>{char.name}</span>
                  </button>
                )
              })}
            </div>

            {session.multiCharMode !== 'manual' && session.multiCharMode !== 'narrator' ? (
              <button
                type="button"
                className={clsx(
                  styles.autoModeBtn,
                  groupCfg?.autoMode && styles.autoModeBtnOn
                )}
                title="开启后角色会自动互相接话推进剧情，一旦你在下方打字立刻暂停"
                onClick={() =>
                  void updateGroupConfig({ autoMode: !groupCfg?.autoMode })
                }
              >
                <span className={styles.autoDot} />
                <span>
                  {groupCfg?.autoMode
                    ? autoCountdown !== null
                      ? `续聊 ${autoCountdown}s`
                      : '自动中'
                    : '自动续聊'}
                </span>
              </button>
            ) : null}
          </div>
        ) : null}

        <div className={styles.composerCard}>
          <textarea
            ref={inputRef}
            className={styles.input}
            rows={1}
            placeholder={
              activeChars.length >= 2
                ? `向群聊（${activeChars.map((c) => c.name).join('、')}）发言…`
                : activeChars.length > 0
                  ? `向 ${activeChars[0]!.name} 发送消息…`
                  : '输入消息开始对话…'
            }
            value={draft}
            onChange={(e) => {
              const val = e.target.value
              updateDraft(val)
              if (val.trim() && groupCfg?.autoMode) {
                void updateGroupConfig({ autoMode: false })
                showToast('检测到输入，已自动暂停自动续聊', 'info')
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                const wantsSend =
                  settings.sendKeyMode === 'ctrl_enter'
                    ? e.ctrlKey || e.metaKey
                    : !e.shiftKey
                if (wantsSend) {
                  e.preventDefault()
                  handleSend()
                }
              }
            }}
          />

          <div className={styles.toolbar} ref={modelPopRef}>
            {modelPopOpen ? (
              <div className={styles.popover}>
                <div className={styles.popHeader}>{activeProvider.name} · 模型</div>
                {activeProvider.models.map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={clsx(
                      styles.popRow,
                      activeProvider.model === m && styles.popRowActive
                    )}
                    onClick={() => {
                      settings.upsertProvider({ ...activeProvider, model: m })
                      setModelPopOpen(false)
                    }}
                  >
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{m}</span>
                    {activeProvider.model === m ? <IconCheck size={14} /> : null}
                  </button>
                ))}
                {settings.providers.length > 1 ? (
                  <>
                    <div className={styles.popHeader} style={{ marginTop: 4 }}>
                      切换服务商
                    </div>
                    {settings.providers.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className={clsx(
                          styles.popRow,
                          p.id === activeProvider.id && styles.popRowActive
                        )}
                        onClick={() => {
                          settings.setActiveProvider(p.id)
                          setModelPopOpen(false)
                        }}
                      >
                        <span>{p.name}</span>
                        {p.id === activeProvider.id ? <IconCheck size={14} /> : null}
                      </button>
                    ))}
                  </>
                ) : null}
                <button
                  type="button"
                  className={styles.popRow}
                  style={{ color: 'var(--accent)', marginTop: 4 }}
                  onClick={() => {
                    setModelPopOpen(false)
                    setSettingsOpen(true)
                  }}
                >
                  <span>配置 API Key 与更多服务…</span>
                </button>
              </div>
            ) : null}

            <div className={styles.toolLeft}>
              {/* 借鉴 DeepseekChat 的内联轻模型选择器 */}
              <button
                type="button"
                className={styles.toolChip}
                onClick={() => setModelPopOpen((v) => !v)}
              >
                <span>{activeProvider.model || activeProvider.name}</span>
                <IconChevronDown size={12} />
              </button>

              {compacting ? (
                <span className={styles.compactingChip}>
                  整理记忆
                  {compacting.total > 1 ? ` ${compacting.chunk}/${compacting.total}` : '…'}
                </span>
              ) : null}
            </div>

            <button
              type="button"
              className={clsx(styles.sendBtn, isBusy && styles.stopBtn)}
              disabled={Boolean(compacting) || (!isBusy && !draft.trim() && activePath.length === 0)}
              onClick={handleSend}
              aria-label={isBusy ? '停止生成' : '发送'}
            >
              {isBusy ? <IconStop size={15} /> : <IconSend size={16} />}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
