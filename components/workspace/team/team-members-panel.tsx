'use client'

import { Avatar } from '@heroui/react/avatar'
import { Chip } from '@heroui/react/chip'
import { Check, ChevronRight, Copy, Link2, Search, Trash2, UserPlus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ROLE_LABELS } from '../../../lib/cloud/workflow-templates'
import { isTeamAdminRole, useTeamStore } from '../../../lib/cloud/team-store'
import { Desk } from '../../../lib/mygo'
import { cn, readableError } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { Card } from '../../ui/card'
import { ErrorLine } from '../../ui/form-parts'
import { InputGroup, InputGroupAddon, InputGroupInput } from '../../ui/input-group'
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '../../ui/item'
import { OptionSelect } from '../../ui/option-select'
import { Tabs, TabsList, TabsTrigger } from '../../ui/tabs'
import { EmptyPanel } from '../shared/empty-panel'
import { InviteMemberDialog } from './invite-member-dialog'
import { MemberSquadsPopover } from './member-squads-popover'
import motionStyles from './team-motion.module.scss'
import { TeamPageHeader } from './team-page-header'

type MemberFilter = 'all' | 'claimed' | 'unclaimed'

const memberRoleOptions = [
  { value: 'member', label: '成员' },
  { value: 'admin', label: '管理员' },
]

function actorInitials(name: string): string {
  const clean = name.trim()
  if (!clean) return 'RM'
  return clean.slice(0, /^[\u4e00-\u9fa5]/.test(clean) ? 1 : 2).toUpperCase()
}

