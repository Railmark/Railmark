'use client'

import { ContentSkeleton } from '@/components/ui/content-skeleton'
import { t } from '@/lib/i18n'
import { useLocale } from '@/lib/i18n/use-locale'
import { Check, Copy, ExternalLink } from 'lucide-react'
import { useEffect, useState } from 'react'
import { isLocalGitAvailable } from '@/lib/workspace-adapter'
import { useGitComparisons } from './use-git-comparisons'
import { Desk } from '@/lib/mygo'
import { Tracker, type GitDeliverySummary } from '@/lib/mygo-tracker'
import { readableError } from '@/lib/utils'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ErrorLine } from '@/components/ui/form-parts'
import { ScrollArea } from '@/components/ui/scroll-area'

export function GitSummaryDialog({ requirementId, onClose }: {
  requirementId: number
  onClose: () => void
}) {
  const [summary, setSummary] = useState<GitDeliverySummary>()
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const locale = useLocale()
  const workspace = useWorkspace(state => state.data)
  const req = workspace?.requirements.find(item => item.id === requirementId)
  const { links: prLinks, open } = useGitComparisons((req?.projects ?? []).map(d => ({
    projectId: d.projectId, directoryId: d.directoryId, path: d.path, name: d.projectName, base: d.baseBranch,
    delivery: { requirementId, group: d.group, branch: d.branch, target: d.pushTarget },
  })), attempt)

  useEffect(() => {
    let active = true
    setError('')
    setSummary(undefined)
    if(!isLocalGitAvailable()){setError(t('仅桌面本地需求支持 Git 摘要'));return}
    Tracker.buildRequirementSummary(requirementId).then(result => {
      if (active) setSummary(result)
    }).catch(problem => {
      if (active) setError(readableError(problem))
    })
    return () => { active = false }
  }, [requirementId, attempt, locale])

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
          <DialogTitle>{t('提测 / MR 变更摘要')}</DialogTitle>
          <DialogDescription>{t('汇总需求信息、子任务进度及各仓库相对目标分支的提交与变更统计')}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          {error && (
            <div className="space-y-2">
              <ErrorLine message={error} />
              <Button type="button" size="xs" variant="outline" onClick={() => setAttempt(v => v + 1)}>{t('重试')}</Button>
            </div>
          )}
          {!summary && !error && (
            <ContentSkeleton rows={8} label={t('正在汇总提交与差异统计…')} />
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
                      onClick={() => void open(link).catch(problem => setError(readableError(problem)))}>
                      <ExternalLink aria-hidden="true" />
                      {prLinks.length === 1 ? t('打开 {0}', link.hostLabel) : `${link.name} · ${link.hostLabel}`} · {t('本机跟踪记录')}
                    </Button>
                  ))}
                </div>
              )}
            </div>
          )}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>{t('关闭')}</Button>
          <Button type="button" disabled={!summary?.markdown} onClick={() => void copyMarkdown()}>
            {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            {copied ? t('已复制') : t('复制 Markdown')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
