import clsx from 'clsx'
import { useState } from 'react'
import { getHostPlatform } from '../../services/lanHost.ts'
import { resetHostDiscoveryCache } from '../../services/llm/client.ts'
import { useSettings } from '../../services/settings.ts'
import { useAppStore } from '../../services/store.ts'
import { useSyncStore } from '../../services/sync.ts'
import { copyTextToClipboard } from '../../utils/clipboard.ts'
import {
  IconCheck,
  IconChevronDown,
  IconChevronRight,
  IconCopy,
  IconDevices,
  IconDownload,
  IconRefresh,
} from '../base/icons.tsx'
import { Modal } from '../base/Modal.tsx'
import styles from './LanConnectModal.module.css'

export const LanConnectModal = () => {
  const open = useAppStore((s) => s.lanConnectOpen)
  const setOpen = useAppStore((s) => s.setLanConnectOpen)
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen)
  const showToast = useAppStore((s) => s.showToast)

  const settings = useSettings()
  const role = useSyncStore((s) => s.role)
  const hostStatus = useSyncStore((s) => s.hostStatus)
  const syncing = useSyncStore((s) => s.syncing)
  const lastSyncedAt = useSyncStore((s) => s.lastSyncedAt)
  const lastError = useSyncStore((s) => s.lastError)
  const startHost = useSyncStore((s) => s.startHost)
  const stopHost = useSyncStore((s) => s.stopHost)
  const syncNow = useSyncStore((s) => s.syncNow)
  const connectClientToOrigin = useSyncStore((s) => s.connectClientToOrigin)

  const [toggling, setToggling] = useState(false)
  const [copied, setCopied] = useState(false)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [remoteDraft, setRemoteDraft] = useState(settings.customGatewayOrigin)
  const [connectingRemote, setConnectingRemote] = useState(false)

  if (!open) return null

  const platform = getHostPlatform()
  const isHostCapable = platform === 'android' || platform === 'desktop'
  const isHttpsWeb =
    typeof window !== 'undefined' && window.location.protocol === 'https:' && !isHostCapable
  const hostRunning = role === 'host' && hostStatus.running && Boolean(hostStatus.url)
  const isConnectedClient = role === 'client'

  const handleToggleHost = async () => {
    setToggling(true)
    try {
      if (hostRunning) {
        await stopHost()
        showToast('已停止局域网连接', 'info')
      } else {
        const res = await startHost()
        if (res.url) {
          showToast('服务已启动，复制网址到另一台设备即可同步', 'success')
        }
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '启动连接失败', 'error')
    } finally {
      setToggling(false)
    }
  }

  const handleCopyUrl = async () => {
    if (!hostStatus.url) return
    const ok = await copyTextToClipboard(hostStatus.url)
    if (ok) {
      setCopied(true)
      showToast('已复制局域网网址', 'success')
      window.setTimeout(() => setCopied(false), 2000)
    } else {
      showToast('复制失败，请手动选中上方网址', 'info')
    }
  }

  const handleConnectRemote = async () => {
    const clean = remoteDraft.trim().replace(/\/+$/, '')
    settings.updateGeneral({ customGatewayOrigin: clean })
    resetHostDiscoveryCache()
    if (!clean) {
      await connectClientToOrigin('')
      showToast('已恢复本机独立模式', 'info')
      return
    }
    setConnectingRemote(true)
    try {
      const ok = await connectClientToOrigin(clean)
      if (ok) {
        showToast('已连接主机并同步数据', 'success')
      } else {
        showToast('未检测到可用的同步服务', 'info')
      }
    } finally {
      setConnectingRemote(false)
    }
  }

  const syncTimeLabel = lastSyncedAt
    ? new Date(lastSyncedAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : '等待同步'

  return (
    <Modal open={open} title="多设备同步" size="md" onClose={() => setOpen(false)}>
      <div className={styles.wrap}>
        <div className={styles.pillRow}>
          <span className={styles.reqPill}>同一 Wi-Fi</span>
          <span className={styles.reqPill}>点对点直连 · 不经云端</span>
          {platform === 'android' ? <span className={styles.reqPill}>保持前台亮屏</span> : null}
        </div>

        {isConnectedClient ? (
          <div className={styles.connectedCard}>
            <div className={styles.syncFooterRow}>
              <div className={styles.statusRow}>
                <span className={styles.statusDotOnline} />
                <strong>已连接局域网主机</strong>
              </div>
              <span className={styles.syncMeta}>最近同步 {syncTimeLabel}</span>
            </div>
            {lastError ? <div className={styles.errorText}>{lastError}</div> : null}
            <div className={styles.actionRow}>
              <button
                type="button"
                className={styles.secondaryBtn}
                disabled={syncing}
                onClick={() => void syncNow(true)}
              >
                <IconRefresh size={14} />
                <span>{syncing ? '同步中…' : '立即同步'}</span>
              </button>
            </div>
          </div>
        ) : isHostCapable ? (
          <div className={styles.steps}>
            <div className={styles.stepCard}>
              <div className={styles.stepRow}>
                <div className={styles.stepHeader}>
                  <span className={styles.stepNum}>1</span>
                  <div className={styles.stepTitle}>启动本机服务</div>
                </div>
                <div className={styles.actionRow}>
                  {hostRunning ? (
                    <span className={styles.liveTag}>
                      <span className={styles.statusDotOnline} />
                      运行中
                    </span>
                  ) : null}
                  <button
                    type="button"
                    className={clsx(styles.primaryBtn, hostRunning && styles.dangerBtn)}
                    disabled={toggling}
                    onClick={() => void handleToggleHost()}
                  >
                    <IconDevices size={15} />
                    <span>{toggling ? '处理中…' : hostRunning ? '停止' : '启动'}</span>
                  </button>
                </div>
              </div>
            </div>

            <div className={clsx(styles.stepCard, !hostRunning && styles.stepMuted)}>
              <div className={styles.stepHeader}>
                <span className={styles.stepNum}>2</span>
                <div className={styles.stepTitle}>复制局域网地址</div>
              </div>
              {hostRunning ? (
                <div className={styles.urlBox}>
                  <code className={styles.urlText}>{hostStatus.url}</code>
                  <button
                    type="button"
                    className={styles.copyBtn}
                    onClick={() => void handleCopyUrl()}
                  >
                    {copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
                    <span>{copied ? '已复制' : '复制'}</span>
                  </button>
                </div>
              ) : (
                <div className={styles.urlPlaceholder}>http://192.168.x.x:18797</div>
              )}
            </div>

            <div className={clsx(styles.stepCard, !hostRunning && styles.stepMuted)}>
              <div className={styles.stepRow}>
                <div className={styles.stepHeader}>
                  <span className={styles.stepNum}>3</span>
                  <div className={styles.stepTitle}>在另一台设备浏览器打开</div>
                </div>
                {hostRunning ? (
                  <button
                    type="button"
                    className={styles.miniSyncBtn}
                    disabled={syncing}
                    onClick={() => void syncNow(true)}
                  >
                    <IconRefresh size={13} />
                    <span>{syncing ? '同步中…' : syncTimeLabel}</span>
                  </button>
                ) : null}
              </div>
              {hostRunning && lastError ? (
                <div className={styles.errorText}>{lastError}</div>
              ) : null}
            </div>
          </div>
        ) : (
          <div className={styles.webOptionsGrid}>
            <div className={styles.optionCard}>
              <div className={styles.stepHeader}>
                <span className={styles.stepNum}>1</span>
                <div className={styles.stepTitle}>局域网直连同步</div>
              </div>
              <div className={styles.urlPlaceholder}>
                {isHttpsWeb
                  ? '电脑/安卓启动后，浏览器打开 http:// 地址'
                  : '在手机或电脑客户端启动后打开对应地址'}
              </div>
            </div>
            <div className={styles.optionCard}>
              <div className={styles.stepHeader}>
                <span className={styles.stepNum}>2</span>
                <div className={styles.stepTitle}>备份文件互传</div>
              </div>
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => {
                  setOpen(false)
                  setSettingsOpen(true, 'data')
                }}
              >
                <IconDownload size={14} />
                <span>打开备份与导入</span>
              </button>
            </div>
          </div>
        )}

        <div className={styles.accordionCard}>
          <button
            type="button"
            className={styles.accordionTrigger}
            onClick={() => setAdvancedOpen((v) => !v)}
          >
            <span>手动指定主机地址</span>
            {advancedOpen ? <IconChevronDown size={15} /> : <IconChevronRight size={15} />}
          </button>
          {advancedOpen ? (
            <div className={styles.accordionBody}>
              <div className={styles.manualRow}>
                <input
                  className={styles.manualInput}
                  placeholder="http://192.168.1.10:18797"
                  value={remoteDraft}
                  onChange={(e) => setRemoteDraft(e.target.value)}
                />
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  disabled={connectingRemote}
                  onClick={() => void handleConnectRemote()}
                >
                  {connectingRemote ? '连接中…' : '连接'}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </Modal>
  )
}
