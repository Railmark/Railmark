'use client'

import { ContentSkeleton } from '../../ui/content-skeleton'
import { t } from '../../../lib/i18n'
import { ScrollShadow } from '@heroui/react/scroll-shadow'
import { Check, ChevronDown, ChevronUp, Download, ExternalLink, Globe, Search, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import {
  fetchRegistrySkillClient,
  findMountedRegistrySkill,
  formatInstallCount,
  isSkillsRegistryAvailable,
  searchSkillsRegistryClient,
  toMountedRegistrySkill,
} from '../../../lib/bot-skills-client'
import { Desk } from '../../../lib/mygo'
import type { BotCustomSkill } from '../../../lib/cloud/types'
import type { RegistrySkillDetail, RegistrySkillItem } from '../../../lib/mygo-automation'
import { cn, readableError } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { InputGroup, InputGroupAddon, InputGroupInput } from '../../ui/input-group'
import { MarkdownView } from '../../ui/markdown-view'
import { Spinner } from '../../ui/spinner'
import styles from './team-bots.module.scss'

const QUICK_TOPICS = ['react', 'ui', 'next', 'tailwind', 'tdd', 'swift'] as const

function skillKey(item: Pick<RegistrySkillItem, 'source' | 'skillId'>): string {
  return `${item.source}/${item.skillId}`
}

export function BotSkillRegistry({
  initialQuery = '',
  mountedSkills,
  onMountSkill,
  onUnmountSkill,
}: {
  initialQuery?: string
  mountedSkills: BotCustomSkill[]
  onMountSkill: (skill: BotCustomSkill) => void
  onUnmountSkill: (id: string) => void
}) {
  const available = isSkillsRegistryAvailable()
  const [query, setQuery] = useState(initialQuery)
  const [searchedQuery, setSearchedQuery] = useState('')
  const [results, setResults] = useState<RegistrySkillItem[]>([])
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState('')
  const [expandedKey, setExpandedKey] = useState<string>()
  const [detailCache, setDetailCache] = useState<Record<string, RegistrySkillDetail>>({})
  const [loadingKeys, setLoadingKeys] = useState<Record<string, boolean>>({})
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})

  const runSearch = useCallback(async (rawQuery: string): Promise<void> => {
    const q = rawQuery.trim()
    if (!q || !available) return
    setQuery(rawQuery)
    setSearching(true)
    setSearchError('')
    try {
      const items = await searchSkillsRegistryClient(q, 14)
      setResults(items)
      setSearchedQuery(q)
    } catch (problem) {
      setSearchError(readableError(problem))
    } finally {
      setSearching(false)
    }
  }, [available])

  useEffect(() => {
    const q = initialQuery.trim()
    if (!q || !available) return
    void runSearch(q)
  }, [initialQuery, available, runSearch])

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
    <div className="space-y-2.5">
      <div className="flex items-center gap-2">
        <InputGroup variant="secondary" className="min-w-0 flex-1">
          <InputGroupAddon><Search aria-hidden="true" className="size-3.5" /></InputGroupAddon>
          <InputGroupInput
            aria-label={t('搜索 skills.sh')}
            placeholder={t('搜索开源 Skill，例如 react、ui、tdd、postgres…')}
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void runSearch(query)
              }
            }}
          />
          {query.trim().length > 0 && (
            <InputGroupAddon align="inline-end">
              <button
                type="button"
                aria-label={t('清空 skills.sh 搜索')}
                className="inline-flex size-5 items-center justify-center rounded-full text-muted hover:text-foreground"
                onClick={() => {
                  setQuery('')
                  setResults([])
                  setSearchedQuery('')
                  setSearchError('')
                }}
              >
                <X aria-hidden="true" className="size-3.5" />
              </button>
            </InputGroupAddon>
          )}
        </InputGroup>

        <Button
          type="button"
          size="xs"
          variant="secondary"
          disabled={searching || !query.trim()}
          onClick={() => void runSearch(query)}
        >
          {searching ? <Spinner className="size-3" /> : <Search aria-hidden="true" className="size-3" />}
          <span>{searching ? t('搜索中') : t('搜索')}</span>
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] text-muted">{t('热门关键词：')}</span>
        {QUICK_TOPICS.map(topic => (
          <Button
            key={topic}
            type="button"
            size="xs"
            variant={searchedQuery.toLowerCase() === topic ? 'secondary' : 'outline'}
            className="h-6 px-2 font-mono text-[11px]"
            onClick={() => void runSearch(topic)}
          >
            {topic}
          </Button>
        ))}
      </div>

      {searchError ? <p role="alert" className="text-xs text-danger-soft-foreground">{searchError}</p> : null}

      {results.length > 0 ? (
        <div className="overflow-hidden rounded-xl border border-border/70 bg-surface">
          <ScrollShadow size={32} orientation="vertical" className="max-h-64 overscroll-contain divide-y divide-border/50">
            {results.map(item => {
              const key = skillKey(item)
              const mounted = findMountedRegistrySkill(mountedSkills, item.source, item.skillId)
              const expanded = expandedKey === key
              const loading = Boolean(loadingKeys[key])
              const detail = detailCache[key]
              const rowError = rowErrors[key]
              const installs = formatInstallCount(item.installs)

              return (
                <div key={key} data-selected={mounted ? 'true' : undefined} className={cn(styles.skillRow, 'px-3 py-2.5')}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <span className="truncate text-xs font-medium text-foreground">{item.name}</span>
                        <span className="truncate font-mono text-[11px] text-muted">{item.source}</span>
                        <span className="text-[11px] tabular-nums text-muted">· {installs}</span>
                      </div>
                      {detail?.summary ? <p className="line-clamp-1 text-xs text-muted">{detail.summary}</p> : null}
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        type="button"
                        size="xs"
                        variant={mounted ? 'secondary' : 'outline'}
                        disabled={loading}
                        onClick={() => void handleToggleMount(item)}
                      >
                        {loading ? <Spinner className="size-3" /> : mounted ? <Check aria-hidden="true" className="size-3 text-success" /> : <Download aria-hidden="true" className="size-3" />}
                        <span>{mounted ? t('已挂载') : t('挂载')}</span>
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        aria-label={t('{0} {1} 文档', expanded ? t('收起') : t('预览'), item.name)}
                        className="px-1.5 text-muted hover:text-foreground"
                        onClick={() => void handleTogglePreview(item)}
                      >
                        {expanded ? <ChevronUp aria-hidden="true" className="size-3.5" /> : <ChevronDown aria-hidden="true" className="size-3.5" />}
                      </Button>
                    </div>
                  </div>

                  {rowError ? <p role="alert" className="mt-1.5 text-[11px] text-danger-soft-foreground">{rowError}</p> : null}

                  {expanded ? (
                    <div className="mt-2 rounded-lg border border-border/50 bg-[var(--surface-lane)] p-2.5">
                      {loading && !detail ? (
                        <ContentSkeleton rows={3} label={t('正在拉取 SKILL.md…')} />
                      ) : detail ? (
                        <div className="space-y-2">
                          <div className="overflow-hidden rounded-md">
                            <ScrollShadow size={24} orientation="vertical" className="max-h-44 overscroll-contain">
                              <MarkdownView content={detail.instructions} compact />
                            </ScrollShadow>
                          </div>
                          <div className="flex justify-end">
                            <Button type="button" size="xs" variant="ghost" onClick={() => openExternal(detail.url)}>
                              <ExternalLink aria-hidden="true" className="size-3" />{t('在 skills.sh 查看')}
                            </Button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              )
            })}
          </ScrollShadow>
        </div>
      ) : searchedQuery && !searching ? (
        <div className="rounded-xl border border-border/60 bg-[var(--surface-lane)] px-3 py-4 text-center text-xs text-muted">
          {t('在 skills.sh 未找到与「')}<span className="text-foreground">{searchedQuery}</span>{t('」匹配的公开 Skill。')}
        </div>
      ) : !searching ? (
        <div className="rounded-xl border border-dashed border-border/70 px-3 py-4 text-center text-xs text-muted">
          {t('输入关键词并回车（或点击上方热门关键词），即可在线预览与挂载')} <span className="font-mono">skills.sh</span> {t('社区技能。')}
        </div>
      ) : null}
    </div>
  )
}

function RegistryOfflineNotice({ onOpen }: { onOpen: () => void }) {
  return (
    <div className="space-y-2 rounded-xl border border-border/70 bg-[var(--surface-lane)] p-3.5 text-xs">
      <div className="flex items-center gap-2 font-medium text-foreground">
        <Globe aria-hidden="true" className="size-4 text-accent" />
        <span>{t('skills.sh 在线检索仅在桌面端可用')}</span>
      </div>
      <p className="leading-relaxed text-muted">
        {t('当前运行在纯浏览器预览环境。可在 Railmark 桌面端直接在线检索并拉取')} <span className="font-mono">SKILL.md</span>{t('，或前往官网下载后使用上方「导入 .md」。')}
      </p>
      <Button type="button" size="xs" variant="outline" onClick={onOpen}>
        <ExternalLink aria-hidden="true" className="size-3" />{t('打开 skills.sh')}
      </Button>
    </div>
  )
}
