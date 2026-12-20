import { t } from '../i18n'
import { adjust, depart } from './lifecycle'
import { handoff } from './handoff'
import { assign } from './capacity'
import { actor, admin, batch, check, nextId, normalize, open, prepare, type Board } from './workspace'
import type { Command } from './types'

export function apply(data: Board, cmd: Command, expected: number) {
  const p = data.planning
  check(expected === p.revision, t('修订冲突，草稿基于第 {0} 版，当前为第 {1} 版。请刷新后核对更改。', expected, p.revision))
  if (cmd.kind !== 'batch' && cmd.kind !== 'handoff') admin()
  switch (cmd.kind) {
    case 'line': {
      const line = { ...cmd.line, name: normalize(cmd.line.name) }
      check(
        line.name && !p.lines.some((l) => l.id !== line.id && l.name.toLowerCase() === line.name.toLowerCase()),
        t('业务线名称为空或重复'),
      )
      if (line.ownerId) actor(line.ownerId)
      if (line.id) {
        const old = p.lines.find((l) => l.id === line.id)
        check(old, t('业务线不存在'))
        Object.assign(old, line)
      } else p.lines.push({ ...line, id: nextId(p.lines) })
      break
    }
    case 'goal': {
      const g = cmd.goal
      open(data, g.versionId)
      check(
        p.lines.some((l) => l.id === g.businessLineId && (!l.archivedAt || cmd.remove)),
        t('业务线不可用'),
      )
      if (g.ownerId) actor(g.ownerId)
      const idx = p.goals.findIndex((x) => x.businessLineId === g.businessLineId && x.versionId === g.versionId)
      if (cmd.remove) {
        check(
          !data.requirements.some((r) => r.businessLineId === g.businessLineId && r.versionId === g.versionId),
          t('请先移走范围内需求'),
        )
        if (idx >= 0) p.goals.splice(idx, 1)
      } else if (idx < 0) p.goals.push(g)
      else p.goals[idx] = g
      break
    }
    case 'assign':
      assign(data, cmd)
      break
    case 'handoff':
      handoff(data, cmd)
      break
    case 'profile':
      actor(cmd.actorId)
      check(cmd.displayName.trim(), t('请填写姓名'))
      break
    case 'depart':
      depart(data, cmd)
      break
    case 'order': {
      const versions = new Map(data.versions.map(v => [v.id, v]))
      check(cmd.placements.length === versions.size, t('版本列表已变化'))
      for (const [index, placement] of cmd.placements.entries()) {
        const v = versions.get(placement.id)
        check(v && ['open','released'].includes(placement.state), t('版本列表已变化'))
        v.state = placement.state
        v.sortOrder = index + 1
        versions.delete(placement.id)
      }
      break
    }
    case 'version':
      adjust(data, cmd)
      break
    case 'batch':
      batch(data, cmd)
      break
    default:
      throw new Error(t('不支持的规划操作'))
  }
  p.revision++
  return prepare(data)
}
