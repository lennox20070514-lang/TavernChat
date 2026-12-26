import clsx from 'clsx'
import { useEffect, useState } from 'react'
import styles from './ProductShowcases.module.css'

const TAVERN_SWIPES = [
  '「山门亥时已闭。」沈清河将素纱风灯递近半分，「若不嫌茶水粗陋，随我进偏殿烤火再谈。」',
  '他指尖拂过剑鞘上的霜雪，声音淡得像夜风：「既来了青崖，总不能让你空手下山。」',
  '檐下铜铃轻响，他顺手把外氅披在你肩头：「夜深露重，旧卷明日再翻。」',
] as const

export const TavernChatStage = () => {
  const [idx, setIdx] = useState(0)
  const step = (delta: number) =>
    setIdx((prev) => (prev + delta + TAVERN_SWIPES.length) % TAVERN_SWIPES.length)

  return (
    <div className={styles.stage} aria-label="TavernChat 交互预览">
      <div className={styles.stageTopBar}>
        <div className={styles.stageDots} aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <span className={styles.stageLabel}>霜雪剑阁 · 夜谈</span>
        <span className={styles.stageBadge}>世界书 ×2</span>
      </div>

      <div className={styles.chatPreviewBody}>
        <div className={styles.chatMsgRow}>
          <span className={styles.charAvatar} aria-hidden="true">
            霜
          </span>
          <div className={styles.chatMsgContent}>
            <div className={styles.chatSpeaker}>沈清河</div>
            <p key={idx} className={styles.chatText}>
              {TAVERN_SWIPES[idx]}
            </p>
            <div className={styles.swipeBar}>
              <button
                type="button"
                className={styles.swipeBtn}
                aria-label="上一分支"
                onClick={() => step(-1)}
              >
                ‹
              </button>
              <span className={styles.swipeIndex}>
                {idx + 1} / {TAVERN_SWIPES.length}
              </span>
              <button
                type="button"
                className={styles.swipeBtn}
                aria-label="下一分支"
                onClick={() => step(1)}
              >
                ›
              </button>
              <span className={styles.swipeHint}>点击切换分支回复</span>
            </div>
          </div>
        </div>
      </div>

      <div className={styles.stageMountStrip}>
        <span className={clsx(styles.mountChip, styles.mountChar)}>角色 · 沈清河</span>
        <span className={clsx(styles.mountChip, styles.mountWorld)}>世界 · 霜雪剑阁</span>
        <span className={clsx(styles.mountChip, styles.mountRule)}>预设 · 沉浸文学</span>
      </div>
    </div>
  )
}

const MODALITIES = [
  { name: '语言', engine: 'llama.cpp' },
  { name: '生图', engine: 'sd.cpp' },
  { name: '视频', engine: 'Wan 2.2' },
  { name: '语音', engine: 'sherpa-onnx' },
] as const

export const LlmStudioStage = () => {
  const [copied, setCopied] = useState(false)

  const handleCopy = () => {
    void navigator.clipboard?.writeText('http://127.0.0.1:8787/v1').catch(() => {})
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1600)
  }

  return (
    <div className={styles.stageCompact} aria-label="LLM Studio 本地网关预览">
      <div className={styles.endpointRow}>
        <span className={styles.liveDot} aria-hidden="true" />
        <code className={styles.endpointUrl}>http://127.0.0.1:8787/v1</code>
        <button
          type="button"
          className={clsx(styles.copyChip, copied && styles.copyChipDone)}
          onClick={handleCopy}
        >
          {copied ? '✓ 已复制' : '复制'}
        </button>
      </div>
      <div className={styles.modalityGrid}>
        {MODALITIES.map((m) => (
          <div key={m.name} className={styles.modalityCell}>
            <span className={styles.modalityName}>{m.name}</span>
            <span className={styles.modalityEngine}>{m.engine}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

const MINI_KEY_ROWS = [
  [
    { k: 'Q', h: 1 },
    { k: 'W', h: 3 },
    { k: 'E', h: 4 },
    { k: 'R', h: 3 },
    { k: 'T', h: 3 },
    { k: 'Y', h: 2 },
    { k: 'U', h: 2 },
    { k: 'I', h: 4 },
    { k: 'O', h: 3 },
    { k: 'P', h: 2 },
  ],
  [
    { k: 'A', h: 4 },
    { k: 'S', h: 4 },
    { k: 'D', h: 3 },
    { k: 'F', h: 2 },
    { k: 'G', h: 2 },
    { k: 'H', h: 3 },
    { k: 'J', h: 2 },
    { k: 'K', h: 2 },
    { k: 'L', h: 3 },
    { k: '↵', code: 'ENTER', h: 4, wide: true },
  ],
] as const

export const KeyboardMasterStage = () => {
  const [pressedKey, setPressedKey] = useState<string | null>(null)
  const [hits, setHits] = useState(1621)

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return
      const key = e.key === ' ' ? 'SPACE' : e.key.toUpperCase()
      setPressedKey(key)
      setHits((prev) => prev + 1)
    }
    const onKeyUp = () => setPressedKey(null)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [])

  const triggerKey = (code: string) => {
    setPressedKey(code)
    setHits((prev) => prev + 1)
    window.setTimeout(() => setPressedKey((cur) => (cur === code ? null : cur)), 160)
  }

  return (
    <div className={styles.stageCompact} aria-label="KeyboardMaster 键盘热力互动预览">
      <div className={styles.kbTopRow}>
        <span className={styles.kbStat}>
          <strong>{hits.toLocaleString()}</strong> 今日按键
        </span>
        <span className={styles.kbHint}>按键盘或点按体验</span>
      </div>
      <div className={styles.kbPlate}>
        {MINI_KEY_ROWS.map((row, rIdx) => (
          <div key={rIdx} className={styles.kbRow}>
            {row.map((item) => {
              const code = 'code' in item ? item.code : item.k
              const active = pressedKey === code
              return (
                <button
                  key={item.k}
                  type="button"
                  tabIndex={-1}
                  onClick={() => triggerKey(code)}
                  className={clsx(
                    styles.keycap,
                    styles[`heat_${item.h}`],
                    'wide' in item && item.wide && styles.keycapWide,
                    active && styles.keycapActive
                  )}
                >
                  {item.k}
                </button>
              )
            })}
          </div>
        ))}
        <div className={styles.kbRow}>
          <button
            type="button"
            tabIndex={-1}
            onClick={() => triggerKey('SPACE')}
            className={clsx(
              styles.keycap,
              styles.keycapSpace,
              styles.heat_4,
              pressedKey === 'SPACE' && styles.keycapActive
            )}
          >
            Space
          </button>
        </div>
      </div>
    </div>
  )
}
