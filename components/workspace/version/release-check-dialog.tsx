import { ScrollArea } from '@/components/ui/scroll-area'
import { ContentSkeleton } from '@/components/ui/content-skeleton'
import { t } from '@/lib/i18n'
import { useEffect, useRef, useState } from 'react'
import { recordBatchFetch } from '@/lib/delivery-git'
import { fetchDirectories } from '@/lib/git-operations'
import { checkRelease, fetchedAtLabel } from '@/lib/release-check'
import type { ReleaseFacts } from '@/lib/release-check'
import { readableError } from '@/lib/utils'
import { useTeamStore } from '@/lib/cloud/team-store'
import { handoffTasks } from '@/lib/planning/handoff-tasks'
import { overloads } from '@/lib/planning/capacity'
import { generation } from '@/lib/cloud/scope'
import { isDesktopRuntime } from '@/lib/cloud/runtime'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

const slowCheck = 400

// 发布允许显式接受风险，未结交接在重新打开版本前冻结。
export function ReleaseCheckDialog({ versionId, name, onDone, onReady }: {
  versionId: number
  name: string
  onDone: (confirmed: boolean) => void
  onReady?: () => void
}) {
  const data = useWorkspace(s => s.data)
  const actors = useTeamStore(s => s.actors)
  const pending = data ? handoffTasks(data).filter(task => task.item.versionId === versionId && !task.frozen) : []
  const owner = (id: number) => id
    ? (actors.find(actor => actor.id === id)?.displayName ?? t('待核对')) + ' #' + id
    : t('管理员处理转交')
  const reqs = data?.requirements.filter(r=>r.versionId===versionId && r.state!=='canceled') ?? []
  const assignments = data?.planning?.assignments ?? []
  const mine = assignments.filter(a=>a.versionId===versionId)
  const conflicts = overloads(assignments,data?.versions ?? []).filter(c=>mine.some(a=>c.ids.includes(a.id)))
  const unchecked = !isDesktopRuntime() || !reqs.some(r=>r.projects.some(d=>d.directoryId>0))
  const token=generation()
  const [facts, setFacts] = useState<ReleaseFacts>()
  const [slow, setSlow] = useState(false)
  const [fetching, setFetching] = useState(false)
  const [fetchError, setFetchError] = useState('')

  const opener = useRef<HTMLElement | null>(null)


  // 核对前 400ms 不渲染对话框，所以在首次渲染时记下打开它的元素。
  if (opener.current === null && typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
    && document.activeElement !== document.body) {
    opener.current = document.activeElement
  }

  useEffect(() => {
    let active = true
    setFacts(undefined)
    const timer = window.setTimeout(() => setSlow(true), slowCheck)
    const requirements = useWorkspace.getState().data?.requirements.filter(item => item.versionId === versionId) ?? []
    void checkRelease(versionId, requirements).then(result => {
      window.clearTimeout(timer)
      if (!active||generation()!==token) return
      setFacts(result)
    }).catch(problem=>{if(active&&token===generation()){setFetchError(readableError(problem));setSlow(true)}})
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [versionId])

  useEffect(() => {
    if (facts || slow) onReady?.()
  }, [facts, slow, onReady])

  async function fetchAllAndRecheck(): Promise<void> {
    if (fetching) return
    setFetching(true)
    setFetchError('')
    try {
      const results = await fetchDirectories(reqs)
      if(token!==generation())return
      recordBatchFetch(results)
      const failed = results.filter(item => item.error)
      if (failed.length) setFetchError(t('{0} 个目录拉取失败，仍按已有记录核对', failed.length))
      const requirements = useWorkspace.getState().data?.requirements.filter(item => item.versionId === versionId) ?? []
      const next = await checkRelease(versionId, requirements)
      if(token===generation())setFacts(next)
    } catch (problem) {
      setFetchError(readableError(problem))
    } finally {
      setFetching(false)
    }
  }

  if (!facts && !slow) return null
  const rows = facts ? [
    { label: t('在途交接'), value: pending.length, unit: t('条') },
    { label: t('未完成的需求'), value: facts.unfinished, unit: t('条') },
    { label: t('未指派'), value: reqs.filter(r=>!r.assigneeActorId && r.state!=='done').length, unit: t('条') },
    { label: t('投入超配'), value: conflicts.length, unit: t('段') },
    { label: t('未排时间'), value: mine.filter(a=>!a.startDate).length, unit: t('人') },
    { label: t('有未提交改动的项目'), value: facts.dirtyProjects, unit: t('个'), git: true },
    { label: t('Git 异常项目'), value: facts.gitIssues, unit: t('个'), git: true },
    { label: t('未合入的项目'), value: facts.unmerged, unit: t('个'), git: true },
    { label: t('需求已完成但交付未完成'), value: facts.doneButUndelivered, unit: t('条') },
  ].filter(row => row.value > 0) : []
  const gitShown = !!facts?.checks.length
  const risky = !!rows.length || !!facts?.checks.some(check=>check.state!=='passed')

  return (
    <Dialog open onOpenChange={open => { if (!open) onDone(false) }}>
      <DialogContent role="alertdialog" showCloseButton={false} onInteractOutside={event => event.preventDefault()}
        onCloseAutoFocus={event => {
          event.preventDefault()
          if (opener.current?.isConnected) opener.current.focus({ preventScroll: true })
        }}
        className="sm:max-w-sm">
        <DialogHeader className="min-w-0 text-left">
          <DialogTitle className="wrap-anywhere">{t('发布版本「{0}」？', name)}</DialogTitle>
          <DialogDescription>
            {facts ? (risky ? t('发布前核对到以下情况，确认后仍可发布。') : t('未发现尚未处理的规划事项。')) : (
              <ContentSkeleton rows={3} label={t('正在核对本地记录…')} />
            )}
          </DialogDescription>
        </DialogHeader>
        {facts && (
          <ScrollArea scrollbarSize="thin" className="min-h-0 flex-1" viewportProps={{ size: 0, className: 'space-y-2.5 text-sm' }}>
            <dl className="divide-y divide-border/70 rounded-xl border border-border/70">
              {rows.map(row => (
                <div key={row.label} className="flex items-center justify-between gap-3 px-3 py-1.5">
                  <dt className="text-muted">{row.label}</dt>
                  <dd className="font-medium tabular-nums">{row.value} {row.unit}</dd>
                </div>
              ))}
            </dl>
            {!!pending.length && <section aria-label={t('在途交接明细')} className="space-y-2">
              <p className="text-warning-soft-foreground">{t('发布后交接将冻结，重新打开版本后恢复待办。')}</p>
              <ul className="space-y-2">
                {pending.map(({item, label, ownerId}) => <li key={item.id} className="wrap-anywhere">
                  <p>{item.key} · {item.title}</p>
                  <p className="text-xs text-muted">{label} · {owner(ownerId)}</p>
                </li>)}
              </ul>
            </section>}
            {gitShown && <ul aria-label={t('逐项 Git 核对')} className="divide-y divide-separator text-xs">
              {facts.checks.map((row,i)=><li key={i} className="space-y-1 py-2 wrap-anywhere">
                <p className="font-medium">{row.name}</p>
                <span className={row.state==='passed'?'text-success':row.state==='failed'?'text-danger':'text-muted'}>
                  {{unchecked:t('未检查'),failed:t('检查失败'),risk:t('存在风险'),passed:t('检查通过')}[row.state]} · {row.reason}
                </span>
                {row.path && <p className="font-mono text-muted">{row.path}</p>}
              </li>)}
            </ul>}
            {unchecked && !gitShown && <p className="text-xs text-muted">{t('Git 未检查 · 无可用的本地仓库')}</p>}
            {conflicts.map(c=><p key={c.actorId + c.startDate} className="text-xs text-warning">#{c.actorId} · {c.startDate} {t('至')} {c.endDate} · {c.percent}%</p>)}
            {facts.gitError && <p role="alert" className="text-xs text-danger wrap-anywhere">{t('Git 核对失败，数字可能不全。')}{facts.gitError}</p>}
            {fetchError && <p role="alert" className="text-xs text-danger wrap-anywhere">{fetchError}</p>}
            {gitShown && !unchecked && <p className="text-xs text-muted">{t('{0}。仅比较本地提交，PR 合并、CI 和部署状态需另行核对。', fetchedAtLabel(facts))}</p>}
          </ScrollArea>
        )}
        <DialogFooter className="mt-1 flex-row flex-wrap items-center justify-end gap-2">
          {facts && !unchecked && (gitShown || facts.neverFetched) && (
            <Button type="button" variant="ghost" size="sm" className="me-auto text-muted hover:text-foreground"
              disabled={fetching} isPending={fetching} onClick={() => void fetchAllAndRecheck()}>
              {t('同步远端并重核')}
            </Button>
          )}
          <Button type="button" variant="outline" disabled={fetching} onClick={() => onDone(false)}>{t('取消')}</Button>
          <Button type="button" disabled={!facts || fetching} onClick={() => onDone(true)}>{risky ? t('仍然发布') : t('确认发布')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
