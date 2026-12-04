import { useEffect, useRef, useState } from 'react'
import { checkRelease, fetchedAtLabel, needsReleaseConfirm } from '../../lib/release-check'
import type { ReleaseFacts } from '../../lib/release-check'
import { useWorkspace } from '../../lib/workspace-store'
import { Button } from '../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog'
import { Spinner } from '../ui/spinner'

const slowCheck = 400

// 发布前核对：只提醒不拦截。全部为 0 时直接 onDone(true)，不弹框；核对超过 400ms 才显示等待状态。
export function ReleaseCheckDialog({ versionId, name, onDone }: {
  versionId: number
  name: string
  onDone: (confirmed: boolean) => void
}) {
  const [facts, setFacts] = useState<ReleaseFacts>()
  const [slow, setSlow] = useState(false)
  const done = useRef(onDone)
  useEffect(() => { done.current = onDone })

  useEffect(() => {
    let active = true
    const timer = window.setTimeout(() => setSlow(true), slowCheck)
    const requirements = useWorkspace.getState().data?.requirements.filter(item => item.versionId === versionId) ?? []
    void checkRelease(versionId, requirements).then(result => {
      window.clearTimeout(timer)
      if (!active) return
      if (needsReleaseConfirm(result)) setFacts(result)
      else done.current(true)
    })
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [versionId])

  if (!facts && !slow) return null
  const rows = facts ? [
    { label: '未完成的需求', value: facts.unfinished, unit: '条' },
    { label: 'Git 异常项目', value: facts.gitIssues, unit: '个', git: true },
    { label: '未合并的项目', value: facts.unmerged, unit: '个', git: true },
    { label: '需求已完成但交付未完成', value: facts.doneButUndelivered, unit: '条' },
  ].filter(row => row.value > 0) : []
  const gitShown = !!facts && (facts.gitError !== '' || rows.some(row => row.git))

  return (
    <Dialog open onOpenChange={open => { if (!open) onDone(false) }}>
      <DialogContent role="alertdialog" showCloseButton={false} onInteractOutside={event => event.preventDefault()}
        className="sm:max-w-sm">
        <DialogHeader className="min-w-0 text-left">
          <DialogTitle className="wrap-anywhere">发布版本「{name}」？</DialogTitle>
          <DialogDescription>
            {facts ? '发布前核对到以下情况，确认后仍可发布。' : (
              <span role="status" className="flex items-center gap-2"><Spinner aria-hidden="true" />正在核对本地记录…</span>
            )}
          </DialogDescription>
        </DialogHeader>
        {facts && (
          <div className="space-y-1.5 text-sm">
            <dl className="divide-y rounded-lg border">
              {rows.map(row => (
                <div key={row.label} className="flex items-center justify-between gap-3 px-3 py-1.5">
                  <dt className="text-muted-foreground">{row.label}</dt>
                  <dd className="font-medium tabular-nums">{row.value} {row.unit}</dd>
                </div>
              ))}
            </dl>
            {facts.gitError && <p role="alert" className="text-xs text-danger wrap-anywhere">Git 核对失败，数字可能不全。{facts.gitError}</p>}
            {gitShown && <p className="text-xs text-muted-foreground">{fetchedAtLabel(facts)}</p>}
          </div>
        )}
        <DialogFooter className="flex-row justify-end">
          <Button type="button" variant="outline" onClick={() => onDone(false)}>取消</Button>
          <Button type="button" disabled={!facts} onClick={() => onDone(true)}>仍然发布</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
