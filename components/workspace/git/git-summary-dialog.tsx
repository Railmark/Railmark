'use client'

import { Check, Copy, ExternalLink } from 'lucide-react'
import { useEffect, useState } from 'react'
import { isLocalGitAvailable } from '../../../lib/workspace-adapter'
import { compareBranch } from '../../../lib/git-push'
import { buildCompareUrl } from '../../../lib/git-remote-links'
import { Desk } from '../../../lib/mygo'
import { Tracker, type GitDeliverySummary } from '../../../lib/mygo-tracker'
import { readableError } from '../../../lib/utils'
import { useWorkspace } from '../../../lib/workspace-store'
import { Button } from '../../ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../ui/dialog'
import { ErrorLine } from '../../ui/form-parts'
import { ScrollArea } from '../../ui/scroll-area'
import { Spinner } from '../../ui/spinner'

export function GitSummaryDialog({ requirementId, onClose }: {
  requirementId: number
  onClose: () => void
}) {
  const [summary, setSummary] = useState<GitDeliverySummary>()
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const workspace = useWorkspace(state => state.data)
  const [refs,setRefs]=useState(new Map<number,{ref:string}[]>())
  const prLinks = (() => {
    const req = workspace?.requirements.find(item => item.id === requirementId)
    if (!req) return []
    const seen = new Set<string>()
    return req.projects.flatMap(delivery => {
      const remote = workspace?.projects.find(p => p.id === delivery.projectId)
        ?.directories.find(d => d.id === delivery.directoryId)?.remote ?? ''
      const link = buildCompareUrl(remote,delivery.baseBranch,compareBranch(delivery.branch,delivery.pushTarget,refs.get(delivery.directoryId)??[]))
      if (!link || seen.has(link.url)) return []
      seen.add(link.url)
      return [{ name: delivery.projectName, ...link }]
    })
  })()

  useEffect(() => {
    let active = true
    setError('')
    setSummary(undefined)
    if(!isLocalGitAvailable()){setError('仅桌面本地需求支持 Git 摘要');return}
    const ids=new Set(workspace?.requirements.find(r=>r.id===requirementId)?.projects.map(d=>d.directoryId))
    void Promise.all([...ids].map(async id=>[id,await Tracker.gitBranches(id,'').catch(()=>[])] as const))
      .then(items=>{if(active)setRefs(new Map(items))})
    Tracker.buildRequirementSummary(requirementId).then(result => {
      if (active) setSummary(result)
    }).catch(problem => {
      if (active) setError(readableError(problem))
    })
    return () => { active = false }
  }, [requirementId, attempt])

  async function copyMarkdown(): Promise<void> {
    if (!summary?.markdown) return
    try {
      await Desk.copyText(summary.markdown)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch (problem) {
      setError(readableError(problem))
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent size="lg" scroll="inside">
        <DialogHeader>
          <DialogTitle>提测 / MR 变更摘要</DialogTitle>
          <DialogDescription>汇总需求信息、子任务进度及各仓库相对目标分支的提交与变更统计</DialogDescription>
        </DialogHeader>
        <DialogBody>
          {error && (
            <div className="space-y-2">
              <ErrorLine message={error} />
              <Button type="button" size="xs" variant="outline" onClick={() => setAttempt(v => v + 1)}>重试</Button>
            </div>
          )}
          {!summary && !error && (
            <p role="status" className="flex items-center gap-2 py-4 text-sm text-muted">
              <Spinner aria-hidden="true" />正在汇总提交与差异统计…
            </p>
          )}
          {summary && (
            <div className="space-y-2.5">
              <ScrollArea className="max-h-[52dvh] rounded-xl border border-border/70 bg-surface">
                <pre className="p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap wrap-anywhere select-text">
                  {summary.markdown}
                </pre>
              </ScrollArea>
              {prLinks.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {prLinks.map(link => (
                    <Button key={link.url} type="button" size="xs" variant="outline"
                      onClick={() => void Desk.openLink(link.url).catch(problem => setError(readableError(problem)))}>
                      <ExternalLink aria-hidden="true" />
                      {prLinks.length === 1 ? `打开 ${link.hostLabel}` : `${link.name} · ${link.hostLabel}`}
                    </Button>
                  ))}
                </div>
              )}
            </div>
          )}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>关闭</Button>
          <Button type="button" disabled={!summary?.markdown} onClick={() => void copyMarkdown()}>
            {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            {copied ? '已复制' : '复制 Markdown'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
