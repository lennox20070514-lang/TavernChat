import clsx from 'clsx'
import { OTPInput, REGEXP_ONLY_DIGITS } from 'input-otp'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { normalizeRedeemCode } from '@tavern-chat/core'
import { BUILTIN_PORTAL_HOME_URL, useAccountStore } from '../../services/account.ts'
import { useAppStore } from '../../services/store.ts'
import { resizeImageFileToAvatarDataUrl } from '../../utils/defaultAvatars.ts'
import { saveFileBlob } from '../../utils/fileSave.ts'
import {
  IconCheck,
  IconEdit,
  IconExternalLink,
  IconLogOut,
  IconRefresh,
  IconSparkles,
} from '../base/icons.tsx'
import { confirmDialog } from '../base/ConfirmDialog.tsx'
import { Modal } from '../base/Modal.tsx'
import styles from './AccountModal.module.css'

type AuthView = 'login' | 'register' | 'reset'

const FieldIconMail = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="5" width="18" height="14" rx="3" />
    <path d="m3 7 9 6 9-6" />
  </svg>
)

const FieldIconLock = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="4" y="11" width="16" height="10" rx="2.5" />
    <path d="M8 11V7.5a4 4 0 0 1 8 0V11" />
  </svg>
)

const FieldIconShield = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 3 5 6v6c0 4.5 3 7.8 7 9 4-1.2 7-4.5 7-9V6l-7-3Z" />
    <path d="m9.5 12 1.8 1.8 3.7-3.8" />
  </svg>
)

const FieldIconKey = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="8" cy="15" r="4" />
    <path d="m10.85 12.15 8.15-8.15M16 7l2.5 2.5M19 4l2 2" />
  </svg>
)

const FieldIconEye = ({ shown }: { shown: boolean }) =>
  shown ? (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-6 0-10-8-10-8a19.7 19.7 0 0 1 5.06-5.94" />
      <path d="M9.9 4.24A10.94 10.94 0 0 1 12 4c6 0 10 8 10 8a19.7 19.7 0 0 1-2.16 3.19" />
      <path d="m1 1 22 22" />
    </svg>
  ) : (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 12s3.8-7 10-7 10 7 10 7-3.8 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  )

