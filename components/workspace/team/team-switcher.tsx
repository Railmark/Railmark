'use client'

import { renderScrollViewport } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { Dropdown } from '@heroui/react/dropdown'
import { Skeleton } from '@heroui/react/skeleton'
import { Check, ChevronsUpDown, Cloud, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { ROLE_LABELS } from '@/lib/cloud/workflow-templates'
import { useTeamStore } from '@/lib/cloud/team-store'
import { readableError } from '@/lib/utils'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { Tip } from '@/components/ui/tip'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ErrorLine, Field } from '@/components/ui/form-parts'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'
import { useSidebar } from '@/components/ui/sidebar-provider'
import { AuthDialog } from './auth-dialog'

export function TeamSwitcher() {
  const { teams, activeTeamId, user, cloudConfigured, selectTeam, createTeam, initialized, error: teamError } = useTeamStore()
  const activeView = useWorkspace(s => s.view)
  const activeVersionId = useWorkspace(s => s.versionId)
  const { state: sidebarState } = useSidebar()
  const active = teams.find(t => t.id === activeTeamId) ?? teams[0]
  const [menuOpen, setMenuOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const [authOpen, setAuthOpen] = useState(false)
  const [name, setName] = useState('')
  const [prefix, setPrefix] = useState('RM')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setMenuOpen(false)
  }, [sidebarState, activeView, activeVersionId, creating, authOpen])

  async function submitCreate(event: FormEvent): Promise<void> {
    event.preventDefault()
    if (busy || !name.trim()) return
    setBusy(true)
    setError('')
    try {
      const id = await createTeam(name, prefix)
      if (id === undefined) {
        setCreating(false)
        return
      }
      setName('')
      setPrefix('RM')
      setCreating(false)
    } catch (problem) {
      setError(readableError(problem))
    } finally {
      setBusy(false)
    }
  }

  if (!active && !initialized && !teamError) return (
    <div aria-hidden className="flex h-9 items-center gap-2 px-2">
      <Skeleton animationType="none" style={{ width: 22, height: 20 }} />
      <Skeleton animationType="none" style={{ width: '54%', height: 11 }} />
      <Skeleton animationType="none" className="ms-auto" style={{ width: 32, height: 10 }} />
    </div>
  )

  return (
    <div className="group-data-[collapsible=icon]:flex group-data-[collapsible=icon]:justify-center">
      <Dropdown isOpen={menuOpen} onOpenChange={setMenuOpen}>
        <Button type="button" variant="ghost" size="sm"
          aria-label={t('当前团队：{0}', `${active?.name ?? t('个人研发空间')} · ${active?.source === 'cloud' ? t('云端') : t('本地')}`)}
          className="h-auto min-h-9 w-full justify-between gap-2 rounded-lg px-2 py-1.5 text-start font-medium text-foreground hover:bg-default/65 group-data-[collapsible=icon]:size-8 group-data-[collapsible=icon]:min-h-8 group-data-[collapsible=icon]:min-w-8 group-data-[collapsible=icon]:w-8 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:p-0">
          <span className="flex min-w-0 items-center gap-2">
            <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-md border border-border bg-surface px-1 font-mono text-[11px] font-semibold text-foreground group-data-[collapsible=icon]:h-auto group-data-[collapsible=icon]:min-w-0 group-data-[collapsible=icon]:border-0 group-data-[collapsible=icon]:bg-transparent group-data-[collapsible=icon]:px-0">
              {active?.issuePrefix ?? 'RM'}
            </span>
            <span className="flex min-w-0 flex-col group-data-[collapsible=icon]:hidden">
              <span className="text-[11px] font-normal leading-tight text-muted">{t('当前团队')}</span>
              <span className="truncate text-xs leading-snug">{active?.name ?? t('个人研发空间')}</span>
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-1.5 group-data-[collapsible=icon]:hidden">
            {active && (
              <span className="inline-flex items-center gap-1 rounded-full bg-default/70 px-1.5 py-0.5 text-[11px] font-medium leading-none text-muted">
                {active.source === 'cloud' ? <Cloud aria-hidden="true" className="size-2.5 text-accent" /> : null}
                <span>{active.source === 'cloud' ? t('云端') : t('本地')}</span>
              </span>
            )}
            {user && (
              <Tip content={t('云端已登录：{0}', user.name)}><span
                aria-label={t('云端账号已登录')}
                className="size-1.5 rounded-full bg-success"
              /></Tip>
            )}
            <ChevronsUpDown aria-hidden="true" className="size-3.5 text-muted" />
          </span>
        </Button>
        <Dropdown.Popover placement="top start" className="min-w-64">
          <Dropdown.Menu render={renderScrollViewport} aria-label={t('切换团队')} selectionMode="single"
            selectedKeys={active ? [`team:${active.id}`] : []}
            onAction={key => {
              setMenuOpen(false)
              const id = String(key)
              if (id === 'action:new') setCreating(true)
              else if (id === 'action:auth') setAuthOpen(true)
              else if (id.startsWith('team:')) void selectTeam(Number(id.slice(5)))
            }}>
            <Dropdown.Section>
              {teams.map(team => (
                <Dropdown.Item key={`team:${team.id}`} id={`team:${team.id}`} textValue={team.name}
                  className="rounded-lg data-[selected=true]:bg-default/70">
                  <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-md border border-border bg-surface px-1 font-mono text-[11px] font-semibold text-foreground">
                        {team.issuePrefix ?? 'RM'}
                      </span>
                      <span className="truncate">{team.name}</span>
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-default/70 px-1.5 py-0.5 text-[11px] font-medium leading-none text-muted">
                        {team.source === 'cloud' && <Cloud aria-hidden="true" className="size-2.5 text-accent" />}
                        <span>{team.source === 'cloud' ? t('云端') : t('本地')}</span>
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      <span className="text-[11px] text-muted">{ROLE_LABELS[team.role]}</span>
                      <Check aria-hidden="true" className={active?.id === team.id ? 'size-3.5 text-foreground opacity-100' : 'size-3.5 opacity-0'} />
                    </span>
                  </span>
                </Dropdown.Item>
              ))}
            </Dropdown.Section>
            <Separator className="my-1" />
            <Dropdown.Section>
              <Dropdown.Item key="action:new" id="action:new" textValue={t('新建团队')}>
                <span className="inline-flex items-center gap-2 text-foreground">
                  <Plus aria-hidden="true" className="size-3.5 shrink-0" />{t('新建团队')}
                </span>
              </Dropdown.Item>
              <Dropdown.Item key="action:auth" id="action:auth" textValue={t('云端账号')}>
                <span className="inline-flex items-center gap-2 text-muted">
                  <Cloud aria-hidden="true" className={`size-3.5 shrink-0 ${user ? 'text-success' : ''}`} />
                  {user ? t('云端已登录 ({0})', user.name) : cloudConfigured ? t('登录云端 (邮箱 / GitHub / Google)') : t('云端配置与登录')}
                </span>
              </Dropdown.Item>
            </Dropdown.Section>
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>

      <Dialog open={creating} onOpenChange={next => { if (!next && !busy) setCreating(false) }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t('新建团队')}</DialogTitle>
            <DialogDescription>{t('创建独立团队来管理版本、小组、成员、AI 助手与自动化流程。')}</DialogDescription>
          </DialogHeader>
          <form onSubmit={e => void submitCreate(e)}>
            <DialogBody className="space-y-3">
              <Field id="new-team-name" label={t('团队名称')} required>
                <Input id="new-team-name" required placeholder={t('例如 支付业务线 / 交付中心')}
                  value={name} onChange={e => setName(e.target.value)} />
              </Field>
              <Field id="new-team-prefix" label={t('需求编号前缀')} description={t('用于需求编号展示，例如 PAY-1、RM-12。')}>
                <Input id="new-team-prefix" maxLength={8} placeholder={t('例如 PAY')} className="font-mono uppercase"
                  value={prefix} onChange={e => setPrefix(e.target.value.toUpperCase())} />
              </Field>
              <ErrorLine message={error} />
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="outline" disabled={busy} onClick={() => setCreating(false)}>{t('取消')}</Button>
              <Button type="submit" disabled={busy || !name.trim()} isPending={busy}>
                {t('创建团队')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AuthDialog open={authOpen} onClose={() => setAuthOpen(false)} />
    </div>
  )
}
