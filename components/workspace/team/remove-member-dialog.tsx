'use client'

import { t } from '@/lib/i18n'
import { ScrollShadow } from '@heroui/react/scroll-shadow'
import { useState } from 'react'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { TeamActor, TeamInvite, TeamSquad } from '@/lib/cloud/types'
import { useWorkspace } from '@/lib/workspace-store'
import { ReloadPlanning } from '../direction/reload-planning'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ErrorLine, Field } from '@/components/ui/form-parts'
import { OptionSelect } from '@/components/ui/option-select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { departurePreview } from './departure-preview'
import { memberLabel } from './staffing-data'
import { useStaffingWrite } from './use-staffing-write'

export function RemoveMemberDialog({ member, memberSquads, pendingInvites, restoreFocus, onClose }: {
  member: TeamActor
  memberSquads: TeamSquad[]
  pendingInvites: TeamInvite[]
  restoreFocus: () => void
  onClose: () => void
}) {
  const data = useWorkspace(s => s.data)
  const { actors, teams, activeTeamId } = useTeamStore()
  const cloud = teams.find(t => t.id === activeTeamId)?.source === 'cloud'
  const [replacementId, setReplacement] = useState(0)
  const [transfer, setTransfer] = useState(false)
  const [date] = useState(() => {
    const now = new Date()
    return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(v => String(v).padStart(2, '0')).join('-')
  })
  const { save, busy, error, changed, review } = useStaffingWrite(data?.planning?.revision ?? 0, onClose)
  const candidates = actors.filter(a => a.kind === 'human' && a.enabled && a.id !== member.id)
  const target = candidates.find(a => a.id === replacementId)
  const { obligations, future, problem } = data ? departurePreview(data, member.id, replacementId, date)
    : { obligations: [], future: [], problem: t('规划尚未加载') }
  const invalid = !data || (!!replacementId && !target) || (transfer && !!problem)
  const impact = [...obligations, ...future, ...memberSquads.map(s => t('小团队 · {0}', s.name)),
    ...pendingInvites.map(() => t('专属认领邀请链接'))]

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}>
      <DialogContent role="alertdialog" scroll="inside" showCloseButton={false}
        onInteractOutside={event => event.preventDefault()}
        onCloseAutoFocus={event => { event.preventDefault(); restoreFocus() }}
        className="sm:max-w-lg">
        <DialogHeader className="min-w-0 text-left">
          <DialogTitle className="wrap-anywhere">{t('移除成员「{0}」？', member.displayName)}</DialogTitle>
          <DialogDescription>
            {t('将停用成员 #')}{member.id}{t('，撤销访问权限、小队归属和专属邀请。保留已完成工作、已发布版本及')} {date} {t('之前的投入。')}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          {impact.length > 0 && (
            <>
              <p className="text-xs font-medium">{obligations.length} {t('项职责 ·')} {future.length} {t('段安排 ·')} {memberSquads.length} {t('个小团队')}</p>
              <ScrollShadow size={18} orientation="vertical"
                className="max-h-44 divide-y divide-border rounded-xl border border-border overscroll-contain text-xs">
                {impact.map((line, index) => <p key={index} className="px-3 py-2 wrap-anywhere">{line}</p>)}
              </ScrollShadow>
            </>
          )}
          {(obligations.length > 0 || future.length > 0) && (
            <Field id="depart-replacement" label={t('接替成员')} description={target
              ? t('未完成职责和在途交接由接替人处理。冻结版本重开时核对接替人，失效则待转交。')
              : t('未完成工作将取消指派，进行中的确认进入待转交。')}>
              <OptionSelect id="depart-replacement" aria-label={t('接替成员')} value={String(replacementId)} disabled={busy}
                options={[{ label: t('留空待处理'), value: '0' },
                  ...candidates.filter(a => !cloud || !!a.userId).map(a => ({ value: String(a.id), label: memberLabel(a) }))]}
                onChange={id => { setReplacement(Number(id)); setTransfer(false) }} />
            </Field>
          )}
          {future.length > 0 && (
            target ? (
              <Tabs value={transfer ? 'transfer' : 'end'} onValueChange={key => setTransfer(key === 'transfer')}>
                <TabsList aria-label={t('后续安排')}>
                  <TabsTrigger disabled={busy} value="end">{t('结束后续安排')}</TabsTrigger>
                  <TabsTrigger disabled={busy} value="transfer">{t('交给接替人')}</TabsTrigger>
                </TabsList>
              </Tabs>
            ) : <p className="text-xs text-muted">{t('未选择接替人，以上安排从今天起结束。')}</p>
          )}
          {changed && <div role="alert" className="text-xs">
            {t('规划已变更，请核对最新清单。')}<Button size="xs" variant="outline" type="button" onClick={review}>{t('已核对')}</Button>
          </div>}
          <ErrorLine message={invalid ? problem || t('接替人已失效，请重新选择。') : error} />
          {error && !changed && <ReloadPlanning />}
        </DialogBody>
        <DialogFooter className="flex-row justify-end gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>{t('取消')}</Button>
          <Button type="button" variant="destructive" disabled={busy || invalid || changed} isPending={busy}
            onClick={() => void save({ kind: 'depart', actorId: member.id, date, replacementId, transferAssignments: transfer })}>
            {t('确认移除')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
