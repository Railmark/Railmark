import { t } from '../i18n'
import { localRows } from '../discussion/types'
import { rosterPatch, syncRoster } from './roster'
import { readWebSnapshot, writeWebSnapshot } from '../cloud/web-workspace-store'
import { scopeKey, generation, ensureCurrent } from '../cloud/scope'
import type { Command } from './types'
import { onWebReopen } from './handoff-ownership'
import { apply } from './apply'
import { check, prepare } from './workspace'

export async function locked<T>(run: () => T) {
  const token = generation()
  const locks = typeof window !== 'undefined' && window.navigator?.locks
  if (!locks) return run()
  return locks.request('railmark:' + scopeKey(), () => {
    ensureCurrent(token)
    return run()
  })
}

export function webPlan(command: Command, expected: number, key: string) {
  return locked(() => {
    const data = prepare(readWebSnapshot())
    const ops = (data.operations ??= [])
    if (ops.includes(key)) return data
    const prev = new Map(data.requirements.map((r) => [r.id, r.revision]))
    const reopen = command.kind === 'version' || command.kind === 'order' ? onWebReopen(data) : undefined
    if (command.kind==='handoff' && command.action==='submit') {
      const cached = new Map<number, Set<string>>()
      function hasComment(id:number, key:string) {
        if (!cached.has(id)) cached.set(id,new Set(localRows(id).map(r=>r.id)))
        return cached.get(id)!.has(key)
      }
      for (const q of command.questions??[]) {
        const seen = new Set<string>()
        for (const ref of q.sources??[]) {
          const source=data.requirements.find(r=>r.id===ref.requirementId)
          check(source && source.state!=='canceled' && (source.parentId || source.id)===command.requirementId &&
            !seen.has(ref.commentId) && hasComment(source.id,ref.commentId),t('评论已失效或不属于该需求'))
          seen.add(ref.commentId)
        }
      }
    }
    apply(data, command, expected)
    reopen?.()
    rosterPatch((data.profiles ??= {}), command)
    ops.push(key)
    for (const r of data.requirements) {
      if (r.revision === prev.get(r.id)) continue
      const logs = (data.logs[r.id] ??= [])
      logs.unshift({
        id: data.nextId++,
        kind: 'system',
        text:
          command.kind === 'handoff'
            ? t('本地记录 · ') +
              data.planning.handoffs.at(-1)!.actorName +
              ' · ' +
              {
                submit: t('发给产品确认'),
                draft: t('暂存结论'),
                confirm: t('产品确认'),
                return: t('退回补充'),
                continue: t('研发继续'),
                transfer: t('转交'),
              }[command.action]
            : t('调整需求规划'),
        createdAt: r.updatedAt,
      })
    }
    writeWebSnapshot(data)
    if (command.kind === 'profile' || command.kind === 'depart') syncRoster(data.profiles)
    return prepare(data)
  })
}
