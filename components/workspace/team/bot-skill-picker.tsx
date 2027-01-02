'use client'

import { Checkbox } from '@heroui/react/checkbox'
import { Dropdown } from '@heroui/react/dropdown'
import { Check, ChevronDown, FileUp, Globe, Plus, Unlink2 } from 'lucide-react'
import { useId, useRef, useState, type ChangeEvent, type ReactNode, type RefObject } from 'react'
import { Button } from '@/components/ui/button'
import { Tip } from '@/components/ui/tip'
import { MarkdownView } from '@/components/ui/markdown-view'
import { renderScrollViewport } from '@/components/ui/scroll-area'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { BUILTIN_BOT_SKILLS, parseSkillMarkdown } from '@/lib/cloud/bot-skills-catalog'
import type { BotCustomSkill, BotRole } from '@/lib/cloud/types'
import { t } from '@/lib/i18n'
import { readableError } from '@/lib/utils'
import { BotCustomSkillSection } from './bot-custom-skills'
import { BotSkillRegistry } from './bot-skill-registry'
import { SkillPreviewButton, SkillRowText, SkillSearch } from './bot-skill-rows'
import styles from './bot-skills.module.scss'

type SkillSourceTab = 'local' | 'registry'

export function BotSkillPicker({ botRole, builtinSkillIds, customSkills, onToggleBuiltin, onAddCustom, onRemoveCustom,
  closeAction, searchRef }: {
  botRole: BotRole
  builtinSkillIds: string[]
  customSkills: BotCustomSkill[]
  onToggleBuiltin: (id: string) => void
  onAddCustom: (skill: BotCustomSkill) => void
  onRemoveCustom: (id: string) => void
  closeAction?: ReactNode
  searchRef?: RefObject<HTMLInputElement | null>
}) {
  const [sourceTab, setSourceTab] = useState<SkillSourceTab>('local')
  const [localQuery, setLocalQuery] = useState('')
  const [registrySearch, setRegistrySearch] = useState<{ query: string }>()
  const [expandedId, setExpandedId] = useState<string>()
  const [composerOpen, setComposerOpen] = useState(false)
  const [importError, setImportError] = useState('')
  const previewId = useId()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const addTriggerRef = useRef<HTMLButtonElement>(null)
  const composerNameRef = useRef<HTMLInputElement>(null)
  const focusComposerAfterAdd = useRef(false)
  const localSearchRef = useRef<HTMLInputElement>(null)
  const marketSearchRef = useRef<HTMLInputElement>(null)
  const registryTabRef = useRef<HTMLDivElement>(null)
  const localSearch = searchRef ?? localSearchRef

  const totalCount = BUILTIN_BOT_SKILLS.filter(skill => builtinSkillIds.includes(skill.id)).length + customSkills.length
  const keyword = localQuery.trim().toLowerCase()
  const matches = (fields: (string | undefined)[]) => fields.join(' ').toLowerCase().includes(keyword)
  const visibleBuiltins = BUILTIN_BOT_SKILLS.filter(skill =>
    matches([skill.name, skill.shortName, skill.repo, skill.summary, skill.instructions]))
  const visibleCustom = customSkills.filter(skill =>
    matches([skill.name, skill.repo, skill.skillId, skill.summary, skill.instructions]))

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (file.size > 128 * 1024) {
      setImportError(t('Skill 文件过大（上限 128 KB）'))
      return
    }
    try {
      const parsed = parseSkillMarkdown(await file.text(), file.name)
      if (!parsed.instructions.trim()) {
        setImportError(t('所选 Markdown 文件内容为空'))
        return
      }
      addLocalSkill({ id: `md-${Date.now().toString(36)}`, ...parsed, source: 'markdown' })
    } catch (problem) {
      setImportError(readableError(problem))
    }
  }

  function addLocalSkill(skill: BotCustomSkill): void {
    onAddCustom(skill)
    setLocalQuery('')
    setImportError('')
  }

  function closeComposer(): void {
    setComposerOpen(false)
    addTriggerRef.current?.focus()
  }

  function previewButton(id: string, name: string) {
    const expanded = id === expandedId
    return <SkillPreviewButton expanded={expanded} controls={expanded ? `${previewId}-${id}` : undefined}
      label={t('{0} {1} 指令', expanded ? t('收起') : t('查看'), name)}
      onClick={() => setExpandedId(expanded ? undefined : id)} />
  }

  function instructions(id: string, origin: string, content: string) {
    if (expandedId !== id) return null
    return (
      <div id={`${previewId}-${id}`} className={styles.details}>
        <div className={styles.origin}>{origin}</div>
        <MarkdownView content={content} compact />
      </div>
    )
  }

  return (
    <div className={styles.picker} data-rail={Boolean(closeAction) || undefined} data-market={sourceTab === 'registry' || undefined}>
      <div className={styles.heading} data-rail={Boolean(closeAction) || undefined}>
        {closeAction ? <h2>{t('挂载 Skills')}</h2> : null}
        <span className={styles.count} data-warning={totalCount > 3 || undefined} role="status">
          {totalCount > 3 ? t('已选 {0} · 建议最多 3 项', totalCount) : t('已选 {0}', totalCount)}
        </span>
        {closeAction}
      </div>
      <Tabs value={sourceTab} onValueChange={value => setSourceTab(value as SkillSourceTab)}
        variant="secondary" className={styles.sources}>
        <TabsList aria-label={t('Skill 来源切换')} className={`w-full ${styles.sourceTabs}`}>
          <TabsTrigger value="local">{t('本地 Skills')}</TabsTrigger>
          <TabsTrigger ref={registryTabRef} value="registry">{t('skills.sh 市场')}</TabsTrigger>
        </TabsList>
        <TabsContent value="local" shouldForceMount className={styles.sourcePanel}>
          <div className={styles.localTools}>
            <SkillSearch inputRef={localSearch} label={t('筛选本地 Skills')} placeholder={t('筛选本地 Skills')}
              value={localQuery} clearLabel={t('清空本地 Skill 搜索')} onChange={setLocalQuery} onClear={() => setLocalQuery('')} />
            <input ref={fileInputRef} type="file" accept=".md,.txt,text/markdown"
              hidden onChange={event => void handleFileChange(event)} />
            <Dropdown onOpenChange={open => {
              if (open) focusComposerAfterAdd.current = false
            }}>
              <Button ref={addTriggerRef} type="button" size="xs" variant="secondary" className={styles.addButton}>
                <Plus aria-hidden="true" className={styles.addIcon} />{t('添加')}
                <ChevronDown aria-hidden="true" className={styles.addChevron} />
              </Button>
              <Dropdown.Popover placement="bottom end" restoreFocus={({ defaultTarget }) =>
                (focusComposerAfterAdd.current ? composerNameRef.current : null) ?? defaultTarget}>
                <Dropdown.Menu aria-label={t('添加 Skill')} render={renderScrollViewport}>
                  <Dropdown.Item id="import" textValue={t('导入 .md')} onAction={() => fileInputRef.current?.click()}>
                    <FileUp aria-hidden="true" className="size-3.5" />{t('导入 .md')}
                  </Dropdown.Item>
                  <Dropdown.Item id="create" textValue={t('新增自定义')} isDisabled={composerOpen}
                    onAction={() => {
                      focusComposerAfterAdd.current = true
                      setComposerOpen(true)
                      setImportError('')
                    }}>
                    <Plus aria-hidden="true" className="size-3.5" />{t('新增自定义')}
                  </Dropdown.Item>
                </Dropdown.Menu>
              </Dropdown.Popover>
            </Dropdown>
          </div>

          <BotCustomSkillSection composerOpen={composerOpen} error={importError} nameRef={composerNameRef}
            onCloseComposer={closeComposer} onAddCustom={addLocalSkill} />

          {visibleCustom.length + visibleBuiltins.length === 0 ? (
            <div className={styles.empty}>
              <p>{t('本地没有匹配「')}<span>{localQuery.trim()}</span>{t('」的 Skill')}</p>
              <div className={styles.emptyActions}>
                <Button type="button" size="xs" variant="ghost" onClick={() => {
                  setLocalQuery('')
                  localSearch.current?.focus()
                }}>{t('清空搜索')}</Button>
                <Button type="button" size="xs" variant="secondary" onClick={() => {
                  setRegistrySearch({ query: localQuery.trim() })
                  setSourceTab('registry')
                  requestAnimationFrame(() => (marketSearchRef.current ?? registryTabRef.current)?.focus())
                }}>
                  <Globe aria-hidden="true" />{t('搜索 skills.sh')}
                </Button>
              </div>
            </div>
          ) : (
            <ul className={styles.results}>
              {visibleCustom.map(skill => {
                const id = `custom:${skill.id}`
                const origin = skill.source === 'registry' ? `skills.sh · ${skill.repo ?? 'community'}`
                  : skill.source === 'markdown' ? 'SKILL.md' : t('自定义')
                return (
                  <li key={id} className={styles.row} data-selected="true">
                    <div className={styles.rowMain}>
                      <div className={styles.attached}>
                        <Tip content={t('已挂载')}><span className={styles.mountedMark}><Check aria-hidden="true" /></span></Tip>
                        <SkillRowText name={skill.name}>{skill.summary || origin}</SkillRowText>
                      </div>
                      <Button type="button" size="icon-xs" variant="ghost" className={styles.remove}
                      title={t('移除 Skill {0}', skill.name)} onClick={() => {
                          onRemoveCustom(skill.id)
                          localSearch.current?.focus()
                        }}>
                        <Unlink2 aria-hidden="true" />
                      </Button>
                    {previewButton(id, skill.name)}
                    </div>
                    {instructions(id, origin, skill.instructions)}
                  </li>
                )
              })}
              {visibleBuiltins.map(skill => (
                <li key={skill.id} className={styles.row} data-selected={builtinSkillIds.includes(skill.id) || undefined}>
                  <div className={styles.rowMain}>
                    <Checkbox aria-label={skill.name} isSelected={builtinSkillIds.includes(skill.id)}
                      onChange={() => onToggleBuiltin(skill.id)} className={styles.checkbox}>
                      <Checkbox.Content className={styles.checkboxContent}>
                        <Checkbox.Control className={styles.checkControl}><Checkbox.Indicator /></Checkbox.Control>
                        <SkillRowText name={skill.name} badge={skill.recommendedRoles.includes(botRole) ? t('推荐') : undefined}>
                          {skill.summary}
                        </SkillRowText>
                      </Checkbox.Content>
                    </Checkbox>
                    {previewButton(skill.id, skill.name)}
                  </div>
                  {instructions(skill.id, skill.repo, skill.instructions)}
                </li>
              ))}
            </ul>
          )}
        </TabsContent>

        <TabsContent value="registry" shouldForceMount className={styles.sourcePanel}>
          <BotSkillRegistry inputRef={marketSearchRef} searchRequest={registrySearch} active={sourceTab === 'registry'}
            mountedSkills={customSkills} onMountSkill={onAddCustom} onUnmountSkill={onRemoveCustom} />
        </TabsContent>
      </Tabs>
    </div>
  )
}
