import NumberFlow from '@number-flow/react'
import clsx from 'clsx'
import useEmblaCarousel from 'embla-carousel-react'
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  smartImportFile,
  type ComponentItem,
  type ComponentOrigin,
  type MarketCard,
  type MarketResourceKind,
} from '@tavern-chat/core'
import { useSettings } from '../../services/settings.ts'
import { useAppStore } from '../../services/store.ts'
import {
  addManifestPlugin,
  downloadMarketCard,
  invalidateMarketCache,
  listMarketPlugins,
  loadMarketCatalog,
  loadMoreMarketCards,
  removeManifestPlugin,
  searchMarketCards,
  type MarketCatalog,
  type MarketPluginView,
} from '../../services/market.ts'
import {
  getMarketAuthStatus,
  marketLogout,
  type MarketAuthStatus,
} from '../../services/marketAuth.ts'
import {
  IconCheck,
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconClose,
  IconDownload,
  IconGlobe,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconSliders,
  IconTrash,
  IconUpload,
} from '../base/icons.tsx'
import { confirmDialog } from '../base/ConfirmDialog.tsx'
import { LocalCardDropzone } from '../base/LocalCardDropzone.tsx'
import { Modal } from '../base/Modal.tsx'
import { MarketAuthModal } from './MarketAuthModal.tsx'
import { MarketDetailModal } from './MarketDetailModal.tsx'
import styles from './MarketModal.module.css'

type MarketView = 'catalog' | 'sources'
type Category = 'all' | MarketResourceKind

const EMPTY_CATALOG: MarketCatalog = { cards: [], sources: [] }
const REMOTE_SEARCH_PLUGIN_IDS = new Set([
  'wyvern-ai',
  'pygmalion-chat',
  'pixel-tavern',
  'chub-ai',
  'chub-zh',
  'chub-rpg',
])
const PLUGIN_PRIORITY: Record<string, number> = {
  'tavern-official': 0,
  'wyvern-ai': 1,
  'pygmalion-chat': 2,
  'chub-zh': 3,
  'chub-ai': 4,
  'chub-rpg': 5,
  'bae-ppl-studio': 6,
  'pixel-tavern': 7,
}
const SPOTLIGHT_SLIDES = [
  {
    id: 'tavern-official',
    title: '官方精选 · 中文原创',
    desc: '12 张原生中文角色、世界书与叙事预设',
    tone: 'ice',
  },
  {
    id: 'wyvern-ai',
    title: 'WyvernChat 开源社区',
    desc: '高质感角色与世界书，支持全站搜索',
    tone: 'sage',
  },
  {
    id: 'pygmalion-chat',
    title: 'Pygmalion 开放角色库',
    desc: '4,600+ 公开角色，原生 V2 格式直装',
    tone: 'warm',
  },
  {
    id: 'chub-ai',
    title: 'Chub.ai 全球社区',
    desc: '中文、二次元、奇幻世界书与规则预设',
    tone: 'lavender',
  },
] as const
const KIND_ORDER: Record<MarketResourceKind, number> = { character: 0, world: 1, rule: 2 }
const KIND_LABELS: Record<MarketResourceKind, string> = {
  character: '角色卡',
  world: '世界书',
  rule: '规则',
}
const CATEGORY_TABS: Array<{ key: Category; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'character', label: '角色卡' },
  { key: 'world', label: '世界书' },
  { key: 'rule', label: '规则' },
]

const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : String(err))
const cardKey = (card: MarketCard): string => card.pluginId + ':' + card.id

const CardThumb = ({ url, name }: { url?: string; name: string }) => {
  const [failed, setFailed] = useState(false)
  if (!url || failed) {
    return (
      <span className={styles.cardThumbFallback} aria-hidden="true">
        {name.slice(0, 1)}
      </span>
    )
  }
  return (
    <img
      src={url}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      className={styles.cardThumb}
      onError={() => setFailed(true)}
    />
  )
}

const SkeletonCard = () => (
  <div className={styles.skeletonCard} aria-hidden="true">
    <span className={styles.skeletonTitle} />
    <span className={styles.skeletonMeta} />
    <span className={styles.skeletonText} />
    <span className={styles.skeletonTextShort} />
  </div>
)

