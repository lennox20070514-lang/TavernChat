import { Fragment, useState, type ReactNode } from 'react'
import { copyTextToClipboard } from '../../utils/clipboard.ts'

function highlightPlainText(text: string, query?: string): ReactNode {
  const q = query?.trim()
  if (!q) return text
  const lowerText = text.toLowerCase()
  const lowerQ = q.toLowerCase()
  if (!lowerText.includes(lowerQ)) return text

  const parts: ReactNode[] = []
  let cursor = 0
  let hit = lowerText.indexOf(lowerQ, cursor)
  let k = 0
  while (hit !== -1) {
    if (hit > cursor) {
      parts.push(text.slice(cursor, hit))
    }
    parts.push(
      <mark
        key={`hl_${k++}`}
        style={{
          background: 'rgba(250, 204, 21, 0.42)',
          color: 'inherit',
          padding: '0 2px',
          borderRadius: 3,
        }}
      >
        {text.slice(hit, hit + q.length)}
      </mark>
    )
    cursor = hit + q.length
    hit = lowerText.indexOf(lowerQ, cursor)
  }
  if (cursor < text.length) {
    parts.push(text.slice(cursor))
  }
  return parts
}

const CodeBlock = ({
  lang,
  code,
  highlightQuery,
}: {
  lang: string
  code: string
  highlightQuery?: string
}) => {
  const [copied, setCopied] = useState(false)

  const handleCopy = async () => {
    const ok = await copyTextToClipboard(code)
    if (ok) {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    }
  }

  return (
    <div
      style={{
        borderRadius: 'var(--radius-sm)',
        background: 'var(--bg-subtle)',
        border: '1px solid var(--border-subtle)',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '5px 10px 5px 12px',
          borderBottom: '1px solid var(--border-subtle)',
          fontSize: 11,
          color: 'var(--text-tertiary)',
        }}
      >
        <span style={{ fontFamily: 'var(--font-mono)', textTransform: 'uppercase' }}>
          {lang || 'code'}
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          style={{
            border: 'none',
            background: 'transparent',
            color: copied ? 'var(--success)' : 'var(--text-secondary)',
            fontSize: 11,
            fontWeight: 550,
            padding: '2px 6px',
            borderRadius: 6,
            cursor: 'pointer',
          }}
        >
          {copied ? '✓ 已复制' : '复制'}
        </button>
      </div>
      <pre
        style={{
          margin: 0,
          padding: '11px 13px',
          overflowX: 'auto',
          fontFamily: 'var(--font-mono)',
          fontSize: 12.5,
          lineHeight: 1.55,
        }}
      >
        <code>{highlightPlainText(code, highlightQuery)}</code>
      </pre>
    </div>
  )
}

/**
 * 付费级安全无 XSS 叙事 Markdown 渲染器：
 * - 支持 <think>…</think> 自动折叠、<details><summary>…</summary>…</details> 安全状态栏折叠；
 * - 支持对话引号（「…」/“…”）轻度着色、*动作斜体*、**粗体**、~~删除线~~、列表、引用与可复制代码块。
 */
function renderInline(
  text: string,
  highlightQuery?: string,
  highlightDialogue = true
): ReactNode[] {
  const nodes: ReactNode[] = []
  const pattern = highlightDialogue
    ? /(\*\*[^*]+\*\*|~~[^~\n]+~~|\*[^*\n]+\*|`[^`]+`|「[^」\n]+」|“[^”\n]+”)/g
    : /(\*\*[^*]+\*\*|~~[^~\n]+~~|\*[^*\n]+\*|`[^`]+`)/g
  let lastIdx = 0
  let match: RegExpExecArray | null

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIdx) {
      nodes.push(
        <Fragment key={`t_${lastIdx}`}>
          {highlightPlainText(text.slice(lastIdx, match.index), highlightQuery)}
        </Fragment>
      )
    }
    const token = match[0]
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={match.index}>
          {highlightPlainText(token.slice(2, -2), highlightQuery)}
        </strong>
      )
    } else if (token.startsWith('~~') && token.endsWith('~~')) {
      nodes.push(
        <del key={match.index} style={{ opacity: 0.65 }}>
          {highlightPlainText(token.slice(2, -2), highlightQuery)}
        </del>
      )
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={match.index} style={{ color: 'var(--text-secondary)' }}>
          {highlightPlainText(token.slice(1, -1), highlightQuery)}
        </em>
      )
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={match.index}
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: '0.9em',
            padding: '1px 5px',
            borderRadius: 5,
            background: 'var(--bg-hover)',
          }}
        >
          {highlightPlainText(token.slice(1, -1), highlightQuery)}
        </code>
      )
    } else if (
      (token.startsWith('「') && token.endsWith('」')) ||
      (token.startsWith('“') && token.endsWith('”'))
    ) {
      nodes.push(
        <span
          key={match.index}
          style={{
            color: 'var(--dialogue-ink, var(--accent))',
            fontWeight: 500,
          }}
        >
          {highlightPlainText(token, highlightQuery)}
        </span>
      )
    }
    lastIdx = match.index + token.length
  }

  if (lastIdx < text.length) {
    nodes.push(
      <Fragment key={`e_${lastIdx}`}>
        {highlightPlainText(text.slice(lastIdx), highlightQuery)}
      </Fragment>
    )
  }
  return nodes
}

