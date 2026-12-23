'use client'

import { t } from '@/lib/i18n'
import { Checkbox } from '@heroui/react/checkbox'
import { Chip } from '@heroui/react/chip'
import { Check, Copy, Link2, Plus, UserPlus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ROLE_LABELS } from '@/lib/cloud/workflow-templates'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { TeamInvite } from '@/lib/cloud/types'
import { Desk } from '@/lib/mygo'
import { readableError } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { FieldDescription } from '@/components/ui/field'
import { ErrorLine, Field } from '@/components/ui/form-parts'
import { Input } from '@/components/ui/input'
import { OptionSelect } from '@/components/ui/option-select'
import { Spinner } from '@/components/ui/spinner'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

const inviteRoleOptions = [
  { value: 'member', get label() { return t('成员（日常拆解与协作）') } },
  { value: 'admin', get label() { return t('管理员（可配 Bot、团队与编排流）') } },
]

export function InviteMemberDialog({ open, restoreFocus, onClose }: {
  open: boolean
  restoreFocus?: () => void
  onClose: () => void
}) {
  const { teams, activeTeamId, squads, createInvite, addPlaceholderMember } = useTeamStore()
  const cloud = teams.find(team => team.id === activeTeamId)?.source === 'cloud'
  const [tab, setTab] = useState<'invite' | 'placeholder'>('invite')
  const [role, setRole] = useState<'admin' | 'member'>('member')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [squadIds, setSquadIds] = useState<number[]>([])
  const [issued, setIssued] = useState<TeamInvite>()
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
  }, [])

  useEffect(() => {
    if (!open) return
    setTab('invite')
    setRole('member')
    setName('')
    setEmail('')
    setSquadIds([])
    setIssued(undefined)
    setCopied(false)
    setError('')
  }, [open])

  function toggleSquad(id: number): void {
    setSquadIds(prev => prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id])
  }

  function inviteUrl(token: string): string {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://railmark.app'
    return `${origin}/?invite=${token}`
  }

  async function copyIssued(token: string): Promise<void> {
    try {
      await Desk.copyText(inviteUrl(token)).catch(() => navigator.clipboard.writeText(inviteUrl(token)))
      setCopied(true)
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
      copyTimerRef.current = setTimeout(() => setCopied(false), 1800)
    } catch (problem) {
      setError(readableError(problem))
    }
  }

  async function generateInvite(): Promise<void> {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const created = await createInvite(role, undefined, squadIds)
      setIssued(created)
      await copyIssued(created.token)
    } catch (problem) {
      setError(readableError(problem))
    } finally {
      setBusy(false)
    }
  }

  async function submitPlaceholder(event: FormEvent): Promise<void> {
    event.preventDefault()
    if (busy || !name.trim()) return
    setBusy(true)
    setError('')
    try {
      await addPlaceholderMember(name, email, squadIds)
      onClose()
    } catch (problem) {
      setError(readableError(problem))
    } finally {
      setBusy(false)
    }
  }

  const squadSelector = squads.length > 0 && (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-xs font-medium text-foreground">{t('默认编入小团队')}</p>
        <span className="text-[11px] text-muted">{t('选填')}</span>
      </div>
      <div className="flex flex-wrap gap-2 rounded-[var(--rm-radius-xl)] border border-border bg-surface-secondary/40 p-2.5">
        {squads.map(sq => (
          <Checkbox key={sq.id} isSelected={squadIds.includes(sq.id)} onChange={() => toggleSquad(sq.id)}>
            <Checkbox.Content className="gap-1.5 rounded-full px-2 py-0.5 hover:bg-default/50">
              <Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>
              <Chip size="sm" variant="secondary" className="rounded-full"><Chip.Label className="font-mono text-[11px] font-medium">{sq.issuePrefix}</Chip.Label></Chip>
              <span className="whitespace-nowrap text-xs">{sq.name}</span>
            </Checkbox.Content>
          </Checkbox>
        ))}
      </div>
    </div>
  )

  const placeholderForm = (
    <form onSubmit={e => void submitPlaceholder(e)} className="space-y-3.5">
      <Field id="placeholder-name" label={t('成员姓名')} required>
        <Input id="placeholder-name" required placeholder={t('例如 张三')} value={name} onChange={e => setName(e.target.value)} />
      </Field>
      <Field id="placeholder-email" label={t('邮箱')} hint={t('选填')} description={t('填写邮箱便于团队成员认领时快速识别对应账号。')}>
        <Input id="placeholder-email" type="email" placeholder="zhangsan@company.com" value={email} onChange={e => setEmail(e.target.value)} />
      </Field>
      {squadSelector}
      <DialogFooter className="px-0 pt-1">
        <Button type="button" variant="outline" className="rounded-full" disabled={busy} onClick={onClose}>{t('取消')}</Button>
        <Button type="submit" className="rounded-full" disabled={busy || !name.trim()}>
          {busy ? <Spinner /> : <Plus aria-hidden="true" />}{t('添加占位成员')}
        </Button>
      </DialogFooter>
    </form>
  )

  return (
    <Dialog open={open} onOpenChange={next => { if (!next && !busy) onClose() }}>
      <DialogContent
        scroll="inside"
        className="sm:max-w-lg"
        onCloseAutoFocus={event => {
          if (!restoreFocus) return
          event.preventDefault()
          restoreFocus()
        }}
      >
        <DialogHeader>
          <DialogTitle>{cloud ? t('邀请 / 添加成员') : t('添加成员')}</DialogTitle>
          <DialogDescription>
            {cloud ? t('生成带目标小团队的邀请链接，或先建占位成员用于需求指派。') : t('占位成员仅在本地参与规划和分工，不会收到邀请。')}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          {cloud ? <Tabs value={tab} onValueChange={v => { setTab(v as 'invite' | 'placeholder'); setError('') }}>
            <TabsList aria-label={t('成员加入方式')} className="w-full">
              <TabsTrigger value="invite" className="flex-1"><Link2 aria-hidden="true" className="size-3.5" />{t('邀请加入')}</TabsTrigger>
              <TabsTrigger value="placeholder" className="flex-1"><UserPlus aria-hidden="true" className="size-3.5" />{t('添加占位成员')}</TabsTrigger>
            </TabsList>

            <TabsContent value="invite" className="rm-enter space-y-3.5 pt-3">
              <Field id="invite-role" label={t('加入后角色')}>
                <OptionSelect id="invite-role" className="w-full" value={role} options={inviteRoleOptions}
                  onChange={v => setRole(v as 'admin' | 'member')} />
              </Field>
              {squadSelector}
              {issued && (
                <Card variant="secondary" className="gap-2 rounded-[var(--rm-radius-xl)] border border-border p-3 shadow-none">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="whitespace-nowrap text-xs font-medium">{t('邀请链接已就绪')}</span>
                      <Chip size="sm" variant="soft" color="accent" className="rounded-full"><Chip.Label>{ROLE_LABELS[issued.role]}</Chip.Label></Chip>
                    </div>
                    <Button type="button" size="xs" variant="secondary" className="min-w-22 shrink-0 whitespace-nowrap rounded-full" onClick={() => void copyIssued(issued.token)}>
                      {copied ? <Check aria-hidden="true" className="size-3" /> : <Copy aria-hidden="true" className="size-3" />}
                      {copied ? t('已复制') : t('复制链接')}
                    </Button>
                  </div>
                  <p className="truncate font-mono text-xs text-muted">{inviteUrl(issued.token)}</p>
                  <FieldDescription>{t('7 天内有效，对方打开后将自动加入当前空间并编入所选小团队。')}</FieldDescription>
                </Card>
              )}
              <DialogFooter className="px-0 pt-1">
                <Button type="button" variant="outline" className="rounded-full" disabled={busy} onClick={onClose}>{t('关闭')}</Button>
                <Button type="button" className="rounded-full" disabled={busy} onClick={() => void generateInvite()}>
                  {busy ? <Spinner /> : <Link2 aria-hidden="true" />}
                  {issued ? t('重新生成链接') : t('生成并复制邀请链接')}
                </Button>
              </DialogFooter>
            </TabsContent>

            <TabsContent value="placeholder" className="rm-enter pt-3">
              {placeholderForm}
            </TabsContent>
          </Tabs> : placeholderForm}
          <ErrorLine message={error} />
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}
