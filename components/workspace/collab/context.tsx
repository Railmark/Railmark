import { createContext, useContext } from 'react'
import type { CollabDoc, CollabSession, CollabView } from '@/lib/collab/types'
import { t } from '@/lib/i18n'
import { localizedDateFormat } from '@/lib/i18n/format'
import type { ListPane } from '../shared/list-detail-split'
import type { Room, RoomData } from './rooms'
import type { ConsultDraft } from '@/lib/collab/guest-consult'
import type { createComposerDrafts } from '@/lib/collab/composer-files'
import type { MessagePart } from '@/lib/collab/message-part'

export type Drawer = 'activity' | 'library' | 'members'
export interface Workspace extends CollabView {
  fileDrafts: ReturnType<typeof createComposerDrafts>
  roomData?: RoomData
  room?: Room
  replyTo?: string
  replyPart?: MessagePart
  reply: (id?: string, part?: MessagePart) => void
  consultDraft?: ConsultDraft
  consultFor?: (sessionId: string) => ConsultDraft | undefined
  openConsult: (draft?: ConsultDraft, expected?: ConsultDraft) => void
  pane: ListPane
  island: boolean
  flowOpen: boolean
  showFlow: (open: boolean) => void
  deliveryOpen: boolean
  showDelivery: (open: boolean) => void
  drawer?: Drawer
  requestMention?: (actorId: number) => void
  mentionRequest?: { actorId: number, sessionId: string }
  clearMention?: () => void
  readingPositions: Map<string, number>
  setDrawer: (drawer?: Drawer) => void
  openQueue: () => void
  openDoc: (doc: CollabDoc, compare?: CollabDoc, anchor?: string) => void
  comparison?: CollabDoc
  docAnchor?: string
  back: (anchor?: string) => void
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
  if (session.status === 'blocked') return session.gate?.ownerActorId === myActorId ? t('待我确认') : t('待确认')
  if (session.status === 'completed') return t('已完成')
  return session.status === 'failed' ? t('执行失败') : t('进行中')
}

export const time = localizedDateFormat({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
export const date = localizedDateFormat({ month: 'numeric', day: 'numeric' })

export function actorName(view: CollabView, id?: number) {
  return view.actors.find(actor => actor.id === id)?.displayName ?? t('成员')
}
