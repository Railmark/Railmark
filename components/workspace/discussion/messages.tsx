import { t, appLocale } from '../../../lib/i18n'
import { Bell } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTeamStore } from '../../../lib/cloud/team-store'
import { generation } from '../../../lib/cloud/scope'
import { useWorkspace } from '../../../lib/workspace-store'
import { WorkspaceAdapter } from '../../../lib/workspace-adapter'
import {
  DISCUSSION_CHANGED,
  goToSource,
  INBOX_CHANGED,
  refreshInbox,
  useInbox,
  type Notice,
} from '../../../lib/discussion/inbox'
import type { Requirement } from '../../../lib/mygo'
import { Button } from '../../ui/button'
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '../../ui/dialog'

export function Messages({ onOpen }: { onOpen: (item: Requirement) => void }) {
  const cloud = useTeamStore((s) => !!s.user && s.teams.some((t) => t.id === s.activeTeamId && t.source === 'cloud'))
  const [open, setOpen] = useState(false)
  const [problem, setProblem] = useState('')
  const { items, error } = useInbox()
  const requirements = useWorkspace((s) => s.data?.requirements)
  const count = items.filter((item) => !item.readAt).length
  useEffect(() => {
    if (!cloud) return
    const read = () => void refreshInbox()
    read()
    window.addEventListener(INBOX_CHANGED, read)
    window.addEventListener('online', read)
    window.addEventListener('focus', read)
    const timer = setInterval(read, 60000)
    return () => {
      clearInterval(timer)
      window.removeEventListener(INBOX_CHANGED, read)
      window.removeEventListener('online', read)
      window.removeEventListener('focus', read)
    }
  }, [cloud])
  if (!cloud) return null
  async function visit(item: Notice) {
    const token = generation()
    setProblem('')
    try {
      const rows = await WorkspaceAdapter.comments(item.requirementId)
      const req = useWorkspace.getState().data?.requirements.find((r) => r.id === item.requirementId)
      if (!req || !rows.some((r) => r.id === item.id)) throw new Error()
      setOpen(false)
      goToSource({ requirementId: req.id, commentId: item.id })
      onOpen(req)
      window.dispatchEvent(new Event(DISCUSSION_CHANGED))
    } catch {
      if (token === generation()) setProblem(t('无法打开原评论，请检查网络或访问权限。'))
    }
  }
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          setOpen(true)
          setProblem('')
          void refreshInbox()
        }}
        aria-label={t('消息中心，') + count + t(' 条未读')}
      >
        <Bell />
        {count > 0 && <span className="text-accent-soft-foreground">{count}</span>}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="sm" scroll="inside">
          <DialogHeader>
            <DialogTitle>{t('消息中心 ·')} {count} {t('条未读')}</DialogTitle>
          </DialogHeader>
          <DialogBody>
            {(error || problem) && (
              <p role="alert" className="text-sm text-danger">
                {error || problem}
                <Button
                  size="xs"
                  onClick={() => {
                    setProblem('')
                    void refreshInbox()
                  }}
                >
                  {t('重试')}
                </Button>
              </p>
            )}
            {!error && !items.length && <p className="text-sm text-muted">{t('暂无回复或提及')}</p>}
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => void visit(item)}
                className="space-y-1 rounded-lg p-3 text-start text-sm wrap-anywhere hover:bg-default"
              >
                <span className="block text-xs text-muted">
                  {!item.readAt && <b className="me-2 text-accent-soft-foreground">{t('未读')}</b>}
                  {item.authorName} #{item.authorId} {item.mentioned ? t('提到了你') : t('回复了你')} ·{' '}
                  {new Date(item.createdAt).toLocaleString(appLocale)}
                </span>
                <strong>{requirements?.find((r) => r.id === item.requirementId)?.title}</strong>
                <span className="block">{item.excerpt}</span>
              </button>
            ))}
          </DialogBody>
        </DialogContent>
      </Dialog>
    </>
  )
}
