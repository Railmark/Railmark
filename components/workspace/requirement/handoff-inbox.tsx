'use client'

import { t } from '../../../lib/i18n'
import { ChevronRight } from 'lucide-react'
import { useTeamStore } from '../../../lib/cloud/team-store'
import { eligibleRecipients } from '../../../lib/planning/handoff-ownership'
import { handoffTasks } from '../../../lib/planning/handoff-tasks'
import { useWorkspace } from '../../../lib/workspace-store'
import { Button } from '../../ui/button'

export function HandoffInbox({ actorId }: { actorId: number }) {
  const actors = useTeamStore(s => s.actors)
  const data = useWorkspace(s => s.data)
  const openRequirement = useWorkspace(s => s.openRequirement)
  if (!actorId || !data?.planning) return null
  const todos = handoffTasks(data, eligibleRecipients(actors)).filter(task => !task.frozen && task.ownerId === actorId)

  return (
    <section aria-label={t('需求交接')} className="min-w-0 space-y-2">
      {[true, false].map(product => {
        const tasks = todos.filter(task => (task.state === 'product') === product)
        const title = product ? t('待我确认') : t('待我继续')
        return (
          <div key={title}>
            <h3 className="text-xs font-medium">{title}<span className="ms-1.5 text-muted">{tasks.length}</span></h3>
            <ul className="divide-y divide-separator">
              {tasks.map(({ item, label, round, state }) => (
                <li key={item.id} className="min-w-0 py-1.5 text-xs">
                  <Button type="button" variant="ghost" size="sm" className="-ms-1.5 max-w-full px-1.5"
                    onClick={() => openRequirement(item.id, item.versionId)}>
                    <span className="truncate">{item.key} · {item.title}</span><ChevronRight />
                  </Button>
                  <p className="wrap-anywhere text-muted">{label} {t('· 第 {0} 版 ·', round.revision)} {round.reason || round.summary}</p>
                  {state === 'confirmed' && (
                    <ol className="mt-1 space-y-1 wrap-anywhere">
                      {round.questions.filter(q => q.answer).map(q => (
                        <li key={q.id}>{q.question}　{q.answer}</li>
                      ))}
                    </ol>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )
      })}
    </section>
  )
}
