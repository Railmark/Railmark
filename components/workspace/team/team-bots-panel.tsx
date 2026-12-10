'use client'

import { Avatar } from '@heroui/react/avatar'
import { Chip } from '@heroui/react/chip'
import { Switch } from '@heroui/react/switch'
import { ArrowUpRight, Bot, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import type { BotRole, TeamActor } from '../../../lib/cloud/types'
import { BOT_ENGINE_LABELS, BOT_ROLE_PRESETS } from '../../../lib/cloud/workflow-templates'
import { isTeamAdminRole, useTeamStore } from '../../../lib/cloud/team-store'
import { readableError } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { Card } from '../../ui/card'
import { ErrorLine } from '../../ui/form-parts'
import { Tabs, TabsList, TabsTrigger } from '../../ui/tabs'
import { EmptyPanel } from '../shared/empty-panel'
import { BotEditorDialog } from './bot-editor-dialog'
import { TeamPageHeader } from './team-page-header'

type RoleFilter = 'all' | BotRole

const ROLE_FILTERS: { value: RoleFilter, label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'planner', label: '需求分析' },
  { value: 'coder', label: '编码实现' },
  { value: 'verifier', label: '测试验收' },
  { value: 'custom', label: '自定义' },
]

function roleAvatarColor(role?: BotRole): 'accent' | 'default' | 'success' | 'warning' {
  if (role === 'verifier') return 'success'
  if (role === 'planner') return 'warning'
  if (role === 'coder') return 'accent'
  return 'default'
}