type ParsedBlock =
  | { kind: 'markdown'; text: string }
  | { kind: 'think'; text: string; closed: boolean }
  | { kind: 'details'; summary: string; body: string }

function splitSpecialBlocks(raw: string): ParsedBlock[] {
  const blocks: ParsedBlock[] = []
  const re =
    /<think>([\s\S]*?)(?:<\/think>|$)|<details(?:\s[^>]*)?>\s*(?:<summary(?:\s[^>]*)?>([\s\S]*?)<\/summary>)?([\s\S]*?)<\/details>/gi
  let cursor = 0
  let match: RegExpExecArray | null

  while ((match = re.exec(raw)) !== null) {
    if (match.index > cursor) {
      const before = raw.slice(cursor, match.index)
      if (before.trim()) blocks.push({ kind: 'markdown', text: before })
    }
    if (match[1] !== undefined) {
      const closed = match[0].toLowerCase().endsWith('</think>')
      if (match[1].trim()) {
        blocks.push({ kind: 'think', text: match[1].trim(), closed })
      }
    } else {
      const summary = (match[2] ?? '展开详情').replace(/<[^>]+>/g, '').trim() || '展开详情'
      const body = (match[3] ?? '').trim()
      if (body) {
        blocks.push({ kind: 'details', summary, body })
      }
    }
    cursor = match.index + match[0].length
  }

  if (cursor < raw.length) {
    const rest = raw.slice(cursor)
    if (rest.trim()) blocks.push({ kind: 'markdown', text: rest })
  }
  return blocks
}

