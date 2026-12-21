import { t } from '@/lib/i18n'
import { AlertTriangle, Info } from 'lucide-react'
import type { ReactNode } from 'react'
import type { GitBranch } from '@/lib/mygo-git'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

export type GitBranchAction =
  | { kind: 'pull' }
  | { kind: 'checkout' | 'merge' | 'checkout-remote' | 'delete', branch: GitBranch }

export const gitActionLabels = {
  checkout: { get pending() { return t('正在切换分支…') }, get done() { return t('已切换到') } },
  'checkout-remote': { get pending() { return t('正在检出远程分支…') }, get done() { return t('已检出本地分支') } },
  pull: { get pending() { return t('正在拉取上游…') }, get done() { return t('已拉取') } },
  merge: { get pending() { return t('正在合并分支…') }, get done() { return t('已合并') } },
  delete: { get pending() { return t('正在删除分支…') }, get done() { return t('已删除分支') } },
}

export const gitInProgressLabels: Record<string, string> = {
  get merge() { return t('合并') },
  get rebase() { return t('变基') },
  get 'cherry-pick'() { return t('拣选') },
  get revert() { return t('回退') },
}

export const externalAbortHint = () => t('此处暂不可中止，请使用受信任的外部 Git 客户端。')

export function ConfirmAbortGit({ op, busy, onClose, onConfirm }: {
  op: string, busy: boolean, onClose: () => void, onConfirm: () => void,
}) {
  const label = gitInProgressLabels[op] ?? op
  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}>
      <DialogContent size="sm" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{t('中止{0}操作', label)}</DialogTitle>
          <DialogDescription>
            {t('Git 将尝试恢复操作前的状态。请先保留需要的未提交改动。')}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose} autoFocus>{t('取消')}</Button>
          <Button type="button" variant="destructive" disabled={busy} onClick={onConfirm}>
            {busy ? t('中止中…') : t('确认中止{0}', label)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function ConfirmGitMerge({ source, target, onClose, onConfirm }: {
  source: GitBranch, target: string, onClose: () => void, onConfirm: () => void,
}) {
  return (
    <Dialog open onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent size="sm" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{t('合并分支')}</DialogTitle>
          <DialogDescription className="space-y-1.5">
            <span className="block">{t('来源分支')} <code className="font-mono text-foreground wrap-anywhere">{source.name}</code></span>
            <span className="block">{t('当前目标')} <code className="font-mono text-foreground wrap-anywhere">{target}</code></span>
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} autoFocus>{t('取消')}</Button>
          <Button type="button" onClick={onConfirm}>{t('确认合并')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function GitIssues({ issues, children }: { issues: string[], children?: ReactNode }) {
  return (
    <Alert variant="destructive" className="border border-danger/30 bg-danger/5 px-2.5 py-1.5 text-xs">
      <AlertTriangle aria-hidden="true" className="text-danger" />
      <AlertDescription className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
        <ul className="min-w-0 flex-1 space-y-0.5">{issues.map(issue => <li className="wrap-anywhere" key={issue}>{issue}</li>)}</ul>
        {children && <div className="flex shrink-0 flex-wrap items-center gap-1.5">{children}</div>}
      </AlertDescription>
    </Alert>
  )
}

// 异常用警告样式；中性提示用默认样式。操作按钮跟在最后一块下面。
export function GitAlerts({ issues, notices, children }: { issues: string[], notices: string[], children?: ReactNode }) {
  return (
    <div className="space-y-1">
      {issues.length > 0 && <GitIssues issues={issues}>{!notices.length && children}</GitIssues>}
      {notices.length > 0 && (
        <Alert className="px-2.5 py-1.5 text-xs">
          <Info aria-hidden="true" />
          <AlertDescription className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
            <ul className="min-w-0 flex-1 space-y-0.5">{notices.map(notice => <li className="wrap-anywhere" key={notice}>{notice}</li>)}</ul>
            {children && <div className="flex shrink-0 flex-wrap items-center gap-1.5">{children}</div>}
          </AlertDescription>
        </Alert>
      )}
    </div>
  )
}
