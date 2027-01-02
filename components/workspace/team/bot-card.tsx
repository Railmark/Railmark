'use client'

import { t } from '@/lib/i18n'
import { Chip } from '@heroui/react/chip'
import { Switch } from '@heroui/react/switch'
import { ArrowRight, Brain, Component, Cpu, GitFork, MousePointerClick, Pencil, Sparkles, Terminal, Trash2, Zap } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { BOT_REASONING_META, formatReasoningEffortBadge } from '@/lib/cloud/bot-model-options'
import { getBotRoleDisplay, getBotSkillNames } from '@/lib/cloud/bot-templates'
import type { TeamActor, TeamSquad, TeamWorkflow } from '@/lib/cloud/types'
import { BOT_ENGINE_LABELS } from '@/lib/cloud/workflow-templates'
import { summarizeBotPrompt } from '@/lib/cloud/bot-prompt-presets'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Tip } from '@/components/ui/tip'
import { Card } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import { BotEngineAvatar, BotEngineIcon } from './bot-engine-avatar'
import styles from './team-bots.module.scss'

export function BotCard({
  bot,
  index,
  animate = true,
  botSquads,
  botWorkflows,
  isAdmin,
  toggling = false,
  removing,
  onToggle,
  onEdit,
  onRemove,
  onOpenWorkflow,
  onOpenSquads,
}: {
  bot: TeamActor
  index: number
  animate?: boolean
  botSquads: TeamSquad[]
  botWorkflows: TeamWorkflow[]
  isAdmin: boolean
  toggling?: boolean
  removing: boolean
  onToggle: (botId: number, enabled: boolean) => void
  onEdit: (trigger: HTMLElement | null, bot: TeamActor) => void
  onRemove: (trigger: HTMLElement | null, bot: TeamActor) => void
  onOpenWorkflow: () => void
  onOpenSquads?: (id?: number) => void
}) {
  const roleDisplay = getBotRoleDisplay(bot)
  const engineLabel = bot.botEngine ? BOT_ENGINE_LABELS[bot.botEngine] : 'Codex CLI'
  const modelOverride = bot.botConfig?.modelOverride?.trim()
  const reasoningEffort = bot.botConfig?.reasoningEffort
  const effortBadge = formatReasoningEffortBadge(reasoningEffort)
  const customCommand = bot.botEngine === 'custom' ? bot.botConfig?.customCommand?.trim() : ''
  const skillNames = getBotSkillNames(bot.botConfig)
  const isAuto = bot.triggerMode === 'auto'
  const refCount = botWorkflows.length
  const workflowNames = botWorkflows.map(wf => wf.name).join('、')
  const squadNames = botSquads.map(sq => `${sq.issuePrefix} · ${sq.name}`).join('、')
  const workflowTooltip = refCount > 0 ? t('引用编排流：{0}', workflowNames) : t('接入编排流')
  const workflowAriaLabel = refCount > 0 ? t('被 {0} 条编排流引用：{1}', refCount, workflowNames) : t('接入编排流')
  const squadTooltip = botSquads.length > 0 ? t('所属小团队：{0}', squadNames) : t('编入小团队')
  const squadAriaLabel = botSquads.length > 0 ? t('已编入 {0} 个小团队：{1}', botSquads.length, squadNames) : t('编入小团队')
  const promptPreview = summarizeBotPrompt(bot.botPrompt)
  const [expandedPrompt, setExpandedPrompt] = useState(false)
  const [promptClipped, setPromptClipped] = useState(false)
  const promptRef = useRef<HTMLParagraphElement>(null)

  useLayoutEffect(() => {
    const el = promptRef.current
    if (!el || expandedPrompt) return
    const check = () => setPromptClipped(el.scrollHeight > el.clientHeight + 1)
    check()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(check)
    observer.observe(el)
    return () => observer.disconnect()
  }, [promptPreview, expandedPrompt])

  return (
    <Card
      variant="default"
      data-disabled={!bot.enabled ? 'true' : undefined}
      data-animate={animate ? undefined : 'false'}
      style={{ '--rm-stagger': `${Math.min(index * 45, 180)}ms` } as CSSProperties}
      className={cn(styles.botCard, 'min-w-0 justify-between gap-3.5 border p-4')}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className={cn(styles.avatarInner, 'shrink-0')}>
              <BotEngineAvatar engine={bot.botEngine} size="md" />
            </div>
            <div className="min-w-0">
              <h2 className={cn(styles.botTitle, 'truncate text-sm font-semibold')}>{bot.displayName}</h2>
              {bot.displayName.trim() !== roleDisplay && (
                <p className="truncate text-xs text-muted">{roleDisplay}</p>
              )}
            </div>
          </div>

          {isAdmin ? (
            <Switch
              size="sm"
              isSelected={bot.enabled}
              isDisabled={toggling || removing}
              aria-label={t('切换 {0} 启用状态', bot.displayName)}
              className="shrink-0 opacity-85 transition-opacity hover:opacity-100"
              onChange={enabled => onToggle(bot.id, enabled)}
            >
              <Switch.Content>
                <Switch.Control>
                  <Switch.Thumb />
                </Switch.Control>
              </Switch.Content>
            </Switch>
          ) : (
            <Chip size="sm" variant={bot.enabled ? 'soft' : 'secondary'} color={bot.enabled ? 'success' : undefined}>
              <span
                aria-hidden="true"
                className={cn('size-1.5 rounded-full', bot.enabled ? 'bg-success' : 'bg-muted/60')}
              />
              <Chip.Label>{bot.enabled ? t('已启用') : t('已停用')}</Chip.Label>
            </Chip>
          )}
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-2.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <Chip size="sm" variant="secondary">
              <BotEngineIcon engine={bot.botEngine} className="size-3 shrink-0" />
              <Chip.Label className="font-medium">{engineLabel}</Chip.Label>
            </Chip>
            {(modelOverride || customCommand) && (
              <Tip content={modelOverride || customCommand}><Chip size="sm" variant="secondary" className="max-w-36">
                <Cpu aria-hidden="true" className="size-3 shrink-0 text-muted" />
                <Chip.Label className="truncate font-mono text-[11px]">{modelOverride || customCommand}</Chip.Label>
              </Chip></Tip>
            )}
            {reasoningEffort && effortBadge && (
              <Tip content={t('思考等级：{0}（{1}）', BOT_REASONING_META[reasoningEffort].label, BOT_REASONING_META[reasoningEffort].description)}><Chip
                size="sm"
                variant="secondary"
              >
                <Brain aria-hidden="true" className="size-3 shrink-0 text-muted" />
                <Chip.Label className="text-[11px]">{effortBadge}</Chip.Label>
              </Chip></Tip>
            )}
            <span className="inline-flex items-center gap-1 text-xs text-muted">
              {isAuto ? (
                <>
                  <Zap aria-hidden="true" className="size-3 text-accent" />
                  {t('状态自动唤醒')}
                </>
              ) : (
                <>
                  <MousePointerClick aria-hidden="true" className="size-3" />
                  {t('手动确认')}
                </>
              )}
            </span>
            {skillNames.length > 0 && (
              <Tip content={t('已挂载 Skills：{0}', skillNames.join('、'))}><span className="inline-flex flex-wrap items-center gap-1.5">
                {skillNames.slice(0, 2).map((skillName, idx) => (
                  <Chip key={`${skillName}-${idx}`} size="sm" variant="soft" color="accent" className="max-w-36">
                    <Sparkles aria-hidden="true" className="size-2.5 shrink-0" />
                    <Chip.Label className="truncate text-[11px]">{skillName}</Chip.Label>
                  </Chip>
                ))}
                {skillNames.length > 2 && (
                  <Chip size="sm" variant="secondary">
                    <Chip.Label className="font-mono text-[11px]">+{skillNames.length - 2}</Chip.Label>
                  </Chip>
                )}
              </span></Tip>
            )}
            {!bot.enabled && <span className="text-xs text-muted">{t('· 已停用')}</span>}
          </div>

          <div className={cn(styles.promptSurface, 'space-y-1.5')}>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted">
                <Terminal aria-hidden="true" className="size-3" />
                {t('执行规则')}
              </span>
              {(promptClipped || expandedPrompt) && (
                <button
                  type="button"
                  aria-expanded={expandedPrompt}
                  className="-my-1 inline-flex min-h-7 min-w-7 items-center justify-center rounded-md px-1.5 text-[11px] text-muted transition-colors hover:bg-default/60 hover:text-foreground"
                  onClick={() => setExpandedPrompt(prev => !prev)}
                >
                  {expandedPrompt ? t('收起') : t('展开')}
                </button>
              )}
            </div>
            <Tip content={promptPreview || undefined} disabled={!promptClipped || expandedPrompt}><p
              ref={promptRef}
              className={cn(
                'text-xs leading-relaxed',
                !expandedPrompt && 'line-clamp-2',
                bot.enabled ? 'text-foreground/85' : 'text-muted',
              )}
            >
              {promptPreview || t('未配置执行规则，点击编辑补充约束说明。')}
            </p></Tip>
          </div>
        </div>
      </div>

      <div className="min-w-0 space-y-2.5">
        <Separator />
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
          <div className="flex min-w-0 flex-1 items-center gap-1 py-0.5">
            {onOpenSquads && (botSquads.length > 0 || isAdmin) && (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                title={squadTooltip}
                aria-label={squadAriaLabel}
                className="h-7 min-w-0 shrink-0 px-2 text-xs text-muted hover:text-foreground"
                onClick={() => onOpenSquads(botSquads[0]?.id)}
              >
                {botSquads.length > 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--default)]/70 px-2 py-0.5 font-mono text-[11px] font-medium text-foreground/85">
                    <Component aria-hidden="true" className="size-3 shrink-0 text-muted" />
                    <span className="truncate">
                      {botSquads[0].issuePrefix}
                      {botSquads.length > 1 ? ` +${botSquads.length - 1}` : ''}
                    </span>
                  </span>
                ) : (
                  <span>{t('编入小团队')}</span>
                )}
              </Button>
            )}
            <Button
              type="button"
              size="xs"
              variant="ghost"
              title={workflowTooltip}
              aria-label={workflowAriaLabel}
              className={cn(styles.workflowTrigger, 'h-7 ps-2 pe-2.5 text-xs text-muted hover:text-foreground')}
              onClick={onOpenWorkflow}
            >
              <GitFork aria-hidden="true" className="size-3 shrink-0" />
              <span className="truncate tabular-nums">
                {refCount > 0 ? t('{0} 条编排流', refCount) : t('接入编排流')}
              </span>
              <ArrowRight aria-hidden="true" className={cn(styles.workflowArrow, 'size-3 shrink-0 opacity-70')} />
            </Button>
          </div>

          {isAdmin && (
            <div className="flex shrink-0 items-center gap-0.5">
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="h-7 px-2 text-xs"
                onClick={event => onEdit(event.currentTarget, bot)}
              >
                <Pencil aria-hidden="true" className="size-3" />{t('编辑')}
              </Button>
              <Separator orientation="vertical" isDecorative className="mx-0.5 h-3.5" />
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label={t('移除 {0}', bot.displayName)}
                disabled={removing}
                data-busy={removing ? 'true' : undefined}
                className={cn(styles.cardDangerAction, 'size-7 text-foreground/70 hover:bg-danger/10 hover:text-danger')}
                onClick={event => onRemove(event.currentTarget, bot)}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            </div>
          )}
        </div>
      </div>
    </Card>
  )
}
