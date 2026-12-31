import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Field, ErrorLine } from '@/components/ui/form-parts'
import { Input } from '@/components/ui/input'
import { OptionSelect } from '@/components/ui/option-select'
import { Textarea } from '@/components/ui/textarea'
import { scopeKey } from '@/lib/cloud/scope'
import { useTeamStore } from '@/lib/cloud/team-store'
import { nodeDefaults, nodeKey, nodeSettings, validateNode, type NodePolicy } from '@/lib/collab/node-settings'
import { assignmentKey, eligibleHumans } from '@/lib/collab/node-assignments'
import { currentMember } from '@/lib/collab/plan'
import { slotForBot } from '@/lib/orchestration/graph'
import { t, displayError } from '@/lib/i18n'
import { readableError } from '@/lib/utils'
import { Toggle } from './collab-settings'
import { NodeAssignments } from './collab-node-assignments'
import { botCapabilities, resolveCapabilities } from '@/lib/capabilities/policy'
import type { TeamActor } from '@/lib/cloud/types'
import { NodeCapabilities } from '../team/bot-capabilities'

export function NodeSettings({ workflowId }: { workflowId: number }) {
  const team = useTeamStore()
  const flow = team.workflows.find(item => item.id === workflowId && item.teamId === team.activeTeamId)
  const { cloud, member } = currentMember(team)
  const people = eligibleHumans(team.actors, team.activeTeamId, !!cloud, member?.id)
  const nodes = flow?.nodes.flatMap(node => {
    if (node.data.kind === 'review') return [{ id: node.id, label: node.data.title, slot: 'review', actorId: node.data.botActorId }]
    if (node.data.kind !== 'bot') return []
    const actor = team.actors.find(a => a.id === node.data.botActorId && a.teamId === team.activeTeamId &&
      a.kind === 'bot' && a.enabled)
    return actor ? [{ id: node.id, label: node.data.title + ' · ' + actor.displayName, slot: slotForBot(actor), actorId: actor.id }] : []
  }) ?? []
  const [selected, select] = useState<string>()
  const node = nodes.find(item => item.id === selected) ?? nodes[0]
  if (!node) return <p className="text-xs text-muted">{t('编排流中暂无已启用的 Bot 节点')}</p>
  const scope = scopeKey(team)
  const key = nodeKey(scope, workflowId, node.id)
  const assignment = assignmentKey(scope, workflowId, node.id)
  return <section className="grid gap-3 border-t border-default pt-3">
    <Field id="collab-settings-node" label={t('节点设置')}
      description={t('仅对你在本机使用此编排流新建的群生效。每个节点单独保存，已有群保留创建时的配置。')}>
      <OptionSelect id="collab-settings-node" value={node.id} options={nodes.map(item => ({ value: item.id, label: item.label }))}
        onChange={select} />
    </Field>
    <NodeAssignments key={assignment + ':' + node.slot} storageKey={assignment} slot={node.slot} people={people} cloud={!!cloud} />
    {node.slot !== 'review' && <NodeEditor key={key + ':' + node.actorId} storageKey={key} slot={node.slot}
      actor={team.actors.find(a => a.id === node.actorId && a.teamId === team.activeTeamId)!}
      targets={nodes.filter(item => item.id !== node.id && item.actorId !== node.actorId)} />}
  </section>
}

function load(key: string, slot: string) {
  try { return { policy: nodeSettings(key, slot), error: '' } }
  catch { return { policy: nodeDefaults(slot), error: t('节点配置读取失败，请核对后重新保存。') } }
}

function NodeEditor({ storageKey, slot, targets, actor }: {
  storageKey: string, slot: string, targets: { id: string, label: string }[], actor: TeamActor,
}) {
  const [initial] = useState(() => load(storageKey, slot))
  const [policy, setPolicy] = useState(initial.policy)
  const [error, setError] = useState(initial.error)
  const [saved, setSaved] = useState(false)
  const requiredReview = slot === 'spec_reviewer'
  const questionsDefault = nodeDefaults(slot).questions

  function change(partial: Partial<NodePolicy>) {
    setSaved(false)
    setPolicy(current => ({ ...current, ...partial }))
  }
  function save() {
    try {
      const next = validateNode({ ...policy, review: requiredReview || policy.review })
      resolveCapabilities(next, actor)
      localStorage.setItem(storageKey, JSON.stringify(next))
      setPolicy(next)
      setSaved(true)
      setError('')
    } catch (e) {
      setSaved(false)
      setError(displayError(readableError(e)))
    }
  }

  return <>
    <NodeCapabilities
      ceiling={policy.capabilityActorId && policy.capabilityActorId !== actor.id ? [] : botCapabilities(actor.botConfig?.capabilities)}
      value={policy.capabilities ?? []}
      onChange={items => change({
        capabilities: items.length ? items : undefined, capabilityActorId: items.length ? actor.id : undefined,
      })} />
    <Toggle label={t('结构化提问')} value={policy.questions} change={questions => change({ questions })}
      desc={questionsDefault ? t('默认开启。节点可用题单收集答复并记录到产物。关闭后不再发起节点提问。')
        : t('默认关闭。开启后节点可用题单收集答复并记录到产物。关闭后不再发起节点提问。')} />
    <Toggle label={t('独立评审')} value={policy.review} disabled={requiredReview} change={review => change({ review })}
      desc={requiredReview ? t('需求评审节点始终开启。评审意见须引用上游原文，问题可追溯到对应产物。')
        : t('默认关闭。开启后节点须核对其他成员的上游产物，引用原文记录问题。关闭后只生成本节点产物。')} />
    {targets.length > 0 && <fieldset className="grid gap-2">
      <legend className="text-sm font-medium">{t('允许主动咨询')}</legend>
      <p className="text-xs text-muted">{t('每轮最多咨询一次。Bot 只读答复，真人答复后继续原节点。')}</p>
      {targets.map(target => <label key={target.id} className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={policy.consultTargets?.includes(target.id) ?? false}
          onChange={event => change({ consultTargets: event.target.checked
            ? [...policy.consultTargets ?? [], target.id] : policy.consultTargets?.filter(id => id !== target.id) })} />
        {target.label}
      </label>)}
    </fieldset>}
    <Field id="node-output-name"  label={t('产物名称')}
      description={t('留空时使用节点标题。填写后要求 Bot 单独提供产物正文，最多 80 字。')}>
      <Input id="node-output-name" value={policy.outputName} maxLength={80}
        onChange={event => change({ outputName: event.target.value })} />
    </Field>
    <Field id="node-requirements" label={t('产物要求')}
      description={t('默认留空，按节点职责生成内容。可补充格式、核对项和交付要求，最多 2000 字。')}>
      <Textarea id="node-requirements" rows={3} value={policy.requirements} maxLength={2000}
        onChange={event => change({ requirements: event.target.value })} />
    </Field>
    <div className="flex items-center gap-2">
      <Button size="sm" onClick={save}>{t('保存节点设置')}</Button>
      <Button variant="ghost" size="sm" onClick={() => { setSaved(false); setPolicy(nodeDefaults(slot)) }}>{t('恢复默认')}</Button>
      {saved && <span role="status" className="text-xs text-muted">{t('已保存')}</span>}
    </div>
    {error && <ErrorLine message={error} />}
  </>
}
