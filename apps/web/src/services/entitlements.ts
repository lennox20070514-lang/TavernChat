import {
  BUILTIN_JINGYU_CHARACTER_ID,
  BUILTIN_SELF_CHARACTER_ID,
  BUILTIN_ZIWU_CHARACTER_ID,
  normalizeLicenseGateMode,
  type ComponentItem,
  type LicenseGateMode,
} from '@tavern-chat/core'
import { useAccountStore } from './account.ts'

export const FREE_CUSTOM_CARD_LIMIT = 3

export type ProFeatureKey =
  | 'group_chat'
  | 'context_compaction'
  | 'unlimited_cards'
  | 'lan_sync'

const FEATURE_COPY: Record<ProFeatureKey, { title: string; description: string }> = {
  group_chat: {
    title: '多角色群聊',
    description: '升级 Pro 解锁多角色群聊与自动续聊',
  },
  context_compaction: {
    title: '长对话记忆整理',
    description: '升级 Pro 解锁自动上下文压缩记忆',
  },
  unlimited_cards: {
    title: '无限自定义卡槽',
    description: `体验版最多保存 ${FREE_CUSTOM_CARD_LIMIT} 张自定义卡，升级 Pro 解锁无限数量`,
  },
  lan_sync: {
    title: '多设备同步',
    description: '升级 Pro 解锁手机与电脑局域网同步',
  },
}

const BUILTIN_STARTER_IDS = new Set([
  BUILTIN_SELF_CHARACTER_ID,
  BUILTIN_ZIWU_CHARACTER_ID,
  BUILTIN_JINGYU_CHARACTER_ID,
  'char_starter_linwan',
  'char_starter_shenyan',
])

export function getLicenseGateMode(): LicenseGateMode {
  return normalizeLicenseGateMode(
    typeof __LICENSE_GATE_MODE__ !== 'undefined' ? __LICENSE_GATE_MODE__ : 'freemium'
  )
}

export function isAppHardLocked(isPro: boolean): boolean {
  return getLicenseGateMode() === 'required' && !isPro
}

export function countCustomLibraryCards(components: ComponentItem[]): number {
  // 角色卡附带的同源内嵌世界书与主角色卡共享同一个免费卡槽，避免下载 1 张精品角色卡消耗 2 个名额
  const charIds = new Set<string>()
  const charListingKeys = new Set<string>()
  for (const c of components) {
    if (c.kind === 'character') {
      charIds.add(c.id)
      if (c.origin?.providerId && c.origin.listingId) {
        charListingKeys.add(`${c.origin.providerId}:${c.origin.listingId}`)
      }
    }
  }
  return components.filter((c) => {
    if (c.kind === 'persona') return false
    if (BUILTIN_STARTER_IDS.has(c.id) || c.id.startsWith('rule_builtin_')) return false
    if (c.kind === 'world' && c.origin?.providerId && c.origin.listingId) {
      if (c.origin.providerId === 'embedded-with-character' && charIds.has(c.origin.listingId)) {
        return false
      }
      if (charListingKeys.has(`${c.origin.providerId}:${c.origin.listingId}`)) {
        return false
      }
    }
    return true
  }).length
}

export function checkProFeature(
  feature: ProFeatureKey
): { allowed: true } | { allowed: false; title: string; description: string } {
  const mode = getLicenseGateMode()
  if (mode === 'soft') {
    return { allowed: true }
  }
  const { isPro } = useAccountStore.getState()
  if (isPro) {
    return { allowed: true }
  }
  return {
    allowed: false,
    ...FEATURE_COPY[feature],
  }
}

/**
 * 统一 Pro 权益拦截入口：未激活买断版时自动弹出账号激活窗口，并展示清晰的解锁说明。
 */
export function requireProFeature(feature: ProFeatureKey): boolean {
  const res = checkProFeature(feature)
  if (res.allowed) return true
  useAccountStore.getState().openAccountModal(res.description)
  return false
}
