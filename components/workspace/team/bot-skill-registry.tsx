'use client'

import { ContentSkeleton } from '@/components/ui/content-skeleton'
import { t } from '@/lib/i18n'
import { Check, ChevronDown, ExternalLink, Search } from 'lucide-react'
import { createContext, use, useCallback, useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react'
import { GridList, GridListItem } from 'react-aria-components/GridList'
import { ListLayout, Virtualizer } from 'react-aria-components/Virtualizer'
import {
  fetchRegistrySkillClient,
  findMountedRegistrySkill,
  formatInstallCount,
  isSkillsRegistryAvailable,
  searchSkillsRegistryClient,
  toMountedRegistrySkill,
} from '@/lib/bot-skills-client'
import { Desk, type RegistrySkillDetail, type RegistrySkillItem } from '@/lib/mygo'
import type { BotCustomSkill } from '@/lib/cloud/types'
import { readableError } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { MarkdownView } from '@/components/ui/markdown-view'
import { ScrollArea, ScrollViewport } from '@/components/ui/scroll-area'
import { Spinner } from '@/components/ui/spinner'
import { SkillRowText, SkillSearch } from './bot-skill-rows'
import styles from './bot-skills.module.scss'

const QUICK_TOPICS = ['react', 'ui', 'next', 'tailwind', 'tdd', 'swift'] as const
const MARKET_LAYOUT = { estimatedRowSize: 46, gap: 4 }
const RegistryRowContext = createContext<(item: RegistrySkillItem) => ReactNode>(() => null)

function skillKey(item: Pick<RegistrySkillItem, 'source' | 'skillId'>): string {
  return `${item.source}/${item.skillId}`
}

export function BotSkillRegistry({
  searchRequest,
  inputRef,
  active,
  mountedSkills,
  onMountSkill,
  onUnmountSkill,
}: {
  searchRequest?: { query: string }
  inputRef?: RefObject<HTMLInputElement | null>
  active: boolean
  mountedSkills: BotCustomSkill[]
  onMountSkill: (skill: BotCustomSkill) => void
  onUnmountSkill: (id: string) => void
}) {
  const available = isSkillsRegistryAvailable()
  const [query, setQuery] = useState('')
  const [searchedQuery, setSearchedQuery] = useState('')
  const [results, setResults] = useState<RegistrySkillItem[]>([])
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState('')
  const [expandedKey, setExpandedKey] = useState<string>()
  const [detailCache, setDetailCache] = useState<Record<string, RegistrySkillDetail>>({})
  const [loadingKeys, setLoadingKeys] = useState<Record<string, boolean>>({})
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})
  const previewId = useId()
  const searchId = useRef(0)
  const consumedRequest = useRef<typeof searchRequest>(undefined)

  const runSearch = useCallback(async (rawQuery: string): Promise<void> => {
    const q = rawQuery.trim()
    if (!q || !available) return
    const requestId = ++searchId.current
    setQuery(rawQuery)
    setSearching(true)
    setSearchError('')
    try {
      const items = await searchSkillsRegistryClient(q, 14)
      if (searchId.current !== requestId) return
      setResults(items)
      setSearchedQuery(q)
    } catch (problem) {
      if (searchId.current === requestId) setSearchError(readableError(problem))
    } finally {
      if (searchId.current === requestId) setSearching(false)
    }
  }, [available])

  useEffect(() => {
    if (!active || !searchRequest || consumedRequest.current === searchRequest) return
    consumedRequest.current = searchRequest
    void runSearch(searchRequest.query)
  }, [active, searchRequest, runSearch])

  function clearSearch(): void {
    searchId.current += 1
    setQuery('')
    setResults([])
    setSearchedQuery('')
    setSearchError('')
    setSearching(false)
  }

  async function ensureDetail(item: RegistrySkillItem): Promise<RegistrySkillDetail | undefined> {
    const key = skillKey(item)
    if (detailCache[key]) return detailCache[key]
    setLoadingKeys(prev => ({ ...prev, [key]: true }))
    setRowErrors(prev => ({ ...prev, [key]: '' }))
    try {
      const detail = await fetchRegistrySkillClient(item.source, item.skillId)
      setDetailCache(prev => ({ ...prev, [key]: detail }))
      return detail
    } catch (problem) {
      setRowErrors(prev => ({ ...prev, [key]: readableError(problem) }))
      return undefined
    } finally {
      setLoadingKeys(prev => ({ ...prev, [key]: false }))
    }
  }

  async function handleTogglePreview(item: RegistrySkillItem): Promise<void> {
    const key = skillKey(item)
    if (expandedKey === key) {
      setExpandedKey(undefined)
      return
    }
    setExpandedKey(key)
    await ensureDetail(item)
  }

  async function handleToggleMount(item: RegistrySkillItem): Promise<void> {
    const mounted = findMountedRegistrySkill(mountedSkills, item.source, item.skillId)
    if (mounted) {
      onUnmountSkill(mounted.id)
      return
    }
    const detail = await ensureDetail(item)
    if (!detail) return
    onMountSkill(toMountedRegistrySkill(item, detail))
  }

  function openExternal(url: string): void {
    void Desk.openLink(url).catch(() => window.open(url, '_blank', 'noreferrer'))
  }

  if (!available) return <RegistryOfflineNotice onOpen={() => openExternal('https://skills.sh/')} />

  return (
    <div className={styles.market}>
      <div className={styles.marketTools}>
        <SkillSearch inputRef={inputRef} label={t('搜索 skills.sh')} placeholder={t('搜索 skills.sh')} value={query}
          clearLabel={t('清空 skills.sh 搜索')} onChange={setQuery} onClear={clearSearch}
          onSubmit={() => void runSearch(query)} />
        <Button type="button" size="xs" variant="secondary" disabled={searching || !query.trim()}
          onClick={() => void runSearch(query)}>
          {searching ? <Spinner className="size-3" /> : <Search aria-hidden="true" />}
          {searching ? t('搜索中') : t('搜索')}
        </Button>
      </div>

      <div className={styles.topics}>
        <span>{t('热门关键词：')}</span>
        {QUICK_TOPICS.map(topic => (
          <Button key={topic} type="button" size="xs" variant={searchedQuery.toLowerCase() === topic ? 'secondary' : 'ghost'}
            className="h-6 px-1.5 font-mono text-[11px]" onClick={() => void runSearch(topic)}>
            {topic}
          </Button>
        ))}
      </div>

      {searchError ? <p role="alert" className={styles.error}>{searchError}</p> : null}

      {results.length > 0 ? (
        <RegistryResults key={searchedQuery} items={results} searching={searching}>
          {item => {
            const key = skillKey(item)
            const mounted = findMountedRegistrySkill(mountedSkills, item.source, item.skillId)
            const expanded = expandedKey === key
            const loading = Boolean(loadingKeys[key])
            const detail = detailCache[key]
            const rowError = rowErrors[key]
            const detailsId = `${previewId}-${encodeURIComponent(key)}`
            const showDetails = expanded && (loading || Boolean(detail))

            return (
              <div data-selected={Boolean(mounted) || undefined} className={styles.row}>
                <div className={`${styles.rowMain} ${styles.marketRow}`}>
                  <button type="button" className={styles.marketPreview} aria-expanded={expanded}
                    aria-label={t('{0} {1} 文档', expanded ? t('收起') : t('预览'), item.name)}
                    aria-controls={showDetails ? detailsId : undefined} onClick={() => void handleTogglePreview(item)}>
                    <SkillRowText name={item.name}>{item.source} · {formatInstallCount(item.installs)}</SkillRowText>
                    <ChevronDown aria-hidden="true" />
                  </button>
                  <Button type="button" size="xs" variant={mounted ? 'secondary' : 'ghost'} aria-pressed={Boolean(mounted)}
                    className={styles.mount} isPending={loading && !expanded} disabled={loading}
                    onClick={() => void handleToggleMount(item)}>
                    {mounted ? <Check aria-hidden="true" /> : null}
                    {mounted ? t('已挂载') : t('挂载')}
                  </Button>
                </div>
                {rowError ? <p role="alert" className={styles.error}>{rowError}</p> : null}
                {showDetails ? (
                  <div id={detailsId} className={styles.details}>
                    {loading && !detail ? (
                      <ContentSkeleton rows={3} label={t('正在拉取 SKILL.md…')} />
                    ) : detail ? (
                      <>
                        {detail.summary ? <p className={styles.rowSubtitle}>{detail.summary}</p> : null}
                        <MarkdownView content={detail.instructions} compact />
                        <Button type="button" size="xs" variant="ghost" onClick={() => openExternal(detail.url)}>
                          <ExternalLink aria-hidden="true" />{t('在 skills.sh 查看')}
                        </Button>
                      </>
                    ) : null}
                  </div>
                ) : null}
              </div>
            )
          }}
        </RegistryResults>
      ) : searchedQuery && !searching ? (
        <div className={styles.empty}>
          {t('在 skills.sh 未找到与「')}<span>{searchedQuery}</span>{t('」匹配的公开 Skill。')}
        </div>
      ) : !searching && !searchError ? (
        <div className={styles.empty}>{t('搜索技能，查看指令后即可挂载。')}</div>
      ) : null}
    </div>
  )
}

