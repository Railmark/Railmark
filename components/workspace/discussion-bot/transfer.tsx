import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useTeamStore } from '@/lib/cloud/team-store'
import { generation, ensureCurrent } from '@/lib/cloud/scope'
import { currentMember } from '@/lib/collab/plan'
import { launch, openSession, useCollabList } from '@/lib/collab/store'
import { frozenDocument, changedDocument } from '@/lib/consult/adopt'
import type { Comment } from '@/lib/discussion/types'
import { WorkspaceAdapter } from '@/lib/workspace-adapter'
import type { Requirement } from '@/lib/mygo'
import { t } from '@/lib/i18n'
import { readableError } from '@/lib/utils'
import { FlowPreview, useFlowPreview } from '../collab/flow-preview'
import { readDraft, writeDraft } from '../collab/drafts'

export function Transfer({ item, row, original }: { item: Requirement; row: Comment; original: string }) {
  const sessions = useCollabList().filter(s => s.requirementId === item.id && s.status !== 'completed')
  const state = useTeamStore()
  const flows = state.workflows.filter(f => f.teamId === state.activeTeamId && f.enabled && !sessions.some(s => s.workflowId === f.id))
  const [value, set] = useState(sessions.length ? 's' + sessions[0].id : 'f' + flows[0]?.id)
  const session = sessions.find(s => 's' + s.id === value)
  const flow = flows.find(f => 'f' + f.id === value)
  const result = useFlowPreview(item, flow)
  const token = useRef(generation())
  const [error, fail] = useState('')
  const [busy, run] = useState(false)
  const draft = [item.key + ' · ' + row.authorName, original, row.body].filter(Boolean).join('\n')
  async function transfer() {
    run(true)
    fail('')
    try {
      ensureCurrent(token.current)
      const data = await WorkspaceAdapter.loadWorkspace()
      ensureCurrent(token.current)
      const latest = data.requirements.find(r => r.id === item.id)
      if (!latest || frozenDocument(latest, data) || changedDocument(item, latest)) throw Error(t('正文或状态已变化，请重新打开建议'))
      const { member } = currentMember()
      if (!member) throw Error(t('当前账号尚未绑定团队成员席位'))
      function ready(id: string) {
        ensureCurrent(token.current)
        const key = 'railmark.collab.draft.' + member!.id + '.' + id + '.discussion'
        const current = readDraft(key)
        const next = [current, draft].filter(Boolean).join('\n\n')
        writeDraft(key, next)
        if (readDraft(key) !== next) throw Error(t('草稿保存失败，请检查本机空间'))
        openSession(id)
      }
      if (session) ready(session.id)
      else if (flow && result?.preview) await launch(latest, flow, latest.title, ready, result.preview.workflowSnapshot.version)
    } catch (e) { fail(readableError(e)) }
    finally { run(false) }
  }
  if (!sessions.length && !flows.length) return <p>{t('请先配置可用的编排流')}</p>
  return <>
    <div className="whitespace-pre-wrap">{row.body}</div>
    <select aria-label={t('协作会话')} className="min-w-0 rounded-full bg-surface-secondary px-3 py-2" value={value} onChange={e => set(e.target.value)}>
      {sessions.map(s => <option key={s.id} value={'s'+s.id}>{s.name}</option>)}
      {flows.map(f => <option key={f.id} value={'f'+f.id}>{t('新建会话')} · {f.name}</option>)}
    </select>
    {flow && <FlowPreview result={result} />}
    <p className="text-xs text-muted">{t('引用会追加到会话草稿，需手动发送。')}{flow && t('新建会话会启动编排流。')}</p>
    {error && <p role="alert" className="text-danger">{error}</p>}
    <Button className="justify-self-end" disabled={busy || (!session && !result?.preview)} onClick={() => void transfer()}>
      {flow ? t('确认启动并带入草稿') : t('带入草稿')}</Button>
  </>
}
