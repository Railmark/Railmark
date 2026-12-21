'use client'

import { t } from '@/lib/i18n'
import { ScrollShadow } from '@heroui/react/scroll-shadow'
import { Check, ChevronDown, ChevronRight, Code2, Copy, Eye, Plus, RotateCcw } from 'lucide-react'
import { useId, useState } from 'react'
import { composeBotEffectivePrompt } from '@/lib/cloud/bot-skills-catalog'
import { BOT_BLUEPRINTS, type BotBlueprint } from '@/lib/cloud/bot-templates'
import { copyToClipboard } from '@/lib/cloud/runtime'
import type { BotConfig } from '@/lib/cloud/types'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Field as FormField, FieldLabel } from '@/components/ui/field'
import { MarkdownView } from '@/components/ui/markdown-view'
import { Textarea } from '@/components/ui/textarea'
import { PROMPT_GUARD_PRESETS, isGuardIncluded, toggleGuardInPrompt, type PromptGuardPreset } from './bot-prompt-guards'
import styles from './team-bots.module.scss'

export { PROMPT_GUARD_PRESETS, isGuardIncluded, toggleGuardInPrompt, type PromptGuardPreset }

export function BotBlueprintStrip({
  activeBlueprintId,
  onApplyBlueprint,
}: {
  activeBlueprintId?: string
  onApplyBlueprint: (blueprint: BotBlueprint) => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      <span className="me-0.5 shrink-0 text-xs text-muted">{t('快速模板：')}</span>
      {BOT_BLUEPRINTS.map(bp => (
        <Button
          key={bp.id}
          type="button"
          size="xs"
          variant={activeBlueprintId === bp.id ? 'secondary' : 'outline'}
          className={styles.guardChip}
          onClick={() => onApplyBlueprint(bp)}
        >
          {bp.label}
        </Button>
      ))}
    </div>
  )
}

export function BotPromptGuards({
  prompt,
  onToggle,
}: {
  prompt: string
  onToggle: (guard: PromptGuardPreset) => void
}) {
  return (
    <div className="space-y-1.5 pt-0.5">
      <span className="block text-[11px] font-medium text-muted">{t('常用约束')}</span>
      <div className="flex flex-wrap items-center gap-1.5">
        {PROMPT_GUARD_PRESETS.map(guard => {
          const included = isGuardIncluded(prompt, guard)
          return (
            <Button
              key={guard.id}
              type="button"
              size="xs"
              variant={included ? 'secondary' : 'outline'}
              aria-pressed={included}
              className={styles.guardChip}
              onClick={() => onToggle(guard)}
            >
              {included ? (
                <Check aria-hidden="true" className={cn(styles.guardCheckIcon, 'size-3 text-success')} />
              ) : (
                <Plus aria-hidden="true" className="size-3 text-muted" />
              )}
              {guard.label}
            </Button>
          )
        })}
      </div>
    </div>
  )
}