function RegistryResults({ items, searching, children }: {
  items: RegistrySkillItem[]
  searching: boolean
  children: (item: RegistrySkillItem) => ReactNode
}) {
  return (
    <RegistryRowContext value={children}>
      <Virtualizer layout={ListLayout} layoutOptions={MARKET_LAYOUT} shouldObserveItemSize>
        <ScrollArea className={styles.marketResults}
          viewportProps={{ className: styles.marketViewport, size: 6 }}
          renderViewport={({ ref, onScroll, className, ...viewport }) => (
            <GridList items={items} ref={ref} className={className} onScroll={onScroll}
              aria-label={t('skills.sh 市场')} aria-busy={searching} escapeKeyBehavior="none"
              render={({ onFocus, ...props }) => (
                <ScrollViewport {...viewport} {...props} onFocus={event => {
                  const scrollTop = event.currentTarget.scrollTop
                  onFocus?.(event)
                  // Retain the current offset when focusing an action inside an already visible row.
                  if (event.target.closest('button, a[href]')) event.currentTarget.scrollTop = scrollTop
                }} />
              )}>
              {item => (
                <GridListItem id={skillKey(item)} textValue={item.name} className={styles.marketItem}>
                  <RegistryRow item={item} />
                </GridListItem>
              )}
            </GridList>
          )}
        />
      </Virtualizer>
    </RegistryRowContext>
  )
}

function RegistryRow({ item }: { item: RegistrySkillItem }) {
  // GridList caches items by identity. Read changing preview and mount state in the mounted row.
  return use(RegistryRowContext)(item)
}

function RegistryOfflineNotice({ onOpen }: { onOpen: () => void }) {
  return (
    <div className={styles.empty}>
      <p>{t('skills.sh 在线检索仅在桌面端可用')}</p>
      <div className={styles.emptyActions}>
        <Button type="button" size="xs" variant="ghost" onClick={onOpen}>
          <ExternalLink aria-hidden="true" />{t('打开 skills.sh')}
        </Button>
      </div>
    </div>
  )
}
