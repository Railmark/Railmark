import type { ComponentProps } from 'react'
import { Avatar, Style } from '@dicebear/core'
import { Tip } from '@/components/ui/tip'
import micah from '@dicebear/styles/micah.json'
import type { TeamActor } from '@/lib/cloud/types'
import type { CollabSession } from '@/lib/collab/types'
import { t } from '@/lib/i18n'
import { BotCharacterAvatar } from '../team/bot-character-avatar'
import { currentStage, useWorkspace, type Workspace } from './context'

const style = new Style(micah)
const portraits = new Map<string, string>()

export function HumanAvatar({ name, id, size }: { name: string, id?: number, size: number }) {
  const seed = 'railmark:' + (id ?? name)
  let src = portraits.get(seed)
  if (!src) {
    // Each image has its own SVG document, so repeated portraits can reuse the same internal IDs.
    src = new Avatar(style, { seed }).toDataUri()
    if (portraits.size >= 128) portraits.delete(portraits.keys().next().value!)
    portraits.set(seed, src)
  }
  return <img src={src} alt="" aria-hidden className="shrink-0 object-contain"
    width={size} height={size} style={{ width: size, height: size }} />
}

export function CollabBotAvatar({ size = 30, ...props }: ComponentProps<typeof BotCharacterAvatar>) {
  // Static presets leave space around the body for motion. Keep the original layout box and silhouette.
  const scale = props.mode === 'live' || props.avatar?.customDef ? '' : 'scale-[1.08]'
  return <BotCharacterAvatar {...props} className={[props.className, scale].join(' ')} size={size} />
}

export function MemberAvatar({ actor, size }: { actor: TeamActor, size: number }) {
  if (actor.kind === 'bot') return <CollabBotAvatar size={size} avatar={actor.botConfig?.avatar}
    seed={{ id: actor.id, name: actor.displayName, role: actor.botRole }} />
  return <HumanAvatar name={actor.displayName} id={actor.id} size={size} />
}

export function groupMembers(view: Workspace, session: CollabSession) {
  const room = view.roomData?.rooms[session.id] ?? (session.id === view.session?.id ? view.room : undefined)
  const ids = new Set(room ? [...room.memberIds, ...room.invitedIds] : [
    ...session.stages.flatMap(stage => [stage.actorId, stage.approverId, ...Object.values(stage.targetActors ?? {})]),
    ...session.messages.map(item => item.actorId), ...session.comments.map(item => item.actorId),
    session.creatorActorId, session.gate?.ownerActorId, view.myActorId,
  ])
  const actors = new Map(view.actors.map(actor => [actor.id, actor]))
  return Array.from(ids).flatMap(id => id ? actors.get(id) ?? [] : [])
}

export function GroupAvatar({ session, size }: { session: CollabSession, size: number }) {
  const members = groupMembers(useWorkspace(), session)
  const lead = currentStage(session)?.actorId
  const ordered = [...members.filter(actor => actor.id === lead), ...members.filter(actor => actor.id !== lead)]
  const extra = members.length > 4 ? members.length - 3 : 0
  const visible = ordered.slice(0, extra ? 3 : 4)
  const cell = members.length > 1 ? Math.floor((size - 1) / 2) : size
  const label = t('{0} 位成员', members.length)
  return <Tip content={label}><span role="img" aria-label={label} className="relative inline-block shrink-0"
    style={{ width: size, height: size }}>
    {visible.map((actor, i) => {
      const centered = members.length === 3 && i === 0
      const x = centered ? 0.5 : members.length === 3 ? i - 1 : i % 2
      const y = members.length < 3 ? i : members.length === 3 ? Number(i > 0) : Math.floor(i / 2)
      return <span key={actor.id} className="absolute flex" style={{ left: x * (size - cell), top: y * (size - cell) }}>
        <MemberAvatar actor={actor} size={cell} />
      </span>
    })}
    {extra > 0 && <span aria-hidden className="absolute bottom-0 end-0 grid place-items-center font-semibold text-muted"
      style={{ width: cell, height: cell, fontSize: Math.min(cell * 0.62, cell * 1.45 / String(extra).length), lineHeight: 1 }}>
      +{extra}
    </span>}
  </span></Tip>
}
