import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useWorkspace } from '@/lib/workspace-store'
import { useTeamStore } from '@/lib/cloud/team-store'
import { currentMember } from '@/lib/collab/plan'
import { useCollab } from '@/lib/collab/store'
import { applyState, stateAction } from '@/lib/collab/flow-state'
import type { CollabSession } from '@/lib/collab/types'
import { requirementStateLabel } from '@/lib/constants'
import { t } from '@/lib/i18n'
import { readableError } from '@/lib/utils'

export function FlowStateAction({ session }: { session: CollabSession }) {
  const data = useWorkspace(state => state.data)
  const member = useTeamStore(state => currentMember(state).member)
  const sessions = useCollab(state => state.sessions)
  const busy = useCollab(state => state.offline || state.busy.includes(session.id))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const req = data?.requirements.find(row => row.id === session.requirementId)
  if (!data || !req) return null
  const pending = stateAction(session, req, data, member, sessions, busy)
  if (!pending) return null
  const state = requirementStateLabel(pending.state)
  const apply = async () => {
    const change = t('将「{0}」从 {1} 更新为 {2}？', req.title, requirementStateLabel(req.state), state)
    const notice = session.docs.some(doc => doc.kind === 'report') ? '\n' + t('更新会增加需求修订号，旧验收报告将失效。再次验收前须重新验证。') : ''
    if (!window.confirm(change + notice)) return
    setSaving(true)
    setError('')
    try { await applyState(session, pending.messageId) }
    catch (e) { setError(readableError(e)) }
    finally { setSaving(false) }
  }
  return <div className="grid gap-1 text-xs wrap-anywhere">
    <span>{pending.stage} · {t('待应用')} · {state}</span>
    {pending.reason ? <span className="text-muted">{t(pending.reason)}</span>
      : <Button size="xs" variant="outline" disabled={saving} onClick={apply}>{t('更新需求状态')}</Button>}
    {error && <p role="alert" className="text-danger">{error}</p>}
  </div>
}
