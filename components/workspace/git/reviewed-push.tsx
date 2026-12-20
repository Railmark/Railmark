import { Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { generation } from '../../../lib/cloud/scope'
import { applyGit, type Review } from '../../../lib/git-operations'
import { GitOps, type PushPreview } from '../../../lib/mygo-git'
import { isLocalGitAvailable } from '../../../lib/workspace-adapter'
import { useWorkspace } from '../../../lib/workspace-store'
import { readableError } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { Dialog, DialogContent, DialogTitle, DialogHeader, DialogBody, DialogFooter } from '../../ui/dialog'

export function ReviewedPush({
  review,
  bound,
  target,
  disabled,
  onSuccess,
  onError,
  onRefresh,
}: {
  review: Review
  bound?: string
  target: string
  disabled: boolean
  onSuccess: (text: string) => void
  onError: (text: string) => void
  onRefresh: () => void
}) {
  const [open, setOpen] = useState(false)
  const [preview, setPreview] = useState<PushPreview>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)
  const project = useWorkspace((s) => s.data?.projects.find((p) => p.id === review.target.projectId)?.name)
  const { snapshot: s } = review
  const mismatch = bound !== undefined && bound !== s.branch
  const reason = !isLocalGitAvailable()
    ? '云端交付无法在本机验权，推送已停用'
    : !s.branch || !s.head
      ? '请先检出已提交的本地分支'
      : bound === ''
        ? '请先绑定需求开发分支'
        : mismatch
          ? '检出分支与需求绑定不一致，请切换到需求分支'
          : s.staged || s.unstaged || s.untracked || s.conflicted || s.inProgressOp
            ? '提交改动或结束进行中的操作后可推送'
            : ''
  async function prepare(choice: string) {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      const value = await GitOps.preparePush(review.token, choice)
      if (
        review.generation !== generation() ||
        value.head !== s.head ||
        value.path !== review.target.path ||
        value.source !== s.branch
      )
        throw new Error('推送来源已变化，请刷新')
      setPreview(value)
    } catch (e) {
      setError(readableError(e))
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  async function push() {
    if (!preview || pending.current || reason || disabled) return
    pending.current = true
    setBusy(true)
    try {
      await applyGit({ ...review, token: preview.token }, 'push', preview.target, preview.source)
      onSuccess('已推送到 origin/' + preview.target)
    } catch (e) {
      onError(readableError(e))
    } finally {
      setOpen(false)
      setBusy(false)
      pending.current = false
      onRefresh()
    }
  }
  if (reason) return <span className="text-xs text-muted">{reason}</span>
  return (
    <>
      <Button
        type="button"
        size="xs"
        variant="outline"
        disabled={disabled || busy}
        onClick={() => {
          setOpen(true)
          setPreview(undefined)
          setError('')
          if (!target.startsWith('origin/')) void prepare('')
        }}
      >
        <Upload />
        核对推送
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!busy) setOpen(next)
        }}
      >
        <DialogContent scroll="inside" size="md" showCloseButton={!busy}>
          <DialogHeader>
            <DialogTitle>核对推送</DialogTitle>
          </DialogHeader>
          <DialogBody className="space-y-2 text-sm wrap-anywhere">
            <p>
              {project} · {bound === undefined ? '项目当前分支' : '需求交付'}
            </p>
            <p className="font-mono text-xs text-muted">{review.target.path}</p>
            <p>
              实际检出　<code>{s.branch}</code>
            </p>
            <code className="block select-text text-xs">{s.head}</code>
            {preview ? (
              <>
                <p>
                  远端　{preview.remote} · {preview.address}
                </p>
                <p>
                  目标分支　<code>{preview.target}</code>
                </p>
                <p className="text-xs text-muted">仅推送上述提交，不更改上游跟踪设置。</p>
              </>
            ) : (
              target.startsWith('origin/') && (
                <>
                  <p>原目标 {target} 有两种解释，请核对后选择。</p>
                  <Button disabled={busy} variant="outline" onClick={() => void prepare('tracking')}>
                    按远端跟踪引用解释
                  </Button>
                  <p>实际分支　{target.slice(7)}</p>
                  <Button disabled={busy} variant="outline" onClick={() => void prepare('literal')}>
                    保留分支名中的 origin/
                  </Button>
                </>
              )
            )}
            {error && (
              <p role="alert" className="text-danger">
                {error}
              </p>
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" disabled={busy} onClick={() => setOpen(false)}>
              取消
            </Button>
            <Button disabled={!preview || busy || disabled} isPending={busy} onClick={() => void push()}>
              确认推送
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