export const MarketModal = () => {
  const open = useAppStore((s) => s.marketOpen)
  const setOpen = useAppStore((s) => s.setMarketOpen)
  const components = useAppStore((s) => s.components)
  const upsertComponent = useAppStore((s) => s.upsertComponent)
  const deleteComponent = useAppStore((s) => s.deleteComponent)
  const showToast = useAppStore((s) => s.showToast)
  const settings = useSettings()

  const [view, setView] = useState<MarketView>('catalog')
  const [catalog, setCatalog] = useState<MarketCatalog>(EMPTY_CATALOG)
  const [loading, setLoading] = useState(false)
  const [catalogError, setCatalogError] = useState('')
  const [plugins, setPlugins] = useState<MarketPluginView[]>([])
  const [loadingPlugins, setLoadingPlugins] = useState(false)
  const [sourceError, setSourceError] = useState('')
  const [manifestInput, setManifestInput] = useState('')
  const [addingManifest, setAddingManifest] = useState(false)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<Category>('all')
  const [selectedSourceIds, setSelectedSourceIds] = useState<string[]>([])
  const [selectedTags, setSelectedTags] = useState<string[]>([])
  const [filterPanel, setFilterPanel] = useState<'source' | 'tag' | null>(null)
  const [tagQuery, setTagQuery] = useState('')
  const [onlyInstalled, setOnlyInstalled] = useState(false)
  const [downloadingKey, setDownloadingKey] = useState('')
  const [authStatus, setAuthStatus] = useState<Record<string, MarketAuthStatus>>({})
  const [authPlugin, setAuthPlugin] = useState<MarketPluginView | null>(null)
  const [pendingCard, setPendingCard] = useState<MarketCard | null>(null)
  const [selectedCard, setSelectedCard] = useState<MarketCard | null>(null)
  const [remoteResults, setRemoteResults] = useState<MarketCard[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [page, setPage] = useState(1)
  const [loadingMore, setLoadingMore] = useState(false)
  const [hasMore, setHasMore] = useState(true)
  const [importDrawerOpen, setImportDrawerOpen] = useState(false)
  const [emblaRef, emblaApi] = useEmblaCarousel({ loop: true, align: 'start' })
  const [activeSlide, setActiveSlide] = useState(0)

  useEffect(() => {
    if (!emblaApi) return
    const onSelect = () => setActiveSlide(emblaApi.selectedScrollSnap())
    onSelect()
    emblaApi.on('select', onSelect)
    return () => {
      emblaApi.off('select', onSelect)
    }
  }, [emblaApi])

  const refreshCatalog = useCallback(async () => {
    setLoading(true)
    setCatalogError('')
    try {
      const result = await loadMarketCatalog(settings.customGatewayOrigin, (partial) => {
        setCatalog(partial)
      })
      setCatalog(result)
    } catch (err) {
      setCatalogError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [settings.customGatewayOrigin])

  const refreshPlugins = useCallback(async () => {
    setLoadingPlugins(true)
    setSourceError('')
    try {
      const next = await listMarketPlugins()
      setPlugins(next)
      const authEntries = await Promise.all(
        next
          .filter((plugin) => plugin.auth)
          .map(
            async (plugin) =>
              [plugin.id, await getMarketAuthStatus(plugin.id, settings.customGatewayOrigin)] as const
          )
      )
      setAuthStatus(Object.fromEntries(authEntries))
    } catch (err) {
      setSourceError(errorMessage(err))
    } finally {
      setLoadingPlugins(false)
    }
  }, [settings.customGatewayOrigin])

  useEffect(() => {
    if (!open) return
    setView('catalog')
    setQuery('')
    setCategory('all')
    setSelectedSourceIds([])
    setSelectedTags([])
    setFilterPanel(null)
    setTagQuery('')
    setOnlyInstalled(false)
    setPage(1)
    setHasMore(true)
    setRemoteResults(null)
    setSearching(false)
    setSelectedCard(null)
    setImportDrawerOpen(false)
    void refreshCatalog()
    void refreshPlugins()
  }, [open, refreshCatalog, refreshPlugins])

  const handleLoadMore = async () => {
    if (loadingMore || !hasMore) return
    const nextPage = page + 1
    setLoadingMore(true)
    try {
      const extra = await loadMoreMarketCards(nextPage, settings.customGatewayOrigin)
      if (extra.length === 0) {
        setHasMore(false)
      } else {
        setPage(nextPage)
        setCatalog((prev) => {
          const existingKeys = new Set(prev.cards.map(cardKey))
          const uniqueExtra = extra.filter((card) => !existingKeys.has(cardKey(card)))
          if (uniqueExtra.length === 0) {
            setHasMore(false)
            return prev
          }
          return { ...prev, cards: [...prev.cards, ...uniqueExtra] }
        })
      }
    } catch (err) {
      showToast(errorMessage(err), 'error')
    } finally {
      setLoadingMore(false)
    }
  }

  const installedKeys = useMemo(() => {
    const keys = new Set<string>()
    for (const component of components) {
      if (component.origin) {
        keys.add(component.origin.providerId + ':' + component.origin.listingId)
      }
    }
    return keys
  }, [components])

  const isInstalled = useCallback(
    (card: MarketCard) => installedKeys.has(cardKey(card)),
    [installedKeys]
  )

  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed.length < 2) {
      setRemoteResults(null)
      setSearching(false)
      return
    }
    setRemoteResults(null)
    setSearching(true)
    let cancelled = false
    const timer = window.setTimeout(() => {
      void searchMarketCards(trimmed, settings.customGatewayOrigin)
        .then((cards) => {
          if (!cancelled) setRemoteResults(cards)
        })
        .catch(() => {
          if (!cancelled) setRemoteResults(null)
        })
        .finally(() => {
          if (!cancelled) setSearching(false)
        })
    }, 350)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [query, settings.customGatewayOrigin])

  const mergedPool = useMemo(() => {
    const keyword = query.trim()
    const useRemote = keyword.length >= 2 && remoteResults !== null
    const merged = new Map<string, MarketCard>()
    if (useRemote) {
      for (const card of remoteResults!) merged.set(cardKey(card), card)
    }
    for (const card of catalog.cards) {
      if (!useRemote || !REMOTE_SEARCH_PLUGIN_IDS.has(card.pluginId) || !merged.has(cardKey(card))) {
        merged.set(cardKey(card), card)
      }
    }
    return {
      cards: Array.from(merged.values()),
      useRemote,
      remoteKeySet: useRemote ? new Set(remoteResults!.map(cardKey)) : null,
    }
  }, [catalog.cards, query, remoteResults])

  const sourceOptions = useMemo(() => {
    const counts = new Map<string, number>()
    for (const card of mergedPool.cards) {
      if (category !== 'all' && card.kind !== category) continue
      counts.set(card.pluginId, (counts.get(card.pluginId) ?? 0) + 1)
    }
    const items = new Map<string, { id: string; name: string; count: number }>()
    for (const p of plugins) {
      if (p.auth && !authStatus[p.id]?.loggedIn) continue
      items.set(p.id, { id: p.id, name: p.name, count: counts.get(p.id) ?? 0 })
    }
    for (const s of catalog.sources) {
      if (s.authRequired && !s.loggedIn) continue
      if (!items.has(s.id)) {
        items.set(s.id, { id: s.id, name: s.name, count: counts.get(s.id) ?? 0 })
      }
    }
    for (const card of mergedPool.cards) {
      if (!items.has(card.pluginId)) {
        items.set(card.pluginId, {
          id: card.pluginId,
          name: card.pluginName,
          count: counts.get(card.pluginId) ?? 0,
        })
      }
    }
    return [...items.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-Hans-CN'))
  }, [mergedPool.cards, category, plugins, catalog.sources, authStatus])

  const tagOptions = useMemo(() => {
    const counts = new Map<string, { label: string; count: number }>()
    for (const card of mergedPool.cards) {
      if (category !== 'all' && card.kind !== category) continue
      if (selectedSourceIds.length > 0 && !selectedSourceIds.includes(card.pluginId)) continue
      const seenOnCard = new Set<string>()
      for (const raw of card.tags) {
        const clean = raw.trim()
        if (!clean) continue
        const lower = clean.toLocaleLowerCase()
        if (seenOnCard.has(lower)) continue
        seenOnCard.add(lower)
        const prev = counts.get(lower)
        counts.set(lower, { label: prev?.label ?? clean, count: (prev?.count ?? 0) + 1 })
      }
    }
    for (const active of selectedTags) {
      const lower = active.toLocaleLowerCase()
      if (!counts.has(lower)) {
        counts.set(lower, { label: active, count: 0 })
      }
    }
    const q = tagQuery.trim().toLocaleLowerCase()
    const selectedSet = new Set(selectedTags.map((t) => t.toLocaleLowerCase()))
    return [...counts.entries()]
      .filter(([lower]) => !q || lower.includes(q))
      .sort((a, b) => {
        const aSel = selectedSet.has(a[0]) ? 1 : 0
        const bSel = selectedSet.has(b[0]) ? 1 : 0
        if (aSel !== bSel) return bSel - aSel
        return b[1].count - a[1].count || a[1].label.localeCompare(b[1].label, 'zh-Hans-CN')
      })
      .slice(0, 36)
      .map(([, val]) => val)
  }, [mergedPool.cards, category, selectedSourceIds, selectedTags, tagQuery])

  const filtered = useMemo(() => {
    const keyword = query.trim().toLocaleLowerCase()
    const selectedTagLowers = selectedTags.map((t) => t.toLocaleLowerCase())
    return mergedPool.cards
      .filter((card) => category === 'all' || card.kind === category)
      .filter(
        (card) => selectedSourceIds.length === 0 || selectedSourceIds.includes(card.pluginId)
      )
      .filter(
        (card) =>
          selectedTagLowers.length === 0 ||
          selectedTagLowers.every((tagLower) =>
            card.tags.some((ct) => ct.trim().toLocaleLowerCase() === tagLower)
          )
      )
      .filter((card) => !onlyInstalled || installedKeys.has(cardKey(card)))
      .filter((card) => {
        if (keyword === '') return true
        if (
          mergedPool.useRemote &&
          REMOTE_SEARCH_PLUGIN_IDS.has(card.pluginId) &&
          mergedPool.remoteKeySet?.has(cardKey(card))
        ) {
          return true
        }
        return [card.name, card.description, card.creator, card.pluginName, ...card.tags]
          .join(' ')
          .toLocaleLowerCase()
          .includes(keyword)
      })
      .sort(
        (a, b) =>
          (PLUGIN_PRIORITY[a.pluginId] ?? 99) - (PLUGIN_PRIORITY[b.pluginId] ?? 99) ||
          KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
          (b.downloadCount ?? 0) - (a.downloadCount ?? 0) ||
          a.name.localeCompare(b.name, 'zh-Hans-CN')
      )
  }, [
    mergedPool,
    category,
    selectedSourceIds,
    selectedTags,
    installedKeys,
    onlyInstalled,
    query,
  ])

  const toggleSourceFilter = (sourceId: string) => {
    setSelectedSourceIds((prev) =>
      prev.includes(sourceId) ? prev.filter((id) => id !== sourceId) : [...prev, sourceId]
    )
  }

  const toggleTagFilter = (tagLabel: string) => {
    const lower = tagLabel.toLocaleLowerCase()
    setSelectedTags((prev) =>
      prev.some((t) => t.toLocaleLowerCase() === lower)
        ? prev.filter((t) => t.toLocaleLowerCase() !== lower)
        : [...prev, tagLabel]
    )
  }

  const hasActiveFilters =
    selectedSourceIds.length > 0 || selectedTags.length > 0 || onlyInstalled

  const clearAllFilters = () => {
    setSelectedSourceIds([])
    setSelectedTags([])
    setOnlyInstalled(false)
    setTagQuery('')
  }

  const failedSources = catalog.sources.filter((source) => source.error)
  const sourceMap = useMemo(
    () => new Map(catalog.sources.map((source) => [source.id, source])),
    [catalog.sources]
  )

  const buildOrigin = (
    card: MarketCard,
    componentKind: ComponentOrigin['componentKind']
  ): ComponentOrigin => ({
    providerId: card.pluginId,
    providerName: card.pluginName,
    listingId: card.id,
    listingName: card.name,
    sourceUrl: card.sourceUrl,
    creator: card.creator,
    license: card.license,
    licenseUrl: card.licenseUrl,
    version: plugins.find((plugin) => plugin.id === card.pluginId)?.version,
    importedAt: Date.now(),
    componentKind,
  })

  const saveWithOrigin = async (
    card: MarketCard,
    component: ComponentItem,
    options?: { skipQuotaCheck?: boolean }
  ): Promise<boolean> => {
    const existing = useAppStore
      .getState()
      .components.find(
        (entry) =>
          entry.origin?.providerId === card.pluginId &&
          entry.origin.listingId === card.id &&
          entry.origin.componentKind === component.kind
      )
    if (existing) return true
    const avatar =
      component.avatar ||
      (card.coverUrl && card.coverUrl.startsWith('data:image/') ? card.coverUrl : undefined)
    return upsertComponent({ ...component, avatar, origin: buildOrigin(card, component.kind) }, options)
  }

  const installCard = async (card: MarketCard) => {
    const source = sourceMap.get(card.pluginId)
    setDownloadingKey(cardKey(card))
    try {
      const bytes = await downloadMarketCard(
        card,
        source?.builtin ?? true,
        settings.customGatewayOrigin
      )
      const imported = smartImportFile(card.fileName, bytes, 'market-download')

      let saved = false
      if (imported.kind === 'character' && card.kind === 'character') {
        saved = await saveWithOrigin(card, imported.bundle.character)
        if (saved && imported.bundle.embeddedWorld) {
          await saveWithOrigin(card, imported.bundle.embeddedWorld, { skipQuotaCheck: true })
        }
      } else if (imported.kind === 'world' && card.kind === 'world') {
        saved = await saveWithOrigin(card, imported.world)
      } else if (imported.kind === 'rule' && card.kind === 'rule') {
        saved = await saveWithOrigin(card, imported.rule)
      } else {
        throw new Error('来源文件与资源分类不一致')
      }
      if (saved) {
        showToast(`${card.name} 已下载到卡牌库`, 'success')
      }
    } catch (err) {
      showToast(errorMessage(err), 'error')
    } finally {
      setDownloadingKey('')
    }
  }

  const handleInstall = async (card: MarketCard) => {
    const plugin = plugins.find((entry) => entry.id === card.pluginId)
    if (plugin?.auth && !authStatus[plugin.id]?.loggedIn) {
      setPendingCard(card)
      setAuthPlugin(plugin)
      showToast('请先登录' + plugin.name, 'info')
      return
    }
    await installCard(card)
  }

  const handleRemove = async (card: MarketCard) => {
    const matches = components.filter(
      (component) =>
        component.origin?.providerId === card.pluginId &&
        component.origin.listingId === card.id
    )
    if (matches.length === 0) return
    const extra = matches.length > 1 ? '及其配套内容' : ''
    const ok = await confirmDialog({
      title: `移除「${card.name}」${extra}？`,
      description: '将从本机卡牌库移除，之后随时可以从卡牌市场重新下载。',
      confirmLabel: '确认移除',
      tone: 'danger',
    })
    if (!ok) return
    try {
      for (const component of matches) {
        await deleteComponent(component.id)
      }
      showToast(`已移除 ${card.name}`, 'success')
    } catch (err) {
      showToast(errorMessage(err), 'error')
    }
  }

  const handleAddManifest = async (event: FormEvent) => {
    event.preventDefault()
    setAddingManifest(true)
    setSourceError('')
    try {
      const plugin = await addManifestPlugin(manifestInput)
      setManifestInput('')
      await Promise.all([refreshPlugins(), refreshCatalog()])
      setView('catalog')
      setQuery('')
      showToast(`已添加来源：${plugin.name}`, 'success')
    } catch (err) {
      setSourceError(errorMessage(err))
    } finally {
      setAddingManifest(false)
    }
  }

  const handleRemoveManifest = async (plugin: MarketPluginView) => {
    if (!plugin.manifestUrl) return
    const ok = await confirmDialog({
      title: `移除订阅来源「${plugin.name}」？`,
      description: '已经下载到本机卡牌库的内容不会被删除。',
      confirmLabel: '移除来源',
      tone: 'danger',
    })
    if (!ok) return
    removeManifestPlugin(plugin.manifestUrl)
    await Promise.all([refreshPlugins(), refreshCatalog()])
  }

  const handleLogout = async (plugin: MarketPluginView) => {
    try {
      await marketLogout(plugin.id, settings.customGatewayOrigin)
      invalidateMarketCache(plugin.id)
      setAuthStatus((current) => ({ ...current, [plugin.id]: { loggedIn: false } }))
      setSelectedSourceIds((prev) => prev.filter((id) => id !== plugin.id))
      await refreshCatalog()
      showToast(`已退出 ${plugin.name}，相关目录已隐藏`, 'success')
    } catch (err) {
      showToast(errorMessage(err), 'error')
    }
  }

  const renderCatalog = () => (
    <>
      <div className={styles.topbar}>
        <label className={styles.searchBox}>
          <IconSearch size={15} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索角色、世界书或规则…"
          />
          {query ? (
            <button
              type="button"
              className={styles.searchClearBtn}
              aria-label="清除搜索关键词"
              onClick={() => setQuery('')}
            >
              <IconClose size={12} />
            </button>
          ) : null}
        </label>
        <button
          type="button"
          className={clsx(styles.importToggleBtn, importDrawerOpen && styles.importToggleBtnActive)}
          onClick={() => setImportDrawerOpen((v) => !v)}
          title="批量导入本地 PNG / WebP / CHARX / ZIP / JSON / MD 卡牌"
        >
          <IconUpload size={14} />
          <span className={styles.sourcesLabel}>本地导入</span>
        </button>
        <button
          type="button"
          className={styles.sourcesBtn}
          onClick={() => setView('sources')}
          title="来源管理与自定义清单"
          aria-label="来源管理"
        >
          <IconGlobe size={14} />
          <span className={styles.sourcesLabel}>来源管理</span>
        </button>
      </div>

      {importDrawerOpen ? (
        <div className={styles.importDropWrap}>
          <LocalCardDropzone compact />
        </div>
      ) : null}

      {!query.trim() && !onlyInstalled && selectedSourceIds.length === 0 && selectedTags.length === 0 ? (
        <div className={styles.spotlightSection}>
          <div className={styles.emblaViewport} ref={emblaRef}>
            <div className={styles.emblaContainer}>
              {SPOTLIGHT_SLIDES.map((slide) => {
                const srcCount = catalog.cards.filter((c) => c.pluginId === slide.id).length
                return (
                  <button
                    key={slide.id}
                    type="button"
                    className={clsx(styles.spotlightSlide, styles[`tone_${slide.tone}`])}
                    onClick={() => setSelectedSourceIds([slide.id])}
                  >
                    <strong className={styles.spotlightTitle}>{slide.title}</strong>
                    <span className={styles.spotlightDesc}>{slide.desc}</span>
                    <span className={styles.spotlightFooter}>
                      <span>{srcCount > 0 ? `${srcCount} 张` : '同步中…'}</span>
                      <span>→</span>
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
          <div className={styles.spotlightControls}>
            <div className={styles.spotlightDots}>
              {SPOTLIGHT_SLIDES.map((s, i) => (
                <button
                  key={s.id}
                  type="button"
                  aria-label={`切换到第 ${i + 1} 个专题`}
                  className={clsx(styles.spotlightDot, activeSlide === i && styles.spotlightDotActive)}
                  onClick={() => emblaApi?.scrollTo(i)}
                />
              ))}
            </div>
            <div className={styles.spotlightArrows}>
              <button
                type="button"
                className={styles.spotlightArrowBtn}
                aria-label="上一专题"
                onClick={() => emblaApi?.scrollPrev()}
              >
                <IconChevronLeft size={13} />
              </button>
              <button
                type="button"
                className={styles.spotlightArrowBtn}
                aria-label="下一专题"
                onClick={() => emblaApi?.scrollNext()}
              >
                <IconChevronRight size={13} />
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <div className={styles.filterRow}>
        <div className={styles.filterPills}>
          <button
            type="button"
            className={clsx(
              styles.facetBtn,
              (filterPanel === 'source' || selectedSourceIds.length > 0) && styles.facetBtnActive
            )}
            onClick={() => setFilterPanel((cur) => (cur === 'source' ? null : 'source'))}
          >
            <IconSliders size={12} />
            <span>
              {selectedSourceIds.length > 0 ? `来源 · ${selectedSourceIds.length}` : '来源'}
            </span>
            <IconChevronDown size={12} />
          </button>

          <button
            type="button"
            className={clsx(
              styles.facetBtn,
              (filterPanel === 'tag' || selectedTags.length > 0) && styles.facetBtnActive
            )}
            onClick={() => setFilterPanel((cur) => (cur === 'tag' ? null : 'tag'))}
          >
            <span>
              {selectedTags.length > 0 ? `标签 · ${selectedTags.length}` : '标签'}
            </span>
            <IconChevronDown size={12} />
          </button>

          <button
            type="button"
            role="switch"
            aria-checked={onlyInstalled}
            className={clsx(styles.facetBtn, onlyInstalled && styles.facetBtnActive)}
            onClick={() => setOnlyInstalled((current) => !current)}
          >
            <span>仅已下载</span>
          </button>
        </div>

        <div className={styles.filterMeta}>
          <span className={styles.filterCount}>
            <NumberFlow value={filtered.length} /> 个结果
          </span>
          {hasActiveFilters ? (
            <button type="button" className={styles.resetFilterBtn} onClick={clearAllFilters}>
              重置
            </button>
          ) : null}
        </div>
      </div>

      {filterPanel ? (
        <div className={styles.filterDrawer}>
          {filterPanel === 'source' ? (
            <div className={styles.drawerSection}>
              <div className={styles.drawerHeader}>
                <span>按来源筛选</span>
                {selectedSourceIds.length > 0 ? (
                  <button
                    type="button"
                    className={styles.linkBtn}
                    onClick={() => setSelectedSourceIds([])}
                  >
                    全部来源
                  </button>
                ) : null}
              </div>
              <div className={styles.chipCloud}>
                <button
                  type="button"
                  className={clsx(
                    styles.filterChip,
                    selectedSourceIds.length === 0 && styles.filterChipOn
                  )}
                  onClick={() => setSelectedSourceIds([])}
                >
                  全部来源
                </button>
                {sourceOptions.map((src) => {
                  const active = selectedSourceIds.includes(src.id)
                  return (
                    <button
                      key={src.id}
                      type="button"
                      className={clsx(styles.filterChip, active && styles.filterChipOn)}
                      onClick={() => toggleSourceFilter(src.id)}
                    >
                      <span>{src.name}</span>
                      <span className={styles.chipCount}>{src.count}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          ) : (
            <div className={styles.drawerSection}>
              <div className={styles.drawerHeader}>
                <span>按标签筛选</span>
                {selectedTags.length > 0 ? (
                  <button
                    type="button"
                    className={styles.linkBtn}
                    onClick={() => setSelectedTags([])}
                  >
                    清空标签
                  </button>
                ) : null}
              </div>
              <input
                className={styles.tagMiniInput}
                placeholder="筛选标签…"
                value={tagQuery}
                onChange={(e) => setTagQuery(e.target.value)}
              />
              <div className={styles.chipCloud}>
                {tagOptions.length === 0 ? (
                  <span className={styles.emptyTagHint}>暂无匹配标签</span>
                ) : (
                  tagOptions.map((opt) => {
                    const active = selectedTags.some(
                      (t) => t.toLocaleLowerCase() === opt.label.toLocaleLowerCase()
                    )
                    return (
                      <button
                        key={opt.label}
                        type="button"
                        className={clsx(styles.filterChip, active && styles.filterChipOn)}
                        onClick={() => toggleTagFilter(opt.label)}
                      >
                        <span>{opt.label}</span>
                        <span className={styles.chipCount}>{opt.count}</span>
                      </button>
                    )
                  })
                )}
              </div>
            </div>
          )}

          <div className={styles.drawerFooter}>
            <button
              type="button"
              className={styles.drawerSecondaryBtn}
              onClick={clearAllFilters}
            >
              清空已选
            </button>
            <button
              type="button"
              className={styles.drawerPrimaryBtn}
              onClick={() => setFilterPanel(null)}
            >
              确认（查看 {filtered.length} 张）
            </button>
          </div>
        </div>
      ) : null}

      {selectedSourceIds.length > 0 || selectedTags.length > 0 ? (
        <div className={styles.activeStrip}>
          {selectedSourceIds.map((srcId) => {
            const label =
              sourceOptions.find((s) => s.id === srcId)?.name ??
              sourceMap.get(srcId)?.name ??
              srcId
            return (
              <button
                key={srcId}
                type="button"
                className={styles.selectedPill}
                onClick={() => toggleSourceFilter(srcId)}
              >
                <span>来源：{label}</span>
                <IconClose size={10} />
              </button>
            )
          })}
          {selectedTags.map((tag) => (
            <button
              key={tag}
              type="button"
              className={styles.selectedPill}
              onClick={() => toggleTagFilter(tag)}
            >
              <span>#{tag}</span>
              <IconClose size={10} />
            </button>
          ))}
        </div>
      ) : null}

      <div className={styles.tabs}>
        {CATEGORY_TABS.map((tab) => (
          <button
            type="button"
            key={tab.key}
            className={clsx(styles.tab, category === tab.key && styles.tabActive)}
            onClick={() => setCategory(tab.key)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {catalogError ? (
        <div className={styles.error}>
          {catalogError}
          <button type="button" className={styles.retryBtn} onClick={() => void refreshCatalog()}>
            重试
          </button>
        </div>
      ) : null}

      {failedSources.length > 0 ? (
        <div className={styles.warn}>
          <span>部分来源暂时不可用</span>
          <button type="button" className={styles.linkBtn} onClick={() => setView('sources')}>
            查看来源
          </button>
        </div>
      ) : null}

      {loading && catalog.cards.length === 0 ? (
        <div className={styles.grid}>
          {Array.from({ length: 6 }).map((_, index) => (
            <SkeletonCard key={index} />
          ))}
          <div className={styles.loadingHint}>正在读取来源…</div>
        </div>
      ) : filtered.length === 0 ? (
        <div className={styles.state}>
          {searching
            ? '正在搜索…'
            : onlyInstalled
              ? '暂无已下载卡片'
              : '未找到匹配卡片'}
        </div>
      ) : (
        <div className={styles.grid}>
          {filtered.map((card) => {
            const installed = isInstalled(card)
            const busy = downloadingKey === cardKey(card)
            return (
              <article
                className={styles.card}
                key={cardKey(card)}
                role="button"
                tabIndex={0}
                title="查看详情"
                onClick={() => setSelectedCard(card)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    setSelectedCard(card)
                  }
                }}
              >
                <div className={styles.cardHeader}>
                  <CardThumb url={card.coverUrl} name={card.name} />
                  <div className={styles.cardHeadMain}>
                    <div className={styles.cardTitleRow}>
                      <h3>{card.name}</h3>
                      <span className={styles.kindBadge}>{KIND_LABELS[card.kind]}</span>
                      {installed ? (
                        <span className={styles.installedBadge}>
                          <IconCheck size={10} /> 已下载
                        </span>
                      ) : null}
                    </div>
                    <div className={styles.cardMeta}>
                      <span>{card.creator}</span>
                      <span>·</span>
                      <span>{card.pluginName}</span>
                    </div>
                  </div>
                </div>
                <p className={styles.cardDescription}>{card.description || '来源没有提供简介。'}</p>
                {card.tags.length > 0 ? (
                  <div className={styles.tags}>
                    {card.tags.slice(0, 5).map((tag) => {
                      const tagSelected = selectedTags.some(
                        (t) => t.toLocaleLowerCase() === tag.toLocaleLowerCase()
                      )
                      return (
                        <button
                          key={tag}
                          type="button"
                          title="点击按此标签筛选"
                          className={clsx(styles.cardTagBtn, tagSelected && styles.cardTagBtnOn)}
                          onClick={(event) => {
                            event.stopPropagation()
                            toggleTagFilter(tag)
                          }}
                        >
                          {tag}
                        </button>
                      )
                    })}
                  </div>
                ) : null}
                <div className={styles.cardFooter}>
                  {card.sourceUrl ? (
                    <a
                      className={styles.sourceLink}
                      href={card.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <IconGlobe size={11} /> 来源页面
                    </a>
                  ) : (
                    <span />
                  )}
                  {card.licenseUrl ? (
                    <a
                      className={styles.sourceLink}
                      href={card.licenseUrl}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(event) => event.stopPropagation()}
                    >
                      授权说明
                    </a>
                  ) : null}
                  {installed ? (
                    <button
                      type="button"
                      className={styles.removeBtn}
                      onClick={(event) => {
                        event.stopPropagation()
                        void handleRemove(card)
                      }}
                    >
                      <IconTrash size={11} /> 移除
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={styles.installBtn}
                      disabled={busy}
                      onClick={(event) => {
                        event.stopPropagation()
                        void handleInstall(card)
                      }}
                    >
                      {busy ? (
                        '下载中…'
                      ) : (
                        <>
                          <IconDownload size={12} /> 下载
                        </>
                      )}
                    </button>
                  )}
                </div>
              </article>
            )
          })}
          {loading ? (
            <>
              <SkeletonCard />
              <SkeletonCard />
              <div className={styles.loadingHint}>正在加载更多来源…</div>
            </>
          ) : null}
          {searching ? <div className={styles.loadingHint}>正在搜索全部卡牌…</div> : null}
          {!loading && !searching && !onlyInstalled && hasMore && query.trim().length < 2 && filtered.length > 0 ? (
            <button
              type="button"
              className={styles.loadMoreBtn}
              disabled={loadingMore}
              onClick={() => void handleLoadMore()}
            >
              {loadingMore ? '正在加载更多卡牌…' : '加载更多开源精选卡片'}
            </button>
          ) : null}
        </div>
      )}
    </>
  )

  const renderSources = () => (
    <>
      <div className={styles.viewHeader}>
        <button type="button" className={styles.backBtn} onClick={() => setView('catalog')}>
          <IconChevronLeft size={14} />
          市场
        </button>
        <strong>来源管理</strong>
        <button
          type="button"
          className={styles.refreshBtn}
          title="刷新来源"
          aria-label="刷新来源"
          onClick={() => {
            void refreshPlugins()
            void refreshCatalog()
          }}
        >
          <IconRefresh size={14} />
        </button>
      </div>

      <form className={styles.addRow} onSubmit={handleAddManifest}>
        <IconPlus size={14} />
        <input
          value={manifestInput}
          onChange={(event) => setManifestInput(event.target.value)}
          placeholder="输入 HTTPS 清单 JSON 地址"
          spellCheck={false}
        />
        <button type="submit" disabled={addingManifest || manifestInput.trim() === ''}>
          {addingManifest ? '读取中…' : '添加来源'}
        </button>
      </form>

      {sourceError ? <div className={styles.error}>{sourceError}</div> : null}

      <div className={styles.pluginList}>
        {loadingPlugins && plugins.length === 0 ? (
          <div className={styles.state}>正在读取来源…</div>
        ) : plugins.length === 0 ? (
          <div className={styles.state}>还没有来源。</div>
        ) : (
          plugins.map((plugin) => {
            const status = sourceMap.get(plugin.id)
            const pluginIssue = plugin.error || status?.error
            return (
              <article className={styles.pluginRow} key={plugin.manifestUrl ?? plugin.id}>
                <span className={styles.pluginIcon}>
                  <IconGlobe size={17} />
                </span>
                <div className={styles.pluginBody}>
                  <div className={styles.pluginTitleRow}>
                    <strong>{plugin.name}</strong>
                    {plugin.version ? <span className={styles.version}>v{plugin.version}</span> : null}
                    <span className={plugin.builtin ? styles.builtinBadge : styles.subscribedBadge}>
                      {plugin.builtin ? '内置' : '订阅'}
                    </span>
                  </div>
                  <p className={pluginIssue ? styles.pluginErrorText : undefined}>
                    {pluginIssue || plugin.description || '这个来源没有提供说明。'}
                  </p>
                  <div className={styles.pluginMeta}>
                    {plugin.author}
                    {plugin.license ? ` · ${plugin.license}` : ''}
                  </div>
                  {plugin.auth ? (
                    <div className={styles.authBox}>
                      {authStatus[plugin.id]?.loggedIn ? (
                        <>
                          <span className={styles.authUser}>
                            已登录：
                            {authStatus[plugin.id]?.user?.username ||
                              authStatus[plugin.id]?.user?.email ||
                              '账号'}
                          </span>
                          <button
                            type="button"
                            className={styles.authBtn}
                            onClick={() => void handleLogout(plugin)}
                          >
                            退出
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className={styles.authBtn}
                          onClick={() => setAuthPlugin(plugin)}
                        >
                          登录 / 注册
                        </button>
                      )}
                      {authStatus[plugin.id]?.error ? (
                        <span className={styles.authError}>{authStatus[plugin.id]?.error}</span>
                      ) : null}
                    </div>
                  ) : null}
                </div>
                {!plugin.builtin && plugin.manifestUrl ? (
                  <button
                    type="button"
                    className={styles.removeIconBtn}
                    title="移除来源"
                    aria-label="移除来源"
                    onClick={() => void handleRemoveManifest(plugin)}
                  >
                    <IconTrash size={13} />
                  </button>
                ) : null}
              </article>
            )
          })
        )}
      </div>
    </>
  )

  return (
    <>
      <Modal open={open} title="卡牌市场" size="lg" onClose={() => setOpen(false)}>
        <div className={styles.page}>
          {view === 'catalog' ? renderCatalog() : renderSources()}
        </div>
      </Modal>
      <MarketAuthModal
        open={authPlugin !== null}
        plugin={authPlugin}
        onClose={() => {
          setAuthPlugin(null)
          setPendingCard(null)
        }}
        onLoggedIn={(status) => {
          if (!authPlugin) return
          invalidateMarketCache(authPlugin.id)
          setAuthStatus((current) => ({ ...current, [authPlugin.id]: status }))
          showToast(`已登录 ${authPlugin.name}`, 'success')
          const card = pendingCard
          setPendingCard(null)
          if (card && card.pluginId === authPlugin.id) {
            void installCard(card)
          }
          // 登录后立刻带新会话 Cookie 重新拉取目录；否则会停留在登录前的空结果。
          void refreshCatalog()
          void refreshPlugins()
        }}
      />
      <MarketDetailModal
        card={selectedCard}
        installed={selectedCard ? isInstalled(selectedCard) : false}
        busy={selectedCard ? downloadingKey === cardKey(selectedCard) : false}
        onClose={() => setSelectedCard(null)}
        onInstall={(card) => void handleInstall(card)}
        onRemove={(card) => void handleRemove(card)}
      />
    </>
  )
}
