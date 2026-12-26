export type PortalProject = {
  id: string
  appId?: string
  name: string
  tagline: string
  badge: string
  badgeTone: 'live' | 'oss'
  iconType: 'letter' | 'image'
  iconValue: string
  tags: string[]
  featured?: boolean
  primaryCta: { label: string; href: string; external?: boolean }
  secondaryCta?: { label: string; href: string; external?: boolean }
  tertiaryCta?: { label: string; href: string; external?: boolean }
}

export type DownloadPackage = {
  id: string
  name: string
  badge: string
  href: string
  ctaLabel: string
  external: boolean
}

export const TAVERN_WEB_URL =
  typeof __PORTAL_TAVERN_WEB_URL__ !== 'undefined'
    ? __PORTAL_TAVERN_WEB_URL__
    : 'https://tavern.13022912.xyz'

export const GITHUB_PROFILE_URL = 'https://github.com/lennox20070514-lang'
export const GITHUB_TAVERN_URL = 'https://github.com/lennox20070514-lang/TavernChat'
export const GITHUB_RELEASES_URL = 'https://github.com/lennox20070514-lang/TavernChat/releases/latest'

export const GITHUB_LLM_STUDIO_URL = 'https://github.com/lennox20070514-lang/LLM_Studio'
export const GITHUB_LLM_STUDIO_RELEASES =
  'https://github.com/lennox20070514-lang/LLM_Studio/releases/latest'

export const GITHUB_KEYBOARDMASTER_URL = 'https://github.com/lennox20070514-lang/KeyboardMaster'
export const GITHUB_KEYBOARDMASTER_RELEASES =
  'https://github.com/lennox20070514-lang/KeyboardMaster/releases/latest'
export const KEYBOARDMASTER_PREVIEW_URL = '/preview/keyboardmaster/index.html'

export const FREE_TIER_FEATURES: string[] = [
  '1 对 1 角色对话与世界书挂载',
  '内置多源卡牌市场一键直装',
  '兼容 PNG / WebP / CHARX / ZIP 导入',
  '最多 3 张自定义卡 · 全量本地备份',
]

export const PRO_TIER_FEATURES: string[] = [
  '无限自定义角色卡与世界书资产',
  '多角色群聊互动与自动续聊小剧场',
  '长对话自动记忆整理与上下文压缩',
  '局域网极速同步 · 5 台设备通用',
]

export const TAVERN_DOWNLOAD_PACKAGES: DownloadPackage[] = [
  {
    id: 'windows',
    name: 'Windows',
    badge: 'EXE · v0.2.0',
    href: GITHUB_RELEASES_URL,
    ctaLabel: '下载安装版 / 便携版',
    external: true,
  },
  {
    id: 'android',
    name: 'Android',
    badge: 'APK · v0.2.0',
    href: GITHUB_RELEASES_URL,
    ctaLabel: '下载 APK',
    external: true,
  },
  {
    id: 'web-pwa',
    name: 'Web / iOS',
    badge: 'PWA',
    href: TAVERN_WEB_URL,
    ctaLabel: '打开在线版',
    external: true,
  },
]

/**
 * 作品注册表：整合 TavernChat、LLM Studio、KeyboardMaster 三款独立桌面/网页作品。
 */
export const PORTAL_PROJECTS: PortalProject[] = [
  {
    id: 'tavernchat',
    appId: 'tavernchat',
    name: 'TavernChat',
    tagline: '极简本地组件化 AI 角色与世界观对话工作台',
    badge: 'v0.2.0',
    badgeTone: 'live',
    iconType: 'letter',
    iconValue: 'T',
    tags: ['Web / iOS PWA', 'Windows', 'Android', '兼容 SillyTavern'],
    featured: true,
    primaryCta: {
      label: '打开在线版',
      href: TAVERN_WEB_URL,
      external: true,
    },
    secondaryCta: {
      label: '客户端下载',
      href: '#download',
      external: false,
    },
  },
  {
    id: 'llm-studio',
    name: 'LLM Studio',
    tagline: '单文件便携本地 AI 模型管理与全协议 API 工作站',
    badge: 'MIT 开源 · v0.6.3',
    badgeTone: 'oss',
    iconType: 'image',
    iconValue: '/apps/llmstudio.png',
    tags: ['Windows EXE', '语言 / 生图 / 视频 / 语音', 'OpenAI · Claude · Ollama'],
    primaryCta: {
      label: '下载 Windows 版',
      href: GITHUB_LLM_STUDIO_RELEASES,
      external: true,
    },
    secondaryCta: {
      label: 'GitHub',
      href: GITHUB_LLM_STUDIO_URL,
      external: true,
    },
  },
  {
    id: 'keyboardmaster',
    name: 'KeyboardMaster',
    tagline: '原生无边框 Windows 键盘热力图与全年按键统计',
    badge: '开源 · v1.0.1',
    badgeTone: 'oss',
    iconType: 'image',
    iconValue: '/apps/keyboardmaster.png',
    tags: ['Windows EXE', '10 种配列', '365 天热力', '纯离线'],
    primaryCta: {
      label: '在线预览界面',
      href: KEYBOARDMASTER_PREVIEW_URL,
      external: true,
    },
    secondaryCta: {
      label: '下载 EXE',
      href: GITHUB_KEYBOARDMASTER_RELEASES,
      external: true,
    },
    tertiaryCta: {
      label: 'GitHub',
      href: GITHUB_KEYBOARDMASTER_URL,
      external: true,
    },
  },
]
