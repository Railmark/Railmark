'use client'

import { Check, Copy } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Desk } from '../../../lib/mygo'
import { Tracker, type GitDeliverySummary } from '../../../lib/mygo-tracker'
import { readableError } from '../../../lib/utils'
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

  useEffect(() => {
    let active = true
    setError('')
    setSummary(undefined)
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
            <ScrollArea className="max-h-[52dvh] rounded-xl border border-border/70 bg-surface">
              <pre className="p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap wrap-anywhere select-text">
                {summary.markdown}
              </pre>
            </ScrollArea>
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