function renderMarkdownFragment(
  text: string,
  highlightQuery?: string,
  highlightDialogue = true
): ReactNode {
  const segments = text.split(/(```[\s\S]*?```)/g)
  return (
    <>
      {segments.map((seg, idx) => {
        if (!seg) return null
        if (seg.startsWith('```') && seg.endsWith('```')) {
          const inner = seg.slice(3, -3)
          const nl = inner.indexOf('\n')
          const lang = nl >= 0 ? inner.slice(0, nl).trim() : ''
          const code = nl >= 0 ? inner.slice(nl + 1) : inner
          return <CodeBlock key={idx} lang={lang} code={code} highlightQuery={highlightQuery} />
        }

        const paragraphs = seg.split(/\n{2,}/)
        return (
          <Fragment key={idx}>
            {paragraphs.map((para, pIdx) => {
              const trimmed = para.trim()
              if (!trimmed) return null
              if (trimmed === '---' || trimmed === '***') {
                return (
                  <hr
                    key={pIdx}
                    style={{
                      border: 'none',
                      borderTop: '1px solid var(--border-subtle)',
                      margin: '4px 0',
                    }}
                  />
                )
              }
              if (trimmed.startsWith('> ')) {
                return (
                  <blockquote
                    key={pIdx}
                    style={{
                      margin: 0,
                      padding: '7px 12px',
                      borderLeft: '3px solid var(--border-strong)',
                      background: 'var(--bg-subtle)',
                      borderRadius: '0 9px 9px 0',
                      color: 'var(--text-secondary)',
                      whiteSpace: 'pre-wrap',
                    }}
                  >
                    {renderInline(
                      trimmed.replace(/^>\s?/gm, ''),
                      highlightQuery,
                      highlightDialogue
                    )}
                  </blockquote>
                )
              }
              const heading = trimmed.match(/^(#{1,3})\s+(.+)$/)
              if (heading) {
                const level = heading[1]!.length
                return (
                  <div
                    key={pIdx}
                    style={{
                      fontWeight: 650,
                      fontSize: level === 1 ? '1.15em' : level === 2 ? '1.06em' : '1em',
                      marginTop: 4,
                    }}
                  >
                    {renderInline(heading[2]!, highlightQuery, highlightDialogue)}
                  </div>
                )
              }

              const lines = trimmed.split('\n')
              const isUl = lines.length > 0 && lines.every((l) => /^[-*•]\s+/.test(l.trim()))
              if (isUl) {
                return (
                  <ul
                    key={pIdx}
                    style={{
                      margin: 0,
                      paddingLeft: 20,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    {lines.map((l, li) => (
                      <li key={li}>
                        {renderInline(
                          l.trim().replace(/^[-*•]\s+/, ''),
                          highlightQuery,
                          highlightDialogue
                        )}
                      </li>
                    ))}
                  </ul>
                )
              }

              const isOl = lines.length > 0 && lines.every((l) => /^\d+\.\s+/.test(l.trim()))
              if (isOl) {
                return (
                  <ol
                    key={pIdx}
                    style={{
                      margin: 0,
                      paddingLeft: 22,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    {lines.map((l, li) => (
                      <li key={li}>
                        {renderInline(
                          l.trim().replace(/^\d+\.\s+/, ''),
                          highlightQuery,
                          highlightDialogue
                        )}
                      </li>
                    ))}
                  </ol>
                )
              }

              return (
                <p key={pIdx} style={{ margin: 0, whiteSpace: 'pre-wrap' }}>
                  {renderInline(trimmed, highlightQuery, highlightDialogue)}
                </p>
              )
            })}
          </Fragment>
        )
      })}
    </>
  )
}

export const MarkdownText = ({
  content,
  highlightQuery,
  highlightDialogue = true,
}: {
  content: string
  highlightQuery?: string
  highlightDialogue?: boolean
}) => {
  if (!content) return null
  const blocks = splitSpecialBlocks(content)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
      {blocks.map((block, bIdx) => {
        if (block.kind === 'think') {
          return (
            <details
              key={bIdx}
              open={!block.closed || undefined}
              style={{
                border: '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-subtle)',
                overflow: 'hidden',
              }}
            >
              <summary
                style={{
                  padding: '6px 12px',
                  fontSize: 12,
                  color: 'var(--text-secondary)',
                  cursor: 'pointer',
                  userSelect: 'none',
                }}
              >
                {block.closed ? '思考过程' : '正在思考…'}
              </summary>
              <div
                style={{
                  padding: '8px 12px 10px',
                  borderTop: '1px solid var(--border-subtle)',
                  fontSize: 12.5,
                  color: 'var(--text-secondary)',
                  whiteSpace: 'pre-wrap',
                  lineHeight: 1.6,
                }}
              >
                {highlightPlainText(block.text, highlightQuery)}
              </div>
            </details>
          )
        }
        if (block.kind === 'details') {
          return (
            <details
              key={bIdx}
              style={{
                border: '1px solid var(--border-default)',
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-subtle)',
                overflow: 'hidden',
              }}
            >
              <summary
                style={{
                  padding: '7px 12px',
                  fontSize: 12.5,
                  fontWeight: 600,
                  color: 'var(--text-primary)',
                  cursor: 'pointer',
                  userSelect: 'none',
                }}
              >
                {block.summary}
              </summary>
              <div
                style={{
                  padding: '9px 12px 11px',
                  borderTop: '1px solid var(--border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  fontSize: '0.92em',
                }}
              >
                {renderMarkdownFragment(block.body, highlightQuery, highlightDialogue)}
              </div>
            </details>
          )
        }
        return (
          <Fragment key={bIdx}>
            {renderMarkdownFragment(block.text, highlightQuery, highlightDialogue)}
          </Fragment>
        )
      })}
    </div>
  )
}

export const HighlightText = ({
  text,
  query,
}: {
  text: string
  query?: string
}) => <>{highlightPlainText(text, query)}</>
