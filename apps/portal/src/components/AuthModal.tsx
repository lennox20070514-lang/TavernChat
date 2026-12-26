import clsx from 'clsx'
import { OTPInput, REGEXP_ONLY_DIGITS } from 'input-otp'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { normalizeRedeemCode } from '@tavern-chat/core'
import { usePortalAuth } from '../services/portalAuth.ts'
import { resizeAvatarFile } from '../utils/avatar.ts'
import styles from './AuthModal.module.css'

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

export const AuthModal = () => {
  const open = usePortalAuth((s) => s.modalOpen)
  const close = usePortalAuth((s) => s.closeModal)
  const user = usePortalAuth((s) => s.user)
  const isPro = usePortalAuth((s) => s.isPro)
  const devices = usePortalAuth((s) => s.devices)
  const maxDevices = usePortalAuth((s) => s.maxDevices)
  const busy = usePortalAuth((s) => s.busy)
  const error = usePortalAuth((s) => s.error)
  const notice = usePortalAuth((s) => s.notice)
  const pendingReplace = usePortalAuth((s) => s.pendingReplace)

  const sendCode = usePortalAuth((s) => s.sendCode)
  const verifyCode = usePortalAuth((s) => s.verifyCode)
  const loginWithPassword = usePortalAuth((s) => s.loginWithPassword)
  const replaceDevice = usePortalAuth((s) => s.replaceDevice)
  const cancelReplace = usePortalAuth((s) => s.cancelReplace)
  const refresh = usePortalAuth((s) => s.refresh)
  const updateProfile = usePortalAuth((s) => s.updateProfile)
  const saveAccountPassword = usePortalAuth((s) => s.setPassword)
  const redeemCode = usePortalAuth((s) => s.redeemCode)
  const revokeDevice = usePortalAuth((s) => s.revokeDevice)
  const logout = usePortalAuth((s) => s.logout)
  const clearMessages = usePortalAuth((s) => s.clearMessages)

  const avatarFileRef = useRef<HTMLInputElement>(null)
  const [view, setView] = useState<AuthView>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [otp, setOtp] = useState('')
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
  const [confirmDeviceId, setConfirmDeviceId] = useState<string | null>(null)
  const [confirmLogout, setConfirmLogout] = useState(false)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, close])

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [cooldown])

  useEffect(() => {
    if (notice) toast.success(notice)
  }, [notice])

  if (!open) return null

  const displayName = user?.nickname?.trim() || user?.email?.split('@')[0] || '旅人'

  const switchView = (next: AuthView) => {
    setView(next)
    setNeedSetPasswordHint(false)
    clearMessages()
  }

  const handleSend = async () => {
    const res = await sendCode(email)
    if (res.ok) setCooldown(res.cooldownSec ?? 45)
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
    if (busy || !email.trim() || otp.length !== 6 || newPassword.length < 6) return
    if (await verifyCode(email, otp, newPassword)) {
      setOtp('')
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
    const ok = await saveAccountPassword(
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
      const dataUrl = await resizeAvatarFile(file, 160, 0.82)
      await updateProfile({ avatar: dataUrl })
    } catch {
      // ignore read failure
    }
  }

  const handleRedeem = async (e?: FormEvent) => {
    e?.preventDefault()
    if (await redeemCode(codeDraft)) {
      setCodeDraft('')
      setShowRedeemWhenPro(false)
    }
  }

  const jumpToDownload = () => {
    close()
    window.setTimeout(() => {
      document.getElementById('download')?.scrollIntoView({ behavior: 'smooth' })
    }, 80)
  }

  const heroTitle =
    view === 'login' ? '登录账号' : view === 'register' ? '创建账号' : '重置密码'
  const heroSub =
    view === 'login'
      ? '使用邮箱与密码登录'
      : view === 'register'
        ? '验证邮箱后直接设置登录密码'
        : '验证邮箱后设置新的登录密码'

  return (
    <div
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-label="账号"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className={styles.dialog}>
        <button type="button" className={styles.closeBtn} onClick={close} aria-label="关闭">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>

        <div className={clsx(styles.body, !user && styles.bodyAuth)}>
          {!user ? <div className={styles.ambientGlow} aria-hidden="true" /> : null}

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
            pendingReplace ? (
              <div className={styles.block}>
                <div className={styles.sectionHeading}>设备数量已达上限</div>
                <div className={styles.authSub}>
                  已达 {pendingReplace.maxDevices} 台设备上限，移除一台旧设备后即可继续登录
                </div>
                <div className={styles.deviceList}>
                  {pendingReplace.devices.map((d) => (
                    <div key={d.id} className={styles.deviceItem}>
                      <span className={styles.deviceName}>{d.deviceName}</span>
                      <button
                        type="button"
                        className={clsx(styles.embeddedBtn, styles.embeddedBtnSolid)}
                        disabled={busy}
                        onClick={() => void replaceDevice(d.id)}
                      >
                        替换登录
                      </button>
                    </div>
                  ))}
                </div>
                <div>
                  <button type="button" className={styles.btnGhost} onClick={cancelReplace}>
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
                        onClick={() => void handleSend()}
                      >
                        {cooldown > 0 ? `${cooldown}s` : '获取验证码'}
                      </button>
                    </label>

                    <div className={styles.otpSection}>
                      <div className={styles.otpHeader}>
                        <FieldIconShield />
                        <span>6 位邮箱验证码</span>
                      </div>
                      <OTPInput
                        maxLength={6}
                        pattern={REGEXP_ONLY_DIGITS}
                        autoComplete="one-time-code"
                        value={otp}
                        onChange={(val) => setOtp(val.replace(/\D/g, '').slice(0, 6))}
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
                      disabled={busy || !email.trim() || otp.length !== 6 || newPassword.length < 6}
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
                <div className={styles.identity}>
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
                      <div className={styles.nameEditRow}>
                        <input
                          className={styles.nameInput}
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
                          保存
                        </button>
                      </div>
                    ) : (
                      <div className={styles.nameRow}>
                        <span className={styles.nickname}>{displayName}</span>
                        <button
                          type="button"
                          className={styles.editIconBtn}
                          title="修改昵称"
                          aria-label="修改昵称"
                          onClick={() => {
                            setNameDraft(displayName)
                            setEditingName(true)
                          }}
                        >
                          <svg
                            width="13"
                            height="13"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="M12 20h9" />
                            <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                          </svg>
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
                        placeholder={
                          user.hasPassword ? '新密码（6 位以上）' : '设置密码（6 位以上）'
                        }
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
                    {!isPro ? (
                      <button type="button" className={styles.linkBtn} onClick={jumpToDownload}>
                        查看 Pro 权益 →
                      </button>
                    ) : null}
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
                      {confirmDeviceId === d.id ? (
                        <div style={{ display: 'inline-flex', gap: 6 }}>
                          <button
                            type="button"
                            className={styles.btnGhost}
                            disabled={busy}
                            onClick={() => setConfirmDeviceId(null)}
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            className={clsx(styles.btnGhost, styles.btnDangerGhost)}
                            disabled={busy}
                            onClick={() => {
                              setConfirmDeviceId(null)
                              void revokeDevice(d.id)
                            }}
                          >
                            {d.isCurrent ? '确认并退出' : '确认移除'}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className={clsx(styles.btnGhost, styles.btnDangerGhost)}
                          disabled={busy}
                          onClick={() => setConfirmDeviceId(d.id)}
                        >
                          移除
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className={styles.footerRow}>
                <button
                  type="button"
                  className={styles.btnGhost}
                  disabled={busy}
                  onClick={() => void refresh(false)}
                >
                  刷新状态
                </button>
                {confirmLogout ? (
                  <div style={{ display: 'inline-flex', gap: 6 }}>
                    <button
                      type="button"
                      className={styles.btnGhost}
                      disabled={busy}
                      onClick={() => setConfirmLogout(false)}
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      className={clsx(styles.btnGhost, styles.btnDangerGhost)}
                      disabled={busy}
                      onClick={() => {
                        setConfirmLogout(false)
                        void logout()
                      }}
                    >
                      确认退出
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className={clsx(styles.btnGhost, styles.btnDangerGhost)}
                    disabled={busy}
                    onClick={() => setConfirmLogout(true)}
                  >
                    退出登录
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
