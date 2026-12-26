'use client'

import { Avatar } from '@heroui/react/avatar'
import { ArrowUpRight, Sparkles, X } from 'lucide-react'
import { useMemo, type RefObject } from 'react'
import { formatReasoningEffortBadge } from '@/lib/cloud/bot-model-options'
import { getBotRoleDisplay, getBotSkillNames } from '@/lib/cloud/bot-templates'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { TeamActor } from '@/lib/cloud/types'
import { BOT_ENGINE_LABELS } from '@/lib/cloud/workflow-templates'
import { t } from '@/lib/i18n'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { BotAnchoredPopover } from './bot-anchored-popover'
import { BotCharacterAvatar } from './bot-character-avatar'
import { getMemberOpenRequirements } from './member-types'
import { actorInitials } from './squad-actor-picker'
import type { ActorWorkload } from './workload-utils'
import island from './team-island.module.scss'

export function SquadActorInspectPopover({
  open,
  anchor,
  actor,
  squadId,
  stepBadge,
  workload,
  isSelf = false,
  triggerId,
  onOpenBots,
  onOpenMember,
  onClose,
}: {
  open: boolean
  anchor: RefObject<HTMLElement | null>
  actor: TeamActor | null
  squadId: number
  stepBadge?: string
  workload?: ActorWorkload
  isSelf?: boolean
  triggerId: string
  onOpenBots?: (triggerId: string, botId?: number) => void
  onOpenMember?: (memberId: number) => void
  onClose: () => void
}) {
  const data = useWorkspace(s => s.data)
  const openRequirement = useWorkspace(s => s.openRequirement)
  const { teams, activeTeamId } = useTeamStore()
  const cloud = teams.find(item => item.id === activeTeamId)?.source === 'cloud'

  const memberReqs = useMemo(() => {
    if (!actor || actor.kind !== 'human') return []
    const all = getMemberOpenRequirements(data, actor)
    return [...all].sort((a, b) => Number(b.squadId === squadId) - Number(a.squadId === squadId)).slice(0, 3)
  }, [actor, data, squadId])

  if (!actor) return null

  if (actor.kind === 'bot') {
    const roleLabel = getBotRoleDisplay(actor)
    const skills = getBotSkillNames(actor.botConfig)
    const engineLabel = actor.botEngine ? BOT_ENGINE_LABELS[actor.botEngine] : 'Codex CLI'
    const modelBits = [actor.botConfig?.modelOverride?.trim(), formatReasoningEffortBadge(actor.botConfig?.reasoningEffort)].filter(Boolean).join(' · ')
    const promptPreview = actor.botPrompt?.trim()
    return (
      <BotAnchoredPopover
        open={open}
        anchor={anchor}
        placement="bottom start"
        onClose={onClose}
        label={t('快速检视 {0}', actor.displayName)}
        className="w-[330px] max-w-[92vw] p-3"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <BotCharacterAvatar
              avatar={actor.botConfig?.avatar}
              seed={{ id: actor.id, name: actor.displayName, role: actor.botRole, slotKey: actor.botConfig?.slotKey }}
              size={34}
              disabled={!actor.enabled}
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <strong className="truncate text-[13px] font-semibold text-foreground">{actor.displayName}</strong>
                <span className={island.statusPill} data-tone={actor.enabled ? 'ok' : 'off'}>
                  {actor.enabled ? t('已启用') : t('已停用')}
                </span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-muted">
                <span className="truncate">{roleLabel}</span>
              </div>
            </div>
          </div>
          <Button type="button" size="icon-xs" variant="ghost" className="shrink-0 rounded-full" aria-label={t('关闭')} onClick={onClose}>
            <X className="size-3.5" aria-hidden="true" />
          </Button>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <span className={island.statusPill}>{engineLabel}{modelBits ? ` · ${modelBits}` : ''}</span>
          {stepBadge && <span className={island.prefixPill}>{stepBadge}</span>}
          {skills.map(sk => (
            <span key={sk} className={island.statusPill} data-tone="accent">
              <Sparkles className="size-2.5 shrink-0" aria-hidden="true" />
              <span>{sk}</span>
            </span>
          ))}
        </div>

        <div className="mt-2.5 rounded-xl bg-[var(--surface-lane)] px-2.5 py-2 text-[11.5px] leading-relaxed text-muted">
          <p className="line-clamp-3 whitespace-pre-wrap">{promptPreview || t('暂无执行规则')}</p>
        </div>

        {onOpenBots && (
          <div className="mt-2.5 flex justify-end">
            <Button type="button" size="xs" className="whitespace-nowrap rounded-full"
              onClick={() => { onClose(); onOpenBots(triggerId, actor.id) }}>
              <span>{t('在 Bot 机器中编辑该角色')}</span>
              <ArrowUpRight className="size-3 shrink-0" aria-hidden="true" />
            </Button>
          </div>
        )}
      </BotAnchoredPopover>
    )
  }

  const jobs = actor.jobs ?? []
  const load = workload?.percent ?? 0
  const byVersion = workload?.byVersion ?? []

  return (
    <BotAnchoredPopover
      open={open}
      anchor={anchor}
      placement="bottom start"
      onClose={onClose}
      label={t('快速检视 {0}', actor.displayName)}
      className="w-[330px] max-w-[92vw] p-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Avatar size="sm" variant="soft" color={actor.userId ? 'accent' : 'default'} className="size-8 shrink-0">
            <Avatar.Fallback>{actorInitials(actor.displayName)}</Avatar.Fallback>
          </Avatar>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <strong className="truncate text-[13px] font-semibold text-foreground">{actor.displayName}</strong>
              {isSelf && !actor.displayName.startsWith(t('我')) && <span className={island.prefixPill}>{t('我')}</span>}
              <span className={island.statusPill} data-tone={actor.userId ? 'ok' : 'warn'}>
                {actor.userId ? t('已绑定') : cloud ? t('待认领') : t('本地占位')}
              </span>
            </div>
            {jobs.length > 0 && (
              <div className="mt-0.5 truncate text-[11px] text-muted">{jobs.join(' · ')}</div>
            )}
          </div>
        </div>
        <Button type="button" size="icon-xs" variant="ghost" className="shrink-0 rounded-full" aria-label={t('关闭')} onClick={onClose}>
          <X className="size-3.5" aria-hidden="true" />
        </Button>
      </div>

      <div className="mt-2.5 space-y-1.5">
        <div className="flex items-center justify-between gap-2 whitespace-nowrap text-[11px]">
          <span className="font-semibold text-muted">{t('版本负荷')}</span>
          <span className={island.statusPill} data-tone={load > 100 ? 'danger' : load > 0 ? 'accent' : undefined}>
            <span className="font-mono tabular-nums">{load}%</span>
          </span>
        </div>
        {byVersion.length > 0 ? (
          <div className="space-y-1">
            {byVersion.map(entry => (
              <div key={entry.version.id} className="flex items-center justify-between gap-2 rounded-lg bg-[var(--surface-lane)] px-2.5 py-1 text-xs">
                <span className="min-w-0 flex-1 truncate text-foreground">{entry.version.name}</span>
                <span className="shrink-0 whitespace-nowrap font-mono text-[11.5px] font-semibold tabular-nums text-foreground">
                  {entry.percent}%
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[11.5px] text-muted">{t('尚未安排投入')}</p>
        )}
      </div>

      <div className="mt-2.5 space-y-1">
        <div className="text-[11px] font-semibold text-muted">{t('在途需求')} ({memberReqs.length})</div>
        {memberReqs.length > 0 ? (
          <div className="flex flex-col gap-1">
            {memberReqs.map(req => (
              <button key={req.id} type="button"
                className="flex w-full items-center gap-1.5 rounded-lg bg-[var(--surface-lane)] px-2 py-1 text-left text-xs transition-colors hover:bg-[var(--surface-row-hover)]"
                onClick={() => { onClose(); openRequirement(req.id, req.versionId) }}>
                <span className="shrink-0 font-mono text-[11px] text-muted">{req.key}</span>
                <span className="min-w-0 flex-1 truncate font-medium text-foreground">{req.title}</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="text-[11.5px] text-muted">{t('暂无在途需求')}</p>
        )}
      </div>

      {onOpenMember && (
        <div className="mt-2.5 flex justify-end">
          <Button type="button" size="xs" className="whitespace-nowrap rounded-full"
            onClick={() => { onClose(); onOpenMember(actor.id) }}>
            <span>{t('在成员名册查看完整排期')}</span>
            <ArrowUpRight className="size-3 shrink-0" aria-hidden="true" />
          </Button>
        </div>
      )}
    </BotAnchoredPopover>
  )
}
