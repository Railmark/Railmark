import { t } from '@/lib/i18n'
import type { Routing } from './composer-routing'
import type { useSession } from './context'
import { matchesMention, type Mention } from './mentions'

export function composerChoices(view: ReturnType<typeof useSession>, routing: Routing,
  picker: 'actors' | 'refs' | undefined, term: string | undefined, canConsult: boolean) {
  const { all, bots, candidates, canAsk, primaryId, sheet } = routing
  const matches = candidates.filter(item => {
    if (item.doc && !item.token.includes('@')) return false
    if (term !== undefined) return matchesMention(item, term)
    return !!picker && (item === all || !!item.actor) === (picker === 'actors')
  })
  const flow = matches.filter(item => item === all || bots.includes(item))
  // If the current owner is human, Enter should still pick a single bot first.
  if (flow[0] === all && flow.length > 1) flow.splice(1, 0, flow.shift()!)
  const temporary = matches.filter(item => item.actor?.kind === 'bot' && !bots.includes(item))
  const humans = matches.filter(item => item.actor?.kind === 'human')
  const refs = matches.filter(item => !item.actor && item !== all)
  if (picker === 'refs' && canConsult) refs.push({ token: '', label: t('咨询 Bot'), detail: t('只征求意见，不推进流程') })
  const consultOnly = sheet || !!view.session.gate?.verification
  const groups = [
    { label: canAsk && consultOnly ? t('流程 Bot · 咨询不推进流程') : t('流程 Bot'), rows: flow },
    { label: t('临时 Bot'), rows: temporary },
    { label: t('群成员'), rows: humans },
    { label: t('关联项目分支与需求条目'), rows: refs },
  ].filter(group => group.rows.length)
  function detail(item: Mention) {
    const actor = item.actor
    if (!actor) return item.detail
    if (actor.kind === 'human') {
      const owner = view.session.gate?.ownerActorId ?? primaryId
      return [actor.id === owner && t('当前负责人'), actor.id === view.myActorId && t('你')]
        .filter(Boolean).join(' · ') || t('发到群聊')
    }
    if (!bots.includes(item)) return t('临时 Bot')
    if (routing.canQueue) return t('咨询队列')
    const reached = view.session.stages.some((stage, index) => index <= view.session.stageIndex && stage.actorId === actor.id)
    if (canAsk && (consultOnly || !reached)) return t('仅咨询')
    return actor.id === primaryId ? t('当前主责') : item.detail
  }
  return { groups, choices: groups.flatMap(group => group.rows), detail }
}
