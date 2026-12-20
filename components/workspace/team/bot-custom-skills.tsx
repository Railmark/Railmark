'use client'

import { t } from '../../../lib/i18n'
import { Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { parseSkillMarkdown } from '../../../lib/cloud/bot-skills-catalog'
import type { BotCustomSkill } from '../../../lib/cloud/types'
import { cn } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { Field } from '../../ui/form-parts'
import { Input } from '../../ui/input'
import { Textarea } from '../../ui/textarea'
import styles from './team-bots.module.scss'

export function BotCustomSkillSection({
  composerOpen,
  error,
  onCloseComposer,
  onAddCustom,
}: {
  composerOpen: boolean
  error: string
  onCloseComposer: () => void
  onAddCustom: (skill: BotCustomSkill) => void
}) {
  const [draftName, setDraftName] = useState('')
  const [draftSummary, setDraftSummary] = useState('')
  const [draftBody, setDraftBody] = useState('')
  const [localError, setLocalError] = useState('')
  const composerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!composerOpen) return
    setLocalError('')
    const frame = requestAnimationFrame(() => {
      composerRef.current?.scrollIntoView({ block: 'nearest' })
      document.getElementById('custom-skill-name')?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [composerOpen])

  const shownError = localError || error
  if (!composerOpen && !shownError) {
    return null
  }

  function handleSaveCustom(): void {
    const instructions = draftBody.trim()
    const name = draftName.trim()
    if (!name || !instructions) {
      setLocalError(t('请填写自定义 Skill 名称与指令正文'))
      return
    }
    onAddCustom({
      id: `custom-${Date.now().toString(36)}`,
      name,
      summary: draftSummary.trim(),
      instructions,
      source: 'manual',
    })
    setDraftName('')
    setDraftSummary('')
    setDraftBody('')
    setLocalError('')
    onCloseComposer()
  }

  function handleParseFrontmatter(): void {
    if (!draftBody.trim()) return
    const parsed = parseSkillMarkdown(draftBody, draftName)
    setDraftName(parsed.name)
    if (parsed.summary) setDraftSummary(parsed.summary)
    setDraftBody(parsed.instructions)
    setLocalError('')
  }

  return (
    <div className="space-y-2">
      {shownError ? <p role="alert" className="text-xs text-danger-soft-foreground">{shownError}</p> : null}

      {composerOpen ? (
        <div
          ref={composerRef}
          className={cn(styles.contextSwap, 'space-y-2.5 rounded-xl border border-border/70 bg-[var(--surface-lane)] p-3')}
        >
          <div className="grid gap-2.5 sm:grid-cols-2">
            <Field id="custom-skill-name" label={t('Skill 名称')} required>
              <Input
                id="custom-skill-name"
                placeholder={t('例如 API 契约守卫')}
                value={draftName}
                onChange={e => setDraftName(e.target.value)}
              />
            </Field>
            <Field id="custom-skill-summary" label={t('一句话说明（选填）')}>
              <Input
                id="custom-skill-summary"
                placeholder={t('简述该技能的用途')}
                value={draftSummary}
                onChange={e => setDraftSummary(e.target.value)}
              />
            </Field>
          </div>
          <Field id="custom-skill-body" label={t('Skill 指令正文（支持 Frontmatter）')} required>
            <Textarea
              id="custom-skill-body"
              rows={3}
              className="w-full"
              placeholder={t('输入方法论、检查项或直接粘贴 SKILL.md 全文…')}
              value={draftBody}
              onChange={e => setDraftBody(e.target.value)}
            />
          </Field>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              {draftBody.trimStart().startsWith('---') ? (
                <Button type="button" size="xs" variant="ghost" onClick={handleParseFrontmatter}>
                  <Sparkles aria-hidden="true" className="size-3 text-accent" />{t('识别 Frontmatter')}
                </Button>
              ) : null}
            </div>
            <div className="flex items-center gap-1.5">
              <Button type="button" size="xs" variant="outline" onClick={onCloseComposer}>{t('取消')}</Button>
              <Button type="button" size="xs" onClick={handleSaveCustom}>{t('添加 Skill')}</Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