export function BotComposedPromptPreview({
  prompt,
  config,
}: {
  prompt: string
  config?: BotConfig
}) {
  const previewId = useId()
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<'preview' | 'raw'>('preview')
  const [copied, setCopied] = useState(false)
  const composed = composeBotEffectivePrompt(prompt, config)
  const skillCount = (config?.builtinSkillIds?.length ?? 0) + (config?.customSkills?.length ?? 0)

  async function handleCopy(): Promise<void> {
    if (!composed) return
    await copyToClipboard(composed)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1800)
  }

  return (
    <div className="rounded-xl border border-border/60 bg-[var(--surface-lane)] px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          className="inline-flex min-h-8 min-w-0 flex-[1_1_13rem] items-center gap-1.5 rounded-md px-1.5 py-1 text-start text-xs font-medium hover:bg-[var(--surface-row-hover)] active:bg-default"
          aria-expanded={open}
          aria-controls={previewId}
          onClick={() => setOpen(prev => !prev)}
        >
          {open ? <ChevronDown aria-hidden="true" className="size-3.5 shrink-0 text-muted" /> : <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-muted" />}
          <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 wrap-anywhere">
            <span>{t('已生效完整指令预览')}</span>
            <span className="font-mono text-[11px] text-muted">
              {skillCount > 0 ? t('规则 + {0} Skills · ', skillCount) : ''}{composed.length} {t('字')}
            </span>
          </span>
        </button>

        <div className="flex shrink-0 items-center gap-1">
          {open && composed ? (
            <div className="inline-flex items-center rounded-lg border border-border/60 bg-surface p-0.5">
              <Button
                type="button"
                size="xs"
                variant={mode === 'preview' ? 'secondary' : 'ghost'}
                aria-pressed={mode === 'preview'}
                className="h-5 px-2 text-[11px]"
                onClick={() => setMode('preview')}
              >
                <Eye aria-hidden="true" className="size-3" />{t('预览')}
              </Button>
              <Button
                type="button"
                size="xs"
                variant={mode === 'raw' ? 'secondary' : 'ghost'}
                aria-pressed={mode === 'raw'}
                className="h-5 px-2 text-[11px]"
                onClick={() => setMode('raw')}
              >
                <Code2 aria-hidden="true" className="size-3" />{t('原文')}
              </Button>
            </div>
          ) : null}

          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={!composed}
            className="text-muted hover:text-foreground"
            onClick={() => void handleCopy()}
          >
            {copied ? <Check aria-hidden="true" className="size-3 text-success" /> : <Copy aria-hidden="true" className="size-3" />}
            <span>{copied ? t('已复制') : t('复制')}</span>
          </Button>
        </div>
      </div>

      <div id={previewId} hidden={!open}>{open && (
        <div className={cn(styles.contextSwap, 'mt-2 overflow-hidden rounded-lg border border-border/50 bg-surface')}>
          <ScrollShadow size={24} orientation="vertical" className="max-h-60 overscroll-contain p-3 pb-4">
            {mode === 'preview' ? (
              composed ? (
                <MarkdownView content={composed} />
              ) : (
                <p className="text-xs text-muted">{t('暂无有效指令内容')}</p>
              )
            ) : (
              <pre className="whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-foreground/85">
                {composed || t('暂无有效指令内容')}
              </pre>
            )}
          </ScrollShadow>
        </div>
      )}</div>
    </div>
  )
}

export function BotPromptStep({
  prompt,
  defaultPrompt,
  promptModified,
  config,
  onChangePrompt,
  onResetPrompt,
}: {
  prompt: string
  defaultPrompt: string
  promptModified: boolean
  config?: BotConfig
  onChangePrompt: (next: string) => void
  onResetPrompt: () => void
}) {
  return (
    <div className="space-y-3">
      <FormField className="min-w-0">
        <div className="flex items-center justify-between gap-2">
          <FieldLabel id="bot-prompt-label" htmlFor="bot-prompt">{t('执行规则（Prompt）')}</FieldLabel>
          <div className="flex items-center gap-2">
            {promptModified ? (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="-my-1 text-muted hover:text-foreground"
                onClick={onResetPrompt}
              >
                <RotateCcw aria-hidden="true" className="size-3" />{t('恢复默认')}
              </Button>
            ) : null}
            <span className="shrink-0 text-xs tabular-nums text-muted">{prompt.trim().length} {t('字')}</span>
          </div>
        </div>
        <Textarea
          id="bot-prompt"
          rows={8}
          className="w-full font-mono text-xs leading-relaxed"
          placeholder={t('1) 职责与边界  2) 执行协议  3) 硬性红线  4) 交付证据')}
          value={prompt}
          onChange={e => onChangePrompt(e.target.value)}
        />
        <BotPromptGuards
          prompt={prompt}
          onToggle={guard => onChangePrompt(toggleGuardInPrompt(prompt, guard))}
        />
      </FormField>

      <BotComposedPromptPreview prompt={prompt} config={config} />
    </div>
  )
}
