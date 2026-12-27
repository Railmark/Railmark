import { useState } from 'react'
import { vi } from 'vitest'
import { page } from 'vitest/browser'
import { CollabPage } from '@/components/workspace/collab/collab-page'
import type { BotEngine } from '@/lib/cloud/types'
import type { CollabDoc, CollabSession, CollabView } from '@/lib/collab/types'

export const now = '2026-12-26T08:00:00Z'
export const docs: CollabDoc[] = [1, 2].map(version => ({
  id: 'doc-' + version, kind: 'requirement', version, title: '需求页', actorId: 1,
  createdAt: now, summary: '基线 ' + version,
  markdown: '## 原始基线需求\n\n| 编号 | 原话 |\n| --- | --- |\n| R1 | 条件 ' + version + ' |',
}))
export const session: CollabSession = {
  id: 'test', name: '前端改造', status: 'blocked', workflowId: 1, stageIndex: 0,
  requirementId: 1, requirementKey: 'RM-3', revision: 1, updatedAt: now,
  stages: [{ title: '需求分析', slot: 'clarifier', actorId: 1 }],
  gate: { id: 'gate', kind: 'question', ownerActorId: 2, reason: '请确认范围' },
  messages: [
    ...docs.map(doc => ({
      id: doc.id, type: 'summary' as const, actorId: 1, text: doc.summary,
      createdAt: now, docId: doc.id, unverifiedItems: ['窄屏'],
    })),
    { id: 'gate', type: 'question', actorId: 1, text: '请确认范围', createdAt: now, options: ['只改列表'] },
  ],
  docs, comments: [], assets: [],
}

export function running(runId: string, base = session): CollabSession {
  return { ...base, status: 'running', gate: undefined, runId, stageIndex: 0,
    messages: [...base.messages, { id: 'plan-' + runId, type: 'plan', actorId: 1, stageIndex: 0,
      text: '分析需求', createdAt: now }] }
}

export function Harness({ actions, current = session, engine = 'pi', busy = current.status === 'running' }: {
  actions: Pick<CollabView, 'send' | 'comment' | 'rename' | 'retryComment' | 'piRunId' | 'piWaiting' | 'control' | 'readOnly'>
  current?: CollabSession
  engine?: BotEngine
  busy?: boolean
}) {
  const [doc, setDoc] = useState<string>()
  const [consumed, setConsumed] = useState<string>()
  return <div className="h-dvh">
    <CollabPage {...actions} session={current} sessions={[current]} docId={doc}
      anchor={doc || consumed === current.id ? undefined : 'gate'} consumeAnchor={id => setConsumed(id)}
      actors={[
        { id: 1, teamId: 1, kind: 'bot', displayName: '需求主持', enabled: true, botEngine: engine },
        { id: 2, teamId: 1, kind: 'human', displayName: '李明', enabled: true },
        { id: 3, teamId: 1, kind: 'bot', displayName: '需求评审', enabled: true, botEngine: engine },
      ]}
      myActorId={2} branches={['web/feat/1']} busy={busy} error="" offline={false} canOverride={false}
      events={[{ seq: 1, runId: 'run', type: 'thinking.delta', timestamp: now, payload: { delta: '本机日志' } }]}
      select={(_, id) => setDoc(id)} openRequirement={vi.fn()} openPool={vi.fn()} />
  </div>
}

export const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
export function actions() {
  return { send: vi.fn(async () => {}), comment: vi.fn(async () => {}), rename: vi.fn(async () => {}) }
}
