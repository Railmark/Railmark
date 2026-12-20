import { AlertTriangle, Info } from 'lucide-react'
import type { ReactNode } from 'react'
import type { GitBranch } from '../../../lib/mygo-git'
import { Alert, AlertDescription } from '../../ui/alert'
import { Button } from '../../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../ui/dialog'

export type GitBranchAction =
  | { kind: 'pull' }
  | { kind: 'checkout' | 'merge' | 'checkout-remote' | 'delete', branch: GitBranch }

export const gitActionLabels = {
  checkout: { pending: '正在切换分支…', done: '已切换到' },
  'checkout-remote': { pending: '正在检出远程分支…', done: '已检出本地分支' },
  pull: { pending: '正在拉取上游…', done: '已拉取' },
  merge: { pending: '正在合并分支…', done: '已合并' },
  delete: { pending: '正在删除分支…', done: '已删除分支' },
}

export const gitInProgressLabels: Record<string, string> = {
  merge: '合并',
  rebase: '变基',
  'cherry-pick': '拣选',
  revert: '回退',
}

export const externalAbortHint = '此处暂不可中止，请使用受信任的外部 Git 客户端。'

export function ConfirmAbortGit({ op, busy, onClose, onConfirm }: {
  op: string, busy: boolean, onClose: () => void, onConfirm: () => void,
}) {
  const label = gitInProgressLabels[op] ?? op
  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}>
      <DialogContent size="sm" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>中止{label}操作</DialogTitle>
          <DialogDescription>
            Git 将尝试恢复操作前的状态。请先保留需要的未提交改动。
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose} autoFocus>取消</Button>
          <Button type="button" variant="destructive" disabled={busy} onClick={onConfirm}>
            {busy ? '中止中…' : `确认中止${label}`}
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
          <DialogTitle>合并分支</DialogTitle>
          <DialogDescription className="space-y-1.5">
            <span className="block">来源分支 <code className="font-mono text-foreground wrap-anywhere">{source.name}</code></span>
            <span className="block">当前目标 <code className="font-mono text-foreground wrap-anywhere">{target}</code></span>
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} autoFocus>取消</Button>
          <Button type="button" onClick={onConfirm}>确认合并</Button>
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
