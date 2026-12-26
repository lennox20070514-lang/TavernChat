import { useState } from 'react'
import { useAppStore } from '../../services/store.ts'
import { copyTextToClipboard } from '../../utils/clipboard.ts'
import { Modal } from '../base/Modal.tsx'

const SOURCE_BUCKET_META: Record<string, { label: string; color: string }> = {
  rule: { label: '规则预设', color: 'var(--kind-rule)' },
  character: { label: '角色与视角', color: 'var(--kind-char)' },
  world: { label: '世界书', color: 'var(--kind-world)' },
  history: { label: '对话历史', color: 'var(--accent)' },
  other: { label: '记忆与其他', color: 'var(--kind-persona)' },
}

export const PromptPreviewModal = () => {
  const open = useAppStore((s) => s.promptPreviewOpen)
  const setOpen = useAppStore((s) => s.setPromptPreviewOpen)
  const previewCurrentPrompt = useAppStore((s) => s.previewCurrentPrompt)
  const showToast = useAppStore((s) => s.showToast)
  const [copied, setCopied] = useState(false)

  if (!open) return null
  const assembled = previewCurrentPrompt()

  const buckets: Record<string, number> = {
    rule: 0,
    character: 0,
    world: 0,
    history: 0,
    other: 0,
  }
  if (assembled) {
    for (const m of assembled.messages) {
      const tok = m.tokens ?? 0
      const kind = m.sourceKind ?? ''
      if (kind === 'rule') buckets.rule! += tok
      else if (kind === 'character' || kind === 'persona' || kind === 'example')
        buckets.character! += tok
      else if (kind === 'world') buckets.world! += tok
      else if (kind === 'history') buckets.history! += tok
      else buckets.other! += tok
    }
  }
  const bucketTotal = Math.max(
    1,
    Object.values(buckets).reduce((sum, v) => sum + v, 0)
  )

  const handleCopyAll = async () => {
    if (!assembled) return
    const dump = assembled.messages
      .map((m) => `[${m.role.toUpperCase()}${m.sourceLabel ? ` · ${m.sourceLabel}` : ''}]\n${m.content}`)
      .join('\n\n---\n\n')
    const ok = await copyTextToClipboard(dump)
    if (ok) {
      setCopied(true)
      showToast('已复制完整 Prompt', 'success')
      window.setTimeout(() => setCopied(false), 1600)
    }
  }

  return (
    <Modal open={open} title="上下文透视" size="md" onClose={() => setOpen(false)}>
      {!assembled ? (
        <div style={{ padding: 24, color: 'var(--text-tertiary)' }}>暂无活动对话</div>
      ) : (
        <div style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div
            style={{
              padding: '12px 14px',
              borderRadius: 'var(--radius-md)',
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, fontSize: 13 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
                <span>
                  总计：<strong>{assembled.totalTokens.toLocaleString()}</strong> /{' '}
                  {assembled.maxContextTokens.toLocaleString()} tok
                </span>
                <span>
                  世界书命中：<strong>{assembled.triggeredWorld.length}</strong> 条
                </span>
                {assembled.droppedHistoryCount > 0 ? (
                  <span style={{ color: 'var(--danger)' }}>
                    已裁剪旧消息：{assembled.droppedHistoryCount} 条
                  </span>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => void handleCopyAll()}
                style={{
                  height: 28,
                  padding: '0 10px',
                  borderRadius: 8,
                  border: '1px solid var(--border-default)',
                  background: 'var(--bg-base)',
                  color: copied ? 'var(--success)' : 'var(--text-primary)',
                  fontSize: 12,
                  fontWeight: 550,
                }}
              >
                {copied ? '✓ 已复制' : '复制全文'}
              </button>
            </div>

            <div
              style={{
                height: 8,
                borderRadius: 999,
                overflow: 'hidden',
                display: 'flex',
                background: 'var(--bg-hover)',
                gap: 2,
              }}
            >
              {Object.entries(buckets)
                .filter(([, val]) => val > 0)
                .map(([key, val]) => (
                  <div
                    key={key}
                    title={`${SOURCE_BUCKET_META[key]?.label}: ${val} tok`}
                    style={{
                      width: `${(val / bucketTotal) * 100}%`,
                      minWidth: 4,
                      background: SOURCE_BUCKET_META[key]?.color ?? 'var(--accent)',
                    }}
                  />
                ))}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, fontSize: 11.5, color: 'var(--text-secondary)' }}>
              {Object.entries(buckets)
                .filter(([, val]) => val > 0)
                .map(([key, val]) => (
                  <span key={key} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <span
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: 999,
                        background: SOURCE_BUCKET_META[key]?.color,
                      }}
                    />
                    {SOURCE_BUCKET_META[key]?.label} {val}
                  </span>
                ))}
            </div>
          </div>

          {assembled.triggeredWorld.length > 0 ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {assembled.triggeredWorld.map((item) => (
                <span
                  key={`${item.worldId}-${item.entryId}`}
                  style={{
                    fontSize: 12,
                    padding: '3px 10px',
                    borderRadius: 999,
                    background: 'var(--kind-world-bg)',
                    border: '1px solid var(--kind-world-border)',
                    color: 'var(--kind-world)',
                  }}
                >
                  {item.worldName} · {item.entryName}（
                  {item.reason === 'constant'
                    ? '常驻'
                    : item.reason === 'recursion'
                      ? `递归: ${item.matchedKeys.join(', ')}`
                      : item.matchedKeys.join(', ')}
                  ）
                </span>
              ))}
            </div>
          ) : null}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {assembled.messages.map((m, idx) => (
              <div
                key={idx}
                style={{
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 'var(--radius-md)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    padding: '6px 12px',
                    background: 'var(--bg-subtle)',
                    borderBottom: '1px solid var(--border-subtle)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: 12,
                    color: 'var(--text-secondary)',
                  }}
                >
                  <span>
                    <strong>[{m.role}]</strong> {m.sourceLabel || ''}
                  </span>
                  <span style={{ color: 'var(--text-tertiary)', fontFamily: 'var(--font-mono)' }}>
                    ~{m.tokens ?? 0} tok
                  </span>
                </div>
                <pre
                  style={{
                    margin: 0,
                    padding: '10px 12px',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                    fontFamily: 'inherit',
                    fontSize: 13,
                    lineHeight: 1.55,
                  }}
                >
                  {m.content}
                </pre>
              </div>
            ))}
          </div>
        </div>
      )}
    </Modal>
  )
}