export function TeamBotsPage({ onOpenWorkflow, onOpenSquads }: {
  onOpenWorkflow: () => void
  onOpenSquads?: () => void
}) {
  const { teams, activeTeamId, actors, squads, workflows, saveBot, toggleBot, removeActor } = useTeamStore()
  const activeTeam = teams.find(t => t.id === activeTeamId)
  const isAdmin = isTeamAdminRole(activeTeam?.role)
  const bots = actors.filter(a => a.kind === 'bot')
  const enabledCount = bots.filter(b => b.enabled).length
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all')
  const [editing, setEditing] = useState<{ open: boolean, bot?: TeamActor }>({ open: false })
  const [error, setError] = useState('')

  const visibleBots = roleFilter === 'all' ? bots : bots.filter(b => (b.botRole ?? 'custom') === roleFilter)

  function countWorkflowRefs(botId: number): number {
    return workflows.filter(wf => wf.nodes.some(n => n.data.botActorId === botId)).length
  }

  async function handleToggleBot(botId: number, enabled: boolean): Promise<void> {
    setError('')
    try {
      await toggleBot(botId, enabled)
    } catch (problem) {
      setError(readableError(problem))
    }
  }

  async function handleRemoveBot(botId: number): Promise<void> {
    setError('')
    try {
      await removeActor(botId)
    } catch (problem) {
      setError(readableError(problem))
    }
  }

  return (
    <section aria-labelledby="team-bots-title" className="@container rm-enter space-y-5">
      <TeamPageHeader
        headingId="team-bots-title"
        title="Bot 机器"
        meta={`${enabledCount} 个可用 · ${bots.length - enabledCount} 个停用`}
        actions={isAdmin ? (
          <Button type="button" size="sm" onClick={() => setEditing({ open: true })}>
            <Plus aria-hidden="true" />新建 Bot
          </Button>
        ) : (
          <span className="text-xs text-muted">仅管理员可配置 Bot（全员均可在需求中指派）</span>
        )}
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs value={roleFilter} onValueChange={v => setRoleFilter(v as RoleFilter)}>
          <TabsList aria-label="按角色筛选 Bot">
            {ROLE_FILTERS.map(item => (
              <TabsTrigger key={item.value} value={item.value}>{item.label}</TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <span className="text-xs tabular-nums text-muted">显示 {visibleBots.length} / {bots.length}</span>
      </div>

      <ErrorLine message={error} />

      {!visibleBots.length ? (
        <EmptyPanel
          variant="inline"
          surface="outline"
          icon={<Bot className="size-4" />}
          title={bots.length ? '当前筛选下没有匹配的 Bot' : '还没有配置 Bot 机器'}
          body={bots.length ? '切换角色筛选或新建一个对应角色的 Bot。' : '点击右上角「新建 Bot」添加分析、编码或验收机器。'}
          action={bots.length ? (
            <Button type="button" size="xs" variant="secondary" onClick={() => setRoleFilter('all')}>查看全部 Bot</Button>
          ) : undefined}
        />
      ) : (
        <div className="grid content-start gap-3.5 @min-[38rem]:grid-cols-2 @min-[62rem]:grid-cols-3">
          {visibleBots.map(bot => {
            const roleInfo = bot.botRole ? BOT_ROLE_PRESETS[bot.botRole] : BOT_ROLE_PRESETS.custom
            const engineLabel = bot.botEngine ? BOT_ENGINE_LABELS[bot.botEngine] : 'Codex CLI'
            const refCount = countWorkflowRefs(bot.id)
            const squadCount = squads.filter(s => s.actorIds.includes(bot.id)).length
            return (
              <Card
                key={bot.id}
                variant="default"
                className={`justify-between gap-3 border border-border p-4 shadow-none transition-[border-color,opacity,background-color] duration-150 ${!bot.enabled ? 'opacity-65' : ''}`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Avatar size="sm" variant="soft" color={roleAvatarColor(bot.botRole)}>
                        <Avatar.Fallback><Bot aria-hidden="true" className="size-4" /></Avatar.Fallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="truncate font-semibold">{bot.displayName}</p>
                        <p className="truncate text-xs text-muted">{roleInfo.label}</p>
                      </div>
                    </div>
                    {isAdmin ? (
                      <Switch
                        size="sm"
                        isSelected={bot.enabled}
                        aria-label={`切换 ${bot.displayName} 启用状态`}
                        onChange={enabled => void handleToggleBot(bot.id, enabled)}
                      >
                        <Switch.Content>
                          <Switch.Control>
                            <Switch.Thumb />
                          </Switch.Control>
                        </Switch.Content>
                      </Switch>
                    ) : (
                      <Chip size="sm" variant={bot.enabled ? 'soft' : 'secondary'} color={bot.enabled ? 'success' : undefined}>
                        <Chip.Label>{bot.enabled ? '已启用' : '已停用'}</Chip.Label>
                      </Chip>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <Chip size="sm" variant="secondary"><Chip.Label>{engineLabel}</Chip.Label></Chip>
                    <Chip size="sm" variant="secondary">
                      <Chip.Label>{bot.triggerMode === 'auto' ? '状态触发' : '手动确认'}</Chip.Label>
                    </Chip>
                  </div>

                  {bot.botPrompt && (
                    <p className="line-clamp-2 text-xs leading-relaxed text-muted">{bot.botPrompt}</p>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-border pt-2.5">
                  <div className="flex min-w-0 flex-wrap items-center gap-1">
                    {onOpenSquads && (
                      <Button type="button" size="xs" variant="ghost" className="-ms-2 text-muted hover:text-foreground"
                        onClick={onOpenSquads}>
                        <span className="tabular-nums">{squadCount > 0 ? `已编入 ${squadCount} 个小团队` : '未编入小团队'}</span>
                      </Button>
                    )}
                    <Button type="button" size="xs" variant="ghost" className="text-muted hover:text-foreground"
                      onClick={onOpenWorkflow}>
                      <span className="tabular-nums">{refCount > 0 ? `被 ${refCount} 条编排流引用` : '接入编排流'}</span>
                      <ArrowUpRight aria-hidden="true" className="size-3" />
                    </Button>
                  </div>
                  {isAdmin && (
                    <div className="flex items-center gap-0.5">
                      <Button type="button" size="xs" variant="ghost" onClick={() => setEditing({ open: true, bot })}>
                        <Pencil aria-hidden="true" className="size-3" />编辑
                      </Button>
                      <Button type="button" size="icon-sm" variant="ghost" aria-label={`移除 ${bot.displayName}`}
                        className="text-muted hover:text-danger" onClick={() => void handleRemoveBot(bot.id)}>
                        <Trash2 aria-hidden="true" />
                      </Button>
                    </div>
                  )}
                </div>
              </Card>
            )
          })}
        </div>
      )}

      <BotEditorDialog
        open={editing.open}
        teamId={activeTeamId}
        bot={editing.bot}
        onSave={saveBot}
        onClose={() => setEditing({ open: false })}
      />
    </section>
  )
}
