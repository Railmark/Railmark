import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { ErrorLine, Field } from '@/components/ui/form-parts'
import { OptionSelect } from '@/components/ui/option-select'
import type { TeamActor } from '@/lib/cloud/types'
import { allowsHumanExecution, readAssignment, saveAssignment, type NodeAssignment } from '@/lib/collab/node-assignments'
import { displayError, t } from '@/lib/i18n'
import { readableError } from '@/lib/utils'

function load(key: string) {
  try { return { assignment: readAssignment(key), error: '' } }
  catch { return { assignment: {}, error: t('节点配置读取失败，请核对后重新保存。') } }
}

export function NodeAssignments({ storageKey, slot, people, cloud }: {
  storageKey: string, slot: string, people: TeamActor[], cloud: boolean
}) {
  const [state, set] = useState(() => load(storageKey))
  const { actorId, approverId } = state.assignment
  const human = allowsHumanExecution(slot)
  const stale = (!human && actorId) || [actorId, approverId].some(id => id && !people.some(a => a.id === id))
  const options = (exclude?: number) => [
    { value: 'default', label: t('恢复继承') },
    ...people.filter(a => a.id !== exclude).map(a => ({ value: String(a.id), label: a.displayName + ' #' + a.id })),
  ]
  function save(assignment: NodeAssignment) {
    try {
      saveAssignment(storageKey, assignment)
      set({ assignment, error: '' })
    } catch (error) {
      set({ ...state, error: displayError(readableError(error)) })
    }
  }
  return <>
    <p className="text-xs leading-relaxed text-muted">
      {t('仅对本机新群生效。优先使用需求分工，其次是业务线分工，再使用这里的节点设置。恢复继承后沿用编排流默认分工。产品确认人仍由需求指定。')}
      {' '}{cloud ? t('仅可选择已绑定账号的启用成员。') : t('本地团队仅当前成员可执行或审批，占位成员无法操作。')}
    </p>
    {human ? <Field id="collab-node-actor" label={t('执行人')}>
      <OptionSelect id="collab-node-actor" value={String(actorId ?? 'default')} options={options(approverId)}
        onChange={id => save({ actorId: Number(id) || undefined, approverId })} />
    </Field> : <p className="text-xs text-muted">{t('该节点须由 Bot 执行')}</p>}
    <Field id="collab-node-approver" label={t('独立审批人')}
      description={t('须由另一位真人审批。启动时核对成员池、角色隔离和交付条件。')}>
      <OptionSelect id="collab-node-approver" value={String(approverId ?? 'default')} options={options(actorId)}
        onChange={id => save({ actorId, approverId: Number(id) || undefined })} />
    </Field>
    <Button variant="ghost" size="sm" className="justify-self-start" onClick={() => save({})}>{t('恢复默认分工')}</Button>
    {(state.error || stale) && <ErrorLine message={state.error || t('成员已失效，请重新选择')} />}
  </>
}