export function TeamMembersPage() {
  const { teams, activeTeamId, actors, squads, invites, updateMemberRole, createInvite, removeActor } = useTeamStore()
  const activeTeam = teams.find(t => t.id === activeTeamId)
  const isAdmin = isTeamAdminRole(activeTeam?.role)
  const humans = actors.filter(a => a.kind === 'human')
  const claimedCount = humans.filter(m => !!m.userId).length
  const unclaimedCount = humans.length - claimedCount

  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<MemberFilter>('all')
  const [inviteOpen, setInviteOpen] = useState(false)
  const [invitesOpen, setInvitesOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copiedKey, setCopiedKey] = useState<string>()
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
  }, [])

  const keyword = query.trim().toLowerCase()
  const visibleHumans = humans.filter(m => {
    if (filter === 'claimed' && !m.userId) return false
    if (filter === 'unclaimed' && !!m.userId) return false
    if (!keyword) return true
    return m.displayName.toLowerCase().includes(keyword) || (m.email ?? '').toLowerCase().includes(keyword)
  })

  async function copyInviteUrl(token: string, key: string): Promise<void> {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://railmark.app'
    const url = `${origin}/?invite=${token}`
    try {
      await Desk.copyText(url).catch(() => navigator.clipboard.writeText(url))
      setCopiedKey(key)
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
      copyTimerRef.current = setTimeout(() => setCopiedKey(prev => prev === key ? undefined : prev), 1800)
    } catch (problem) {
      setError(readableError(problem))
    }
  }

  async function issueExclusiveInvite(targetActorId: number): Promise<void> {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const squadIds = squads.filter(s => s.actorIds.includes(targetActorId)).map(s => s.id)
      const inv = await createInvite('member', targetActorId, squadIds)
      await copyInviteUrl(inv.token, `claim:${targetActorId}`)
    } catch (problem) {
      setError(readableError(problem))
    } finally {
      setBusy(false)
    }
  }

  async function handleRoleChange(actorId: number, role: 'admin' | 'member'): Promise<void> {
    setError('')
    try {
      await updateMemberRole(actorId, role)
    } catch (problem) {
      setError(readableError(problem))
    }
  }

  async function handleRemoveMember(actorId: number): Promise<void> {
    setError('')
    try {
      await removeActor(actorId)
    } catch (problem) {
      setError(readableError(problem))
    }
  }

  return (
    <section aria-labelledby="team-members-title" className="@container rm-enter space-y-5">
      <TeamPageHeader
        headingId="team-members-title"
        title="成员"
        meta={`${humans.length} 位成员 · ${claimedCount} 已绑定 · ${unclaimedCount} 待认领`}
        actions={isAdmin && (
          <Button type="button" size="sm" onClick={() => setInviteOpen(true)}>
            <UserPlus aria-hidden="true" />邀请 / 添加成员
          </Button>
        )}
      />

      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <InputGroup className="min-w-52 flex-1 sm:max-w-72">
          <InputGroupAddon><Search aria-hidden="true" /></InputGroupAddon>
          <InputGroupInput aria-label="搜索成员" placeholder="按姓名或邮箱筛选…" value={query}
            onChange={e => setQuery(e.target.value)} />
        </InputGroup>
        <Tabs value={filter} onValueChange={v => setFilter(v as MemberFilter)}>
          <TabsList aria-label="成员账号状态筛选">
            <TabsTrigger value="all">全部 ({humans.length})</TabsTrigger>
            <TabsTrigger value="claimed">已绑定 ({claimedCount})</TabsTrigger>
            <TabsTrigger value="unclaimed">待认领 ({unclaimedCount})</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      <ErrorLine message={error} />

      {!visibleHumans.length ? (
        <EmptyPanel
          variant="inline"
          surface="outline"
          title={humans.length ? '没有匹配的成员' : '还没有团队成员'}
          body={humans.length ? '调整搜索词或切换账号状态筛选。' : '点击右上角「邀请 / 添加成员」生成邀请链接或创建占位成员。'}
          action={humans.length ? (
            <Button type="button" size="xs" variant="secondary" onClick={() => { setQuery(''); setFilter('all') }}>
              查看全部成员
            </Button>
          ) : undefined}
        />
      ) : (
        <Card variant="default" className="gap-0 overflow-hidden border border-border p-0 shadow-none">
          <ItemGroup className="gap-0 divide-y divide-border">
            {visibleHumans.map(member => {
              const memberSquads = squads.filter(s => s.actorIds.includes(member.id))
              const claimKey = `claim:${member.id}`
              const copied = copiedKey === claimKey
              return (
                <div role="listitem" key={member.id} className="rm-list-item-in">
                  <Item size="sm" className="flex-nowrap items-start gap-3 rounded-none border-0 px-3.5 py-3">
                    <ItemMedia className="mt-0.5 shrink-0">
                      <Avatar size="sm" variant="soft" color={member.userId ? 'accent' : 'default'}>
                        <Avatar.Fallback>{actorInitials(member.displayName)}</Avatar.Fallback>
                      </Avatar>
                    </ItemMedia>
                    <ItemContent className="min-w-0 gap-1">
                      <ItemTitle className="flex flex-wrap items-center gap-2">
                        <span className="truncate">{member.displayName}</span>
                        <Chip size="sm" variant={member.userId ? 'soft' : 'secondary'} color={member.userId ? 'success' : undefined}>
                          <Chip.Label>{member.userId ? '已绑定' : '占位待认领'}</Chip.Label>
                        </Chip>
                      </ItemTitle>
                      {member.email && <ItemDescription className="truncate font-mono text-xs">{member.email}</ItemDescription>}
                      <div className="flex flex-wrap items-center gap-1 pt-0.5">
                        {memberSquads.map(sq => (
                          <Chip key={sq.id} size="sm" variant="secondary" className="rm-chip-pop">
                            <Chip.Label>{sq.name}</Chip.Label>
                          </Chip>
                        ))}
                        {isAdmin && <MemberSquadsPopover member={member} />}
                      </div>
                    </ItemContent>
                    <ItemActions className="shrink-0 items-center gap-1.5">
                      {member.role === 'owner' ? (
                        <Chip size="sm" variant="soft" color="accent"><Chip.Label>{ROLE_LABELS.owner}</Chip.Label></Chip>
                      ) : isAdmin && member.userId ? (
                        <OptionSelect aria-label={`调整 ${member.displayName} 权限`} className="w-24"
                          value={member.role ?? 'member'} options={memberRoleOptions}
                          onChange={v => void handleRoleChange(member.id, v as 'admin' | 'member')} />
                      ) : (
                        <Chip size="sm" variant="secondary"><Chip.Label>{ROLE_LABELS[member.role ?? 'member']}</Chip.Label></Chip>
                      )}
                      {isAdmin && !member.userId && (
                        <Button type="button" size="xs" variant="outline" disabled={busy} className="min-w-22"
                          onClick={() => void issueExclusiveInvite(member.id)}>
                          {copied ? <Check aria-hidden="true" className="size-3" /> : <Link2 aria-hidden="true" className="size-3" />}
                          {copied ? '已复制' : '专属邀请'}
                        </Button>
                      )}
                      {isAdmin && member.role !== 'owner' && (
                        <Button type="button" size="icon-sm" variant="ghost" aria-label={`移除 ${member.displayName}`}
                          className="text-muted hover:text-danger" onClick={() => void handleRemoveMember(member.id)}>
                          <Trash2 aria-hidden="true" />
                        </Button>
                      )}
                    </ItemActions>
                  </Item>
                </div>
              )
            })}
          </ItemGroup>
        </Card>
      )}

      {isAdmin && invites.length > 0 && (
        <section aria-label="有效邀请链接" className="space-y-2">
          <Button type="button" size="sm" variant="ghost" aria-expanded={invitesOpen} aria-controls="member-invites-region"
            className="-ms-2 text-xs text-muted hover:text-foreground" onClick={() => setInvitesOpen(prev => !prev)}>
            <ChevronRight aria-hidden="true" className={cn('rm-chevron size-3.5 transition-transform', invitesOpen && 'rotate-90')} />
            <span>有效邀请链接</span>
            <span className="font-mono tabular-nums">({invites.length})</span>
          </Button>
          <div id="member-invites-region" data-open={invitesOpen} aria-hidden={!invitesOpen} inert={!invitesOpen}
            className={motionStyles.collapseRegion}>
            <div className={motionStyles.collapseInner}>
              <Card variant="default" className="gap-0 overflow-hidden border border-border p-0 shadow-none">
                <ItemGroup className="gap-0 divide-y divide-border">
                  {invites.map(inv => {
                    const key = `inv:${inv.id}`
                    const copied = copiedKey === key
                    const targetSquads = squads.filter(s => inv.targetSquadIds?.includes(s.id))
                    return (
                      <div role="listitem" key={inv.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium">
                              {inv.targetName ? `认领占位：${inv.targetName}` : `加入角色：${ROLE_LABELS[inv.role]}`}
                            </span>
                            {targetSquads.map(sq => (
                              <Chip key={sq.id} size="sm" variant="secondary"><Chip.Label>{sq.name}</Chip.Label></Chip>
                            ))}
                          </div>
                          <p className="truncate font-mono text-muted">?invite={inv.token}</p>
                        </div>
                        <Button type="button" size="xs" variant="secondary" className="min-w-22 shrink-0"
                          onClick={() => void copyInviteUrl(inv.token, key)}>
                          {copied ? <Check aria-hidden="true" className="size-3" /> : <Copy aria-hidden="true" className="size-3" />}
                          {copied ? '已复制' : '复制链接'}
                        </Button>
                      </div>
                    )
                  })}
                </ItemGroup>
              </Card>
            </div>
          </div>
        </section>
      )}

      <InviteMemberDialog open={inviteOpen} onClose={() => setInviteOpen(false)} />
    </section>
  )
}