export const AccountPanel = ({ onSkip }: { onSkip?: () => void }) => {
  const user = useAccountStore((s) => s.user)
  const isPro = useAccountStore((s) => s.isPro)
  const devices = useAccountStore((s) => s.devices)
  const maxDevices = useAccountStore((s) => s.maxDevices)
  const busy = useAccountStore((s) => s.busy)
  const error = useAccountStore((s) => s.error)
  const notice = useAccountStore((s) => s.notice)
  const devCodeHint = useAccountStore((s) => s.devCodeHint)
  const pendingDeviceReplace = useAccountStore((s) => s.pendingDeviceReplace)
  const modalPromptReason = useAccountStore((s) => s.modalPromptReason)

  const sendLoginCode = useAccountStore((s) => s.sendLoginCode)
  const verifyLoginCode = useAccountStore((s) => s.verifyLoginCode)
  const loginWithPassword = useAccountStore((s) => s.loginWithPassword)
  const replaceDeviceAndLogin = useAccountStore((s) => s.replaceDeviceAndLogin)
  const cancelDeviceReplace = useAccountStore((s) => s.cancelDeviceReplace)
  const refreshSession = useAccountStore((s) => s.refreshSession)
  const updateProfile = useAccountStore((s) => s.updateProfile)
  const setAccountPassword = useAccountStore((s) => s.setAccountPassword)
  const redeemCode = useAccountStore((s) => s.redeemCode)
  const revokeDevice = useAccountStore((s) => s.revokeDevice)
  const logout = useAccountStore((s) => s.logout)
  const clearMessages = useAccountStore((s) => s.clearMessages)

  const avatarFileRef = useRef<HTMLInputElement>(null)
  const [view, setView] = useState<AuthView>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [otpCode, setOtpCode] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [showNewPassword, setShowNewPassword] = useState(false)
  const [needSetPasswordHint, setNeedSetPasswordHint] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  const [codeDraft, setCodeDraft] = useState('')
  const [editingName, setEditingName] = useState(false)
  const [nameDraft, setNameDraft] = useState('')
  const [editingPassword, setEditingPassword] = useState(false)
  const [currentPasswordDraft, setCurrentPasswordDraft] = useState('')
  const [nextPasswordDraft, setNextPasswordDraft] = useState('')
  const [showEditPasswordText, setShowEditPasswordText] = useState(false)
  const [showRedeemWhenPro, setShowRedeemWhenPro] = useState(false)

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [cooldown])

  const switchView = (next: AuthView) => {
    setView(next)
    setNeedSetPasswordHint(false)
    clearMessages()
  }

  const handleSendCode = async () => {
    const res = await sendLoginCode(email)
    if (res.ok) {
      setCooldown(res.cooldownSec ?? 45)
      if (res.devCode) setOtpCode(res.devCode)
    }
  }

  const handlePasswordLoginSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || !email.trim() || !password) return
    setNeedSetPasswordHint(false)
    const res = await loginWithPassword(email, password)
    if (res.ok) {
      setPassword('')
    } else if (res.code === 'PASSWORD_NOT_SET') {
      setNeedSetPasswordHint(true)
    }
  }

  const handleOtpPasswordSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || !email.trim() || otpCode.length !== 6 || newPassword.length < 6) return
    const ok = await verifyLoginCode(email, otpCode, newPassword)
    if (ok) {
      setOtpCode('')
      setNewPassword('')
      setView('login')
    }
  }

  const handleSaveNickname = async () => {
    const trimmed = nameDraft.trim()
    if (!trimmed || trimmed === user?.nickname) {
      setEditingName(false)
      return
    }
    if (await updateProfile({ nickname: trimmed })) {
      setEditingName(false)
    }
  }

  const handleSavePassword = async (e?: FormEvent) => {
    e?.preventDefault()
    const ok = await setAccountPassword(
      nextPasswordDraft,
      user?.hasPassword ? currentPasswordDraft : undefined
    )
    if (ok) {
      setEditingPassword(false)
      setCurrentPasswordDraft('')
      setNextPasswordDraft('')
    }
  }

  const handlePickAvatar = async (file: File) => {
    try {
      const dataUrl = await resizeImageFileToAvatarDataUrl(file, 160, 0.82)
      await updateProfile({ avatar: dataUrl })
    } catch {
      // 忽略读取异常
    }
  }

  const handleRedeem = async (e?: FormEvent) => {
    e?.preventDefault()
    if (await redeemCode(codeDraft)) {
      setCodeDraft('')
      setShowRedeemWhenPro(false)
    }
  }

  const displayName = user?.nickname?.trim() || user?.email?.split('@')[0] || '旅人'

  const heroTitle =
    view === 'login' ? '登录 TavernChat' : view === 'register' ? '创建账号' : '重置密码'
  const heroSub =
    view === 'login'
      ? '使用邮箱与密码登录'
      : view === 'register'
        ? '验证邮箱后直接设置登录密码'
        : '验证邮箱后设置新的登录密码'

  return (
    <div className={clsx(styles.panel, !user && styles.panelAuth)}>
      {!user ? <div className={styles.ambientGlow} aria-hidden="true" /> : null}

      {modalPromptReason && !isPro ? (
        <div className={styles.promptBanner}>
          <IconSparkles size={15} className={styles.promptIcon} />
          <span>{modalPromptReason}</span>
        </div>
      ) : null}

      {error ? (
        <div className={styles.errorBox} role="alert">
          <span>{error}</span>
          {needSetPasswordHint ? (
            <button
              type="button"
              className={styles.errorAction}
              onClick={() => switchView('reset')}
            >
              前往设置密码 →
            </button>
          ) : null}
        </div>
      ) : null}
      {notice ? (
        <div className={styles.noticeBox} role="status">
          {notice}
        </div>
      ) : null}

      {!user ? (
        pendingDeviceReplace ? (
          <div className={styles.block}>
            <div className={styles.sectionHeading}>设备数量已达上限</div>
            <div className={styles.authSub}>
              已达 {pendingDeviceReplace.maxDevices} 台设备上限，移除一台旧设备后即可继续登录
            </div>
            <div className={styles.deviceList}>
              {pendingDeviceReplace.devices.map((d) => (
                <div key={d.id} className={styles.deviceItem}>
                  <span className={styles.deviceName}>{d.deviceName}</span>
                  <button
                    type="button"
                    className={clsx(styles.embeddedBtn, styles.embeddedBtnSolid)}
                    disabled={busy}
                    onClick={() => void replaceDeviceAndLogin(d.id)}
                  >
                    替换登录
                  </button>
                </div>
              ))}
            </div>
            <div>
              <button type="button" className={styles.btnGhost} onClick={cancelDeviceReplace}>
                返回
              </button>
            </div>
          </div>
        ) : (
          <div key={view} className={styles.authForm}>
            <div className={styles.heroHead}>
              <div className={styles.brandMark} aria-hidden="true">
                T
              </div>
              <h2 className={styles.heroTitle}>{heroTitle}</h2>
              <p className={styles.heroSub}>{heroSub}</p>
            </div>

            {view === 'login' ? (
              <form className={styles.fieldStack} onSubmit={(e) => void handlePasswordLoginSubmit(e)} noValidate>
                <label className={styles.fieldShell}>
                  <span className={styles.fieldIcon}>
                    <FieldIconMail />
                  </span>
                  <input
                    className={styles.fieldInput}
                    type="email"
                    autoComplete="email"
                    autoCapitalize="none"
                    spellCheck={false}
                    enterKeyHint="next"
                    placeholder="电子邮箱"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value)
                      if (error) clearMessages()
                    }}
                  />
                </label>

                <label className={styles.fieldShell}>
                  <span className={styles.fieldIcon}>
                    <FieldIconLock />
                  </span>
                  <input
                    className={styles.fieldInput}
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    enterKeyHint="done"
                    placeholder="登录密码"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value)
                      if (error) clearMessages()
                    }}
                  />
                  <button
                    type="button"
                    className={styles.eyeBtn}
                    tabIndex={-1}
                    aria-label={showPassword ? '隐藏密码' : '显示密码'}
                    onClick={() => setShowPassword((v) => !v)}
                  >
                    <FieldIconEye shown={showPassword} />
                  </button>
                </label>

                <button
                  type="submit"
                  className={styles.submitBtn}
                  disabled={busy || !email.trim() || !password}
                >
                  {busy ? '登录中…' : '登录'}
                </button>

                <div className={styles.authSplitLinks}>
                  <span className={styles.linkMuted}>
                    没有账号？
                    <button
                      type="button"
                      className={styles.accentLink}
                      onClick={() => switchView('register')}
                    >
                      立即注册
                    </button>
                  </span>
                  <button
                    type="button"
                    className={styles.subtleLink}
                    onClick={() => switchView('reset')}
                  >
                    忘记密码？
                  </button>
                </div>
              </form>
            ) : (
              <form className={styles.fieldStack} onSubmit={(e) => void handleOtpPasswordSubmit(e)} noValidate>
                <label className={styles.fieldShell}>
                  <span className={styles.fieldIcon}>
                    <FieldIconMail />
                  </span>
                  <input
                    className={styles.fieldInput}
                    type="email"
                    autoComplete="email"
                    autoCapitalize="none"
                    spellCheck={false}
                    enterKeyHint="next"
                    placeholder="电子邮箱"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value)
                      if (error) clearMessages()
                    }}
                  />
                  <button
                    type="button"
                    className={styles.embeddedBtn}
                    disabled={busy || cooldown > 0 || !email.trim()}
                    onClick={() => void handleSendCode()}
                  >
                    {cooldown > 0 ? `${cooldown}s` : '获取验证码'}
                  </button>
                </label>

                {devCodeHint ? (
                  <div className={styles.devCodeBar}>
                    <span>测试验证码：{devCodeHint}</span>
                    <button
                      type="button"
                      className={styles.embeddedBtn}
                      onClick={() => setOtpCode(devCodeHint)}
                    >
                      填入
                    </button>
                  </div>
                ) : null}

                <div className={styles.otpSection}>
                  <div className={styles.otpHeader}>
                    <FieldIconShield />
                    <span>6 位邮箱验证码</span>
                  </div>
                  <OTPInput
                    maxLength={6}
                    pattern={REGEXP_ONLY_DIGITS}
                    autoComplete="one-time-code"
                    value={otpCode}
                    onChange={(val) => setOtpCode(val.replace(/\D/g, '').slice(0, 6))}
                    containerClassName={styles.otpContainer}
                    render={({ slots }) => (
                      <div className={styles.otpSlots}>
                        {slots.map((slot, idx) => (
                          <div
                            key={idx}
                            className={clsx(
                              styles.otpSlot,
                              slot.isActive && styles.otpSlotActive,
                              slot.char && styles.otpSlotFilled
                            )}
                          >
                            {slot.char ?? ''}
                            {slot.hasFakeCaret ? <span className={styles.otpCaret} /> : null}
                          </div>
                        ))}
                      </div>
                    )}
                  />
                </div>

                <label className={styles.fieldShell}>
                  <span className={styles.fieldIcon}>
                    <FieldIconLock />
                  </span>
                  <input
                    className={styles.fieldInput}
                    type={showNewPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    enterKeyHint="done"
                    placeholder={
                      view === 'register' ? '设置登录密码（6 位以上）' : '设置新密码（6 位以上）'
                    }
                    value={newPassword}
                    onChange={(e) => {
                      setNewPassword(e.target.value)
                      if (error) clearMessages()
                    }}
                  />
                  <button
                    type="button"
                    className={styles.eyeBtn}
                    tabIndex={-1}
                    aria-label={showNewPassword ? '隐藏密码' : '显示密码'}
                    onClick={() => setShowNewPassword((v) => !v)}
                  >
                    <FieldIconEye shown={showNewPassword} />
                  </button>
                </label>

                <button
                  type="submit"
                  className={styles.submitBtn}
                  disabled={busy || !email.trim() || otpCode.length !== 6 || newPassword.length < 6}
                >
                  {busy ? '提交中…' : view === 'register' ? '注册并登录' : '重置并登录'}
                </button>

                <div className={styles.authFootRow}>
                  <span className={styles.linkMuted}>
                    {view === 'register' ? '已有账号？' : '想起密码了？'}
                    <button
                      type="button"
                      className={styles.accentLink}
                      onClick={() => switchView('login')}
                    >
                      返回登录
                    </button>
                  </span>
                </div>
              </form>
            )}

            {onSkip ? (
              <div className={styles.skipRow}>
                <button type="button" className={styles.skipBtn} onClick={onSkip}>
                  暂不登录，先免费体验
                </button>
              </div>
            ) : null}
          </div>
        )
      ) : (
        <>
          <div className={styles.signedInTitle}>账号</div>

          <input
            ref={avatarFileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void handlePickAvatar(f)
              e.target.value = ''
            }}
          />

          <div className={styles.profileCard}>
            <div className={styles.profileLeft}>
              <button
                type="button"
                className={styles.avatarBtn}
                title="点击更换头像"
                disabled={busy}
                onClick={() => avatarFileRef.current?.click()}
              >
                {user.avatar ? (
                  <img src={user.avatar} alt={displayName} className={styles.avatarImg} />
                ) : (
                  displayName.slice(0, 1).toUpperCase()
                )}
                <span className={styles.avatarOverlay}>换头像</span>
              </button>

              <div className={styles.profileMeta}>
                {editingName ? (
                  <div className={styles.nicknameEditRow}>
                    <input
                      className={styles.nicknameInput}
                      autoFocus
                      maxLength={24}
                      value={nameDraft}
                      onChange={(e) => setNameDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleSaveNickname()
                        if (e.key === 'Escape') setEditingName(false)
                      }}
                    />
                    <button
                      type="button"
                      className={clsx(styles.embeddedBtn, styles.embeddedBtnSolid)}
                      disabled={busy || !nameDraft.trim()}
                      onClick={() => void handleSaveNickname()}
                    >
                      <IconCheck size={13} />
                    </button>
                  </div>
                ) : (
                  <div className={styles.nameRow}>
                    <span className={styles.nickname}>{displayName}</span>
                    <button
                      type="button"
                      className={styles.inlineEditBtn}
                      title="修改昵称"
                      aria-label="修改昵称"
                      onClick={() => {
                        setNameDraft(displayName)
                        setEditingName(true)
                      }}
                    >
                      <IconEdit size={13} />
                    </button>
                  </div>
                )}
                <div className={styles.emailSub}>{user.email}</div>
              </div>
            </div>

            <span className={clsx(styles.tierPill, isPro ? styles.tierPro : styles.tierFree)}>
              {isPro ? 'PRO 永久版' : '体验版'}
            </span>
          </div>

          <div className={styles.securityBox}>
            <div className={styles.securityRow}>
              <div className={styles.deviceInfo}>
                <span className={styles.deviceName}>登录密码</span>
                <span className={clsx(styles.pwState, user.hasPassword && styles.pwStateSet)}>
                  {user.hasPassword ? '已设置' : '未设置'}
                </span>
              </div>
              <button
                type="button"
                className={styles.btnGhost}
                disabled={busy}
                onClick={() => {
                  setEditingPassword((prev) => !prev)
                  setCurrentPasswordDraft('')
                  setNextPasswordDraft('')
                  clearMessages()
                }}
              >
                {editingPassword ? '取消' : user.hasPassword ? '修改密码' : '设置密码'}
              </button>
            </div>

            {editingPassword ? (
              <form className={styles.pwForm} onSubmit={(e) => void handleSavePassword(e)} noValidate>
                {user.hasPassword ? (
                  <label className={styles.fieldShellCompact}>
                    <span className={styles.fieldIcon}>
                      <FieldIconLock />
                    </span>
                    <input
                      className={styles.fieldInput}
                      type={showEditPasswordText ? 'text' : 'password'}
                      autoComplete="current-password"
                      placeholder="当前密码"
                      value={currentPasswordDraft}
                      onChange={(e) => setCurrentPasswordDraft(e.target.value)}
                    />
                  </label>
                ) : null}
                <label className={styles.fieldShellCompact}>
                  <span className={styles.fieldIcon}>
                    <FieldIconLock />
                  </span>
                  <input
                    className={styles.fieldInput}
                    type={showEditPasswordText ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder={user.hasPassword ? '新密码（6 位以上）' : '设置密码（6 位以上）'}
                    value={nextPasswordDraft}
                    onChange={(e) => setNextPasswordDraft(e.target.value)}
                  />
                  <button
                    type="button"
                    className={styles.eyeBtn}
                    tabIndex={-1}
                    aria-label={showEditPasswordText ? '隐藏密码' : '显示密码'}
                    onClick={() => setShowEditPasswordText((v) => !v)}
                  >
                    <FieldIconEye shown={showEditPasswordText} />
                  </button>
                  <button
                    type="submit"
                    className={clsx(styles.embeddedBtn, styles.embeddedBtnSolid)}
                    disabled={
                      busy ||
                      nextPasswordDraft.length < 6 ||
                      (Boolean(user.hasPassword) && !currentPasswordDraft)
                    }
                  >
                    保存
                  </button>
                </label>
              </form>
            ) : null}
          </div>

          {!isPro || showRedeemWhenPro ? (
            <form className={styles.block} onSubmit={(e) => void handleRedeem(e)} noValidate>
              <div className={styles.blockHeader}>
                <span className={styles.blockTitle}>兑换激活码</span>
                <a
                  href={`${BUILTIN_PORTAL_HOME_URL.replace(/\/+$/, '')}/#download`}
                  target="_blank"
                  rel="noreferrer"
                  className={styles.portalLink}
                >
                  <span>了解 Pro 权益</span>
                  <IconExternalLink size={12} />
                </a>
              </div>
              <label className={styles.fieldShellCompact}>
                <span className={styles.fieldIcon}>
                  <FieldIconKey />
                </span>
                <input
                  className={clsx(styles.fieldInput, styles.inputMono)}
                  placeholder="TC-XXXX-XXXX-XXXX"
                  value={codeDraft}
                  onChange={(e) => setCodeDraft(e.target.value)}
                  onBlur={() => {
                    if (codeDraft.trim()) setCodeDraft(normalizeRedeemCode(codeDraft))
                  }}
                />
                <button
                  type="submit"
                  className={clsx(styles.embeddedBtn, styles.embeddedBtnSolid)}
                  disabled={busy || !codeDraft.trim()}
                >
                  激活
                </button>
              </label>
            </form>
          ) : null}

          <div className={styles.block}>
            <div className={styles.blockHeader}>
              <span className={styles.blockTitle}>
                已授权设备（{devices.length} / {maxDevices}）
              </span>
              {isPro && !showRedeemWhenPro ? (
                <button
                  type="button"
                  className={styles.btnGhost}
                  onClick={() => setShowRedeemWhenPro(true)}
                >
                  兑换激活码
                </button>
              ) : null}
            </div>
            <div className={styles.deviceList}>
              {devices.map((d) => (
                <div key={d.id} className={styles.deviceItem}>
                  <div className={styles.deviceInfo}>
                    <span className={styles.deviceName}>{d.deviceName}</span>
                    {d.isCurrent ? <span className={styles.currentTag}>当前</span> : null}
                  </div>
                  <button
                    type="button"
                    className={clsx(styles.btnGhost, styles.btnDangerGhost)}
                    disabled={busy}
                    onClick={async () => {
                      const ok = await confirmDialog({
                        title: d.isCurrent ? '移除当前设备并退出登录？' : `移除设备「${d.deviceName}」？`,
                        description: d.isCurrent
                          ? '移除后当前设备将立即退出登录，本机聊天与卡牌数据不会丢失。'
                          : '该设备将需要重新登录才能同步授权状态。',
                        confirmLabel: '确认移除',
                        tone: 'danger',
                      })
                      if (ok) void revokeDevice(d.id)
                    }}
                  >
                    移除
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className={styles.footerBar}>
            <button
              type="button"
              className={styles.btnGhost}
              disabled={busy}
              onClick={() => void refreshSession(false)}
            >
              <IconRefresh size={13} />
              <span>刷新状态</span>
            </button>
            <button
              type="button"
              className={clsx(styles.btnGhost, styles.btnDangerGhost)}
              disabled={busy}
              onClick={async () => {
                const ok = await confirmDialog({
                  title: '退出当前账号？',
                  description: '退出登录不会删除本机保存的任何角色卡或对话记录。',
                  confirmLabel: '退出登录',
                  tone: 'danger',
                })
                if (ok) void logout()
              }}
            >
              <IconLogOut size={13} />
              <span>退出登录</span>
            </button>
          </div>
        </>
      )}
    </div>
  )
}

export const AccountModal = () => {
  const open = useAccountStore((s) => s.modalOpen)
  const close = useAccountStore((s) => s.closeAccountModal)

  return (
    <Modal open={open} title="账号" size="sm" hideHeader onClose={close}>
      <AccountPanel onSkip={close} />
    </Modal>
  )
}

export const AccountGateScreen = () => {
  const exportFullBackupJson = useAppStore((s) => s.exportFullBackupJson)
  const showToast = useAppStore((s) => s.showToast)
  const sessionsCount = useAppStore((s) => s.sessions.length)

  const handleSafeBackup = async () => {
    const json = await exportFullBackupJson()
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
    const res = await saveFileBlob(
      blob,
      `tavernchat-backup-${new Date().toISOString().slice(0, 10)}.json`
    )
    if (res !== 'cancelled') showToast('已导出本机备份', 'success')
  }

  return (
    <div className={styles.gateBackdrop}>
      <div className={styles.gateCard}>
        <AccountPanel />

        {sessionsCount > 0 ? (
          <div className={styles.gateFooter}>
            <button type="button" className={styles.btnGhost} onClick={() => void handleSafeBackup()}>
              导出本机备份
            </button>
          </div>
        ) : null}
      </div>
    </div>
  )
}
