'use client'

import { t } from '../../../lib/i18n'
import { Checkbox } from '@heroui/react/checkbox'
import { ScrollShadow } from '@heroui/react/scroll-shadow'
import { ChevronDown, ChevronUp, FileUp, Globe, Plus, Search, Trash2, X } from 'lucide-react'
import { useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { BUILTIN_BOT_SKILLS, parseSkillMarkdown } from '../../../lib/cloud/bot-skills-catalog'
import type { BotCustomSkill, BotRole } from '../../../lib/cloud/types'
import { cn } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { InputGroup, InputGroupAddon, InputGroupInput } from '../../ui/input-group'
import { MarkdownView } from '../../ui/markdown-view'
import { Tabs, TabsList, TabsTrigger } from '../../ui/tabs'
import { BotCustomSkillSection } from './bot-custom-skills'
import { BotSkillRegistry } from './bot-skill-registry'
import styles from './team-bots.module.scss'

type SkillSourceTab = 'local' | 'registry'

export function BotSkillPicker({
  botRole,
  builtinSkillIds,
  customSkills,
  onToggleBuiltin,
  onAddCustom,
  onRemoveCustom,
}: {
  botRole: BotRole
  builtinSkillIds: string[]
  customSkills: BotCustomSkill[]
  onToggleBuiltin: (id: string) => void
  onAddCustom: (skill: BotCustomSkill) => void
  onRemoveCustom: (id: string) => void
}) {
  const [sourceTab, setSourceTab] = useState<SkillSourceTab>('local')
  const [localQuery, setLocalQuery] = useState('')
  const [registryInitialQuery, setRegistryInitialQuery] = useState('')
  const [expandedId, setExpandedId] = useState<string>()
  const [composerOpen, setComposerOpen] = useState(false)
  const [importError, setImportError] = useState('')
  const fileInputRef = useRef<HTMLInputElement>(null)

  const totalCount = builtinSkillIds.length + customSkills.length
  const overRecommended = totalCount > 3
  const keyword = localQuery.trim().toLowerCase()

  const visibleBuiltins = BUILTIN_BOT_SKILLS.filter(skill => {
    if (!keyword) return true
    return [skill.name, skill.shortName, skill.repo, skill.summary, skill.instructions]
      .join(' ').toLowerCase().includes(keyword)
  })

  const visibleCustom = customSkills.filter(skill => {
    if (!keyword) return true
    return [skill.name, skill.repo ?? '', skill.skillId ?? '', skill.summary, skill.instructions]
      .join(' ').toLowerCase().includes(keyword)
  })

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (file.size > 128 * 1024) {
      setImportError(t('Skill 文件过大（上限 128 KB）'))
      return
    }
    const text = await file.text()
    const parsed = parseSkillMarkdown(text, file.name)
    if (!parsed.instructions.trim()) {
      setImportError(t('所选 Markdown 文件内容为空'))
      return
    }
    onAddCustom({
      id: `md-${Date.now().toString(36)}`,
      ...parsed,
      source: 'markdown',
    })
    setSourceTab('local')
    setImportError('')
  }

  function jumpToRegistry(q = ''): void {
    setRegistryInitialQuery(q)
    setSourceTab('registry')
  }

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs value={sourceTab} onValueChange={v => setSourceTab(v as SkillSourceTab)}>
          <TabsList aria-label={t('Skill 来源切换')}>
            <TabsTrigger value="local">{t('本地 / 已挂载 (')}{totalCount})</TabsTrigger>
            <TabsTrigger value="registry">
              <Globe aria-hidden="true" className="size-3.5" />{t('skills.sh 市场')}
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="flex items-center gap-1.5">
          <input
            ref={fileInputRef}
            type="file"
            accept=".md,.txt,text/markdown"
            className="sr-only"
            onChange={e => void handleFileChange(e)}
          />
          <Button type="button" size="xs" variant="ghost" onClick={() => fileInputRef.current?.click()}>
            <FileUp aria-hidden="true" className="size-3" />{t('导入 .md')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant={composerOpen ? 'secondary' : 'outline'}
            onClick={() => {
              setSourceTab('local')
              setComposerOpen(prev => !prev)
              setImportError('')
            }}
          >
            <Plus aria-hidden="true" className="size-3" />{t('新增自定义')}
          </Button>
        </div>
      </div>

      {sourceTab === 'local' ? (
        <div className="space-y-2.5">
          <div className="flex flex-col items-stretch gap-1.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
            <InputGroup variant="secondary" className="w-full min-w-0 sm:flex-1">
              <InputGroupAddon><Search aria-hidden="true" className="size-3.5" /></InputGroupAddon>
              <InputGroupInput
                aria-label={t('筛选本地 Skills')}
                placeholder={t('筛选内置、导入或已挂载 Skill…')}
                value={localQuery}
                onChange={e => setLocalQuery(e.target.value)}
              />
              {localQuery.trim().length > 0 && (
                <InputGroupAddon align="inline-end">
                  <button
                    type="button"
                    aria-label={t('清空本地 Skill 搜索')}
                    className="inline-flex size-5 items-center justify-center rounded-full text-muted hover:text-foreground"
                    onClick={() => setLocalQuery('')}
                  >
                    <X aria-hidden="true" className="size-3.5" />
                  </button>
                </InputGroupAddon>
              )}
            </InputGroup>

            <span className={cn('shrink-0 self-end text-xs sm:self-auto', overRecommended ? 'font-medium text-warning' : 'text-muted')}>
              {overRecommended ? t('已选 {0}（建议 <= 3）', totalCount) : t('已选 {0} · 建议 1–3', totalCount)}
            </span>
          </div>

          <BotCustomSkillSection
            composerOpen={composerOpen}
            error={importError}
            onCloseComposer={() => setComposerOpen(false)}
            onAddCustom={onAddCustom}
          />

          {visibleCustom.length + visibleBuiltins.length === 0 ? (
            <div className="space-y-2 rounded-xl border border-border/70 bg-[var(--surface-lane)] px-3 py-4 text-center text-xs">
              <p className="text-muted">{t('本地没有匹配「')}<span className="text-foreground">{localQuery.trim()}</span>{t('」的 Skill')}</p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button type="button" size="xs" variant="ghost" onClick={() => setLocalQuery('')}>{t('清空搜索')}</Button>
                <Button type="button" size="xs" variant="secondary" onClick={() => jumpToRegistry(localQuery.trim())}>
                  <Globe aria-hidden="true" className="size-3" />{t('去 skills.sh 搜索「{0}」', localQuery.trim())}
                </Button>
              </div>
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-border/70 bg-surface">
              <ScrollShadow size={32} orientation="vertical" className="max-h-72 overscroll-contain divide-y divide-border/50">
                {visibleCustom.map(skill => {
                  const rowId = `custom:${skill.id}`
                  const expanded = expandedId === rowId
                  const originLabel = skill.source === 'registry'
                    ? `skills.sh · ${skill.repo ?? 'community'}`
                    : skill.source === 'markdown' ? 'SKILL.md' : t('自定义')
                  return (
                    <div key={skill.id} data-selected="true" className={cn(styles.skillRow, 'px-3 py-2.5')}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <span className="text-xs font-medium text-foreground">{skill.name}</span>
                            <span className="text-[11px] font-medium text-foreground/70">· {originLabel}</span>
                          </div>
                          {skill.summary ? <p className="line-clamp-1 text-xs text-muted">{skill.summary}</p> : null}
                        </div>

                        <div className="flex shrink-0 items-center gap-0.5">
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            aria-label={t('{0} {1} 指令', expanded ? t('收起') : t('查看'), skill.name)}
                            className="px-1.5 text-muted hover:text-foreground"
                            onClick={() => setExpandedId(expanded ? undefined : rowId)}
                          >
                            {expanded ? <ChevronUp aria-hidden="true" className="size-3.5" /> : <ChevronDown aria-hidden="true" className="size-3.5" />}
                          </Button>
                          <Button
                            type="button"
                            size="icon-sm"
                            variant="ghost"
                            aria-label={t('移除 Skill {0}', skill.name)}
                            className="text-muted hover:text-danger"
                            onClick={() => onRemoveCustom(skill.id)}
                          >
                            <Trash2 aria-hidden="true" />
                          </Button>
                        </div>
                      </div>

                      {expanded ? (
                        <div className="mt-2 overflow-hidden rounded-lg border border-border/50 bg-[var(--surface-lane)]">
                          <ScrollShadow size={24} orientation="vertical" className="max-h-48 overscroll-contain p-2.5">
                            <MarkdownView content={skill.instructions} compact />
                          </ScrollShadow>
                        </div>
                      ) : null}
                    </div>
                  )
                })}

                {visibleBuiltins.map(skill => {
                  const selected = builtinSkillIds.includes(skill.id)
                  const recommended = skill.recommendedRoles.includes(botRole)
                  const expanded = expandedId === skill.id
                  return (
                    <div key={skill.id} data-selected={selected ? 'true' : undefined} className={cn(styles.skillRow, 'px-3 py-2.5')}>
                      <div className="flex items-start justify-between gap-2">
                        <Checkbox isSelected={selected} onChange={() => onToggleBuiltin(skill.id)} className="min-w-0 flex-1">
                          <Checkbox.Content className="w-full items-start gap-2.5">
                            <Checkbox.Control className="mt-0.5 shrink-0 rounded-[4px] before:rounded-[4px]">
                              <Checkbox.Indicator />
                            </Checkbox.Control>
                            <span className="min-w-0 flex-1 space-y-0.5">
                              <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                <span className="text-xs font-medium text-foreground">{skill.name}</span>
                                {recommended ? <span className="text-[11px] font-medium text-foreground/70">{t('· 推荐')}</span> : null}
                                <span className="truncate font-mono text-[11px] text-muted">{skill.repo}</span>
                              </span>
                              <span className="block text-xs leading-snug text-muted">{skill.summary}</span>
                            </span>
                          </Checkbox.Content>
                        </Checkbox>

                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          aria-label={t('{0} {1} 指令', expanded ? t('收起') : t('查看'), skill.name)}
                          className="shrink-0 px-1.5 text-muted hover:text-foreground"
                          onClick={() => setExpandedId(expanded ? undefined : skill.id)}
                        >
                          {expanded ? <ChevronUp aria-hidden="true" className="size-3.5" /> : <ChevronDown aria-hidden="true" className="size-3.5" />}
                        </Button>
                      </div>

                      {expanded ? (
                        <div className="mt-2 ms-6 overflow-hidden rounded-lg border border-border/50 bg-[var(--surface-lane)]">
                          <ScrollShadow size={24} orientation="vertical" className="max-h-48 overscroll-contain p-2.5">
                            <MarkdownView content={skill.instructions} compact />
                          </ScrollShadow>
                        </div>
                      ) : null}
                    </div>
                  )
                })}
              </ScrollShadow>
            </div>
          )}
        </div>
      ) : (
        <BotSkillRegistry
          initialQuery={registryInitialQuery}
          mountedSkills={customSkills}
          onMountSkill={onAddCustom}
          onUnmountSkill={onRemoveCustom}
        />
      )}
    </div>
  )
}
