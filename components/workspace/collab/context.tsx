import { createContext, useContext } from 'react'
import type { CollabDoc, CollabSession, CollabView } from '@/lib/collab/types'
import { t } from '@/lib/i18n'
import { localizedDateFormat } from '@/lib/i18n/format'
import type { ListPane } from '../shared/list-detail-split'

export type Drawer = 'activity' | 'library'
export interface Workspace extends CollabView {
  pane: ListPane
  island: boolean
  drawer?: Drawer
  setDrawer: (drawer?: Drawer) => void
  openQueue: () => void
  openDoc: (doc: CollabDoc, compare?: CollabDoc, anchor?: string) => void
  comparison?: CollabDoc
  docAnchor?: string
  back: () => void
}

export const WorkspaceContext = createContext<Workspace | null>(null)

export function useWorkspace() {
  const view = useContext(WorkspaceContext)
  if (!view) throw new Error('CollabPage')
  return view
}

export function useSession() {
  const view = useWorkspace()
  if (!view.session) throw new Error('CollabSession')
  return { ...view, session: view.session }
}

export function currentStage(session: CollabSession) {
  return session.stages[session.stageIndex] ?? session.stages.at(-1)
}

export function latestDoc(session: CollabSession, kind: CollabDoc['kind']) {
  return session.docs.filter(doc => doc.kind === kind).sort((a, b) => b.version - a.version)[0]
}

export function statusLabel(session: CollabSession, myActorId: number) {
  if (session.status === 'blocked') return session.gate?.ownerActorId === myActorId ? t('待我拍板') : t('待拍板')
  if (session.status === 'completed') return t('已完成')
  return session.status === 'failed' ? t('执行失败') : t('进行中')
}

export const time = localizedDateFormat({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
export const date = localizedDateFormat({ month: 'numeric', day: 'numeric' })

export function actorName(view: CollabView, id?: number) {
  return view.actors.find(actor => actor.id === id)?.displayName ?? t('成员')
}
