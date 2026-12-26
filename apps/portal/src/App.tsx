import clsx from 'clsx'
import { useEffect, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Toaster } from 'sonner'
import { AntigravityParticles } from './components/AntigravityParticles.tsx'
import { AuthModal } from './components/AuthModal.tsx'
import {
  KeyboardMasterStage,
  LlmStudioStage,
  TavernChatStage,
} from './components/ProductShowcases.tsx'
import {
  FREE_TIER_FEATURES,
  GITHUB_KEYBOARDMASTER_URL,
  GITHUB_LLM_STUDIO_URL,
  GITHUB_PROFILE_URL,
  PORTAL_PROJECTS,
  PRO_TIER_FEATURES,
  TAVERN_DOWNLOAD_PACKAGES,
  TAVERN_WEB_URL,
} from './data/projects.ts'
import { usePortalAuth } from './services/portalAuth.ts'
import styles from './App.module.css'

const THEME_STORAGE_KEY = 'lennox.portal.theme.v1'

function resolveInitialTheme(): 'light' | 'dark' {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY)
    if (saved === 'light' || saved === 'dark') return saved
  } catch {
    // ignore
  }
  return 'light'
}

export const App = () => {
  const [theme, setTheme] = useState<'light' | 'dark'>(resolveInitialTheme)

  const user = usePortalAuth((s) => s.user)
  const isPro = usePortalAuth((s) => s.isPro)
  const apiOnline = usePortalAuth((s) => s.apiOnline)
  const openModal = usePortalAuth((s) => s.openModal)
  const initAuth = usePortalAuth((s) => s.init)

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#0b0f17' : '#ffffff')
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme)
    } catch {
      // ignore
    }
  }, [theme])

  useEffect(() => {
    void initAuth()
  }, [initAuth])

  const toggleTheme = () => {
    const next = theme === 'light' ? 'dark' : 'light'
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => unknown
    }
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (doc.startViewTransition && !reduced) {
      doc.startViewTransition(() => setTheme(next))
    } else {
      setTheme(next)
    }
  }

  const displayName = user?.nickname?.trim() || user?.email?.split('@')[0] || ''

  const handleCardPointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    e.currentTarget.style.setProperty('--mx', `${e.clientX - rect.left}px`)
    e.currentTarget.style.setProperty('--my', `${e.clientY - rect.top}px`)
  }

  return (
    <div className={styles.page}>
      <header className={styles.navbar}>
        <div className={styles.scrollProgress} aria-hidden="true" />
        <a href="#top" className={styles.brand}>
          <span className={styles.brandMark} aria-hidden="true">
            L
          </span>
          <span>時東 · Lennox</span>
        </a>

        <nav className={styles.navLinks} aria-label="主导航">
          <a href="#projects" className={styles.navLink}>
            作品
          </a>
          <a href="#download" className={styles.navLink}>
            下载
          </a>
        </nav>

        <div className={styles.navActions}>
          <button
            type="button"
            className={styles.iconBtn}
            title={theme === 'light' ? '深色模式' : '浅色模式'}
            aria-label={theme === 'light' ? '切换深色模式' : '切换浅色模式'}
            onClick={toggleTheme}
          >
            {theme === 'light' ? (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
            ) : (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                <circle cx="12" cy="12" r="5" />
                <path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
              </svg>
            )}
          </button>

          <button
            type="button"
            className={clsx(styles.accountPill, isPro && styles.accountPillPro)}
            onClick={openModal}
          >
            {user ? (
              <>
                <span className={styles.navAvatar} aria-hidden="true">
                  {user.avatar ? (
                    <img src={user.avatar} alt="" className={styles.navAvatarImg} />
                  ) : (
                    displayName.slice(0, 1).toUpperCase()
                  )}
                </span>
                <span className={styles.navUserName}>{displayName}</span>
                {isPro ? <span className={styles.proTag}>PRO</span> : null}
              </>
            ) : (
              <span>登录</span>
            )}
          </button>
        </div>
      </header>

      <main id="top">
        <section className={styles.hero}>
          <AntigravityParticles theme={theme} className={styles.particleCanvas} />
          <div className={styles.heroFadeBottom} />

          <div className={styles.heroInner}>
            <h1 className={clsx(styles.heroTitle, styles.blurFade1)}>
              轻盈、克制
              <br />
              <span className={styles.heroGradient}>本地可控</span>的 AI 工具
            </h1>

            <p className={clsx(styles.heroLead, styles.blurFade2)}>
              独立开发，本地优先。数据始终留在你的设备里。
            </p>

            <div className={clsx(styles.heroCtas, styles.blurFade3)}>
              <a
                href={TAVERN_WEB_URL}
                target="_blank"
                rel="noreferrer"
                className={styles.ctaPrimary}
              >
                <span>打开 TavernChat</span>
                <span aria-hidden="true">→</span>
              </a>
              <a href="#projects" className={styles.ctaSecondary}>
                浏览全部作品
              </a>
            </div>
          </div>
        </section>

        {/* 三款核心作品 Bento 矩阵 */}
        <section id="projects" className={clsx(styles.section, styles.revealSection)}>
          <div className={styles.sectionHeader}>
            <h2 className={styles.sectionTitle}>作品</h2>
          </div>

          <div className={styles.projectGrid}>
            {PORTAL_PROJECTS.map((project) => {
              const unlocked = project.appId === 'tavernchat' && isPro
              return (
                <article
                  key={project.id}
                  onPointerMove={handleCardPointerMove}
                  className={clsx(styles.projectCard, project.featured && styles.projectCardFeatured)}
                >
                  <div className={clsx(project.featured && styles.featuredSplit)}>
                    <div className={styles.featuredMain}>
                      <div className={styles.cardHeaderRow}>
                        <div className={styles.appIdentity}>
                          {project.iconType === 'image' ? (
                            <img
                              src={project.iconValue}
                              alt=""
                              width={44}
                              height={44}
                              loading="lazy"
                              decoding="async"
                              className={styles.appIconImg}
                            />
                          ) : (
                            <span className={styles.appIconLetter} aria-hidden="true">
                              {project.iconValue}
                            </span>
                          )}
                          <div>
                            <h3 className={styles.projectName}>
                              <span>{project.name}</span>
                              {unlocked ? <span className={styles.proTag}>PRO</span> : null}
                            </h3>
                            <p className={styles.tagline}>{project.tagline}</p>
                          </div>
                        </div>

                        <span
                          className={clsx(
                            styles.statusPill,
                            project.badgeTone === 'live' ? styles.statusLive : styles.statusOss
                          )}
                        >
                          {project.badge}
                        </span>
                      </div>

                      <div className={styles.platformRow}>
                        {project.tags.map((tag) => (
                          <span key={tag} className={styles.platformTag}>
                            {tag}
                          </span>
                        ))}
                      </div>

                      {project.id === 'llm-studio' ? <LlmStudioStage /> : null}
                      {project.id === 'keyboardmaster' ? <KeyboardMasterStage /> : null}

                      <div className={styles.cardActions}>
                        <a
                          href={project.primaryCta.href}
                          target={project.primaryCta.external ? '_blank' : undefined}
                          rel={project.primaryCta.external ? 'noreferrer' : undefined}
                          className={styles.cardBtnPrimary}
                        >
                          {project.primaryCta.label}
                          {project.primaryCta.external ? <span aria-hidden="true">↗</span> : null}
                        </a>
                        {project.secondaryCta ? (
                          <a
                            href={project.secondaryCta.href}
                            target={project.secondaryCta.external ? '_blank' : undefined}
                            rel={project.secondaryCta.external ? 'noreferrer' : undefined}
                            className={styles.cardBtn}
                          >
                            {project.secondaryCta.label}
                          </a>
                        ) : null}
                        {project.tertiaryCta ? (
                          <a
                            href={project.tertiaryCta.href}
                            target={project.tertiaryCta.external ? '_blank' : undefined}
                            rel={project.tertiaryCta.external ? 'noreferrer' : undefined}
                            className={styles.cardBtnGhost}
                          >
                            {project.tertiaryCta.label}
                          </a>
                        ) : null}
                        {project.appId === 'tavernchat' && !unlocked ? (
                          <button type="button" className={styles.cardBtnGhost} onClick={openModal}>
                            兑换激活码
                          </button>
                        ) : null}
                      </div>
                    </div>

                    {project.featured ? (
                      <div className={styles.featuredPreview}>
                        <TavernChatStage />
                      </div>
                    ) : null}
                  </div>
                </article>
              )
            })}
          </div>
        </section>

        {/* TavernChat 下载与版本 */}
        <section id="download" className={clsx(styles.section, styles.revealSection)}>
          <div className={styles.sectionHeader}>
            <h2 className={styles.sectionTitle}>TavernChat 下载与版本</h2>
          </div>

          <div className={styles.downloadStrip}>
            {TAVERN_DOWNLOAD_PACKAGES.map((pkg) => (
              <a
                key={pkg.id}
                href={pkg.href}
                target={pkg.external ? '_blank' : undefined}
                rel={pkg.external ? 'noreferrer' : undefined}
                className={styles.downloadCard}
              >
                <div className={styles.downloadMeta}>
                  <span className={styles.downloadName}>{pkg.name}</span>
                  <span className={styles.downloadBadge}>{pkg.badge}</span>
                </div>
                <span className={styles.downloadLinkText}>{pkg.ctaLabel} ↗</span>
              </a>
            ))}
          </div>

          <div className={styles.tierGrid}>
            <div className={styles.tierCard}>
              <div className={styles.tierHead}>
                <span className={styles.tierName}>体验版</span>
                <span className={styles.tierPrice}>免费</span>
              </div>
              <ul className={styles.featureList}>
                {FREE_TIER_FEATURES.map((item) => (
                  <li key={item}>
                    <span className={styles.checkIcon} aria-hidden="true">
                      ✓
                    </span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className={clsx(styles.tierCard, styles.tierCardPro)}>
              <div className={styles.tierHead}>
                <span className={styles.tierName}>Pro 买断版</span>
                <span className={styles.tierPricePro}>永久买断</span>
              </div>
              <ul className={styles.featureList}>
                {PRO_TIER_FEATURES.map((item) => (
                  <li key={item}>
                    <span className={clsx(styles.checkIcon, styles.checkIconPro)} aria-hidden="true">
                      ✓
                    </span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
              <div className={styles.tierFooter}>
                {isPro ? (
                  <span className={styles.unlockedNotice}>已解锁 · {displayName}</span>
                ) : (
                  <button type="button" className={styles.cardBtnPrimary} onClick={openModal}>
                    {user ? '兑换激活码' : '登录 / 兑换'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className={styles.footer}>
        <div className={styles.footerInner}>
          <span>© {new Date().getFullYear()} 時東 · 13022912.xyz</span>
          <div className={styles.footerLinks}>
            <a href={TAVERN_WEB_URL} target="_blank" rel="noreferrer">
              TavernChat
            </a>
            <a href={GITHUB_LLM_STUDIO_URL} target="_blank" rel="noreferrer">
              LLM Studio
            </a>
            <a href={GITHUB_KEYBOARDMASTER_URL} target="_blank" rel="noreferrer">
              KeyboardMaster
            </a>
            <a href={GITHUB_PROFILE_URL} target="_blank" rel="noreferrer">
              GitHub
            </a>
            <span className={styles.apiBadge} title={apiOnline === false ? '服务离线' : '服务正常'}>
              <span
                className={styles.statusDot}
                style={{
                  background: apiOnline === false ? '#ef4444' : '#10b981',
                }}
              />
            </span>
          </div>
        </div>
      </footer>

      <AuthModal />
      <Toaster position="top-center" theme={theme} richColors />
    </div>
  )
}
