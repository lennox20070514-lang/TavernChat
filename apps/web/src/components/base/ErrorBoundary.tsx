import { Component, type ErrorInfo, type ReactNode } from 'react'
import { storage } from '../../services/storage/indexedDbAdapter.ts'
import { saveFileBlob } from '../../utils/fileSave.ts'
import styles from './ErrorBoundary.module.css'

type Props = { children: ReactNode }
type State = { error: Error | null; backingUp: boolean; backupMsg: string }

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, backingUp: false, backupMsg: '' }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[TavernChat ErrorBoundary]', error, info.componentStack)
  }

  private handleEmergencyBackup = async () => {
    this.setState({ backingUp: true, backupMsg: '' })
    try {
      const [components, sessions, messages] = await Promise.all([
        storage.listComponents(),
        storage.listSessions(),
        storage.listAllMessages(),
      ])
      const payload = JSON.stringify(
        {
          format: 'tavern-chat-backup',
          version: 1,
          exportedAt: new Date().toISOString(),
          components,
          sessions,
          messages,
        },
        null,
        2
      )
      const blob = new Blob([payload], { type: 'application/json;charset=utf-8' })
      await saveFileBlob(blob, `tavernchat-emergency-backup-${new Date().toISOString().slice(0, 10)}.json`)
      this.setState({ backupMsg: `已安全导出 ${sessions.length} 个对话与 ${components.length} 张卡牌` })
    } catch (err) {
      this.setState({
        backupMsg: `导出失败：${err instanceof Error ? err.message : String(err)}`,
      })
    } finally {
      this.setState({ backingUp: false })
    }
  }

  render() {
    const { error, backingUp, backupMsg } = this.state
    if (!error) return this.props.children

    return (
      <div className={styles.wrap} role="alert">
        <div className={styles.card}>
          <div className={styles.mark}>T</div>
          <h1 className={styles.title}>界面遇到意外异常</h1>
          <p className={styles.desc}>
            你的本地对话与角色卡数据完好无损。你可以先尝试恢复界面，或立即导出本地全量备份。
          </p>
          <pre className={styles.detail}>{error.message || String(error)}</pre>
          {backupMsg ? <div className={styles.notice}>{backupMsg}</div> : null}
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.btnPrimary}
              onClick={() => this.setState({ error: null, backupMsg: '' })}
            >
              尝试恢复界面
            </button>
            <button
              type="button"
              className={styles.btn}
              disabled={backingUp}
              onClick={() => void this.handleEmergencyBackup()}
            >
              {backingUp ? '正在导出…' : '导出本地备份'}
            </button>
            <button
              type="button"
              className={styles.btnGhost}
              onClick={() => window.location.reload()}
            >
              刷新应用
            </button>
          </div>
        </div>
      </div>
    )
  }
}
