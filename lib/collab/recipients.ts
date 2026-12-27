import type { TeamActor } from '../cloud/types'
import { matchesToken } from './mention-token'

export function mentionedActors(text: string, actors: TeamActor[]) {
  const names = actors.filter(a => a.enabled && a.displayName).sort((a, b) => b.displayName.length - a.displayName.length)
  const found = new Map<number, TeamActor>()
  for (const part of text.split('@').slice(1)) {
    const matches = names.filter(a => matchesToken(part, a.displayName))
    if (matches.length > 1 && matches[0].displayName === matches[1].displayName) throw Error('存在重名成员，请先区分显示名称')
    if (matches[0]) found.set(matches[0].id, matches[0])
  }
  return [...found.values()]
}
