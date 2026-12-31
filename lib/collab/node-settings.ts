import { nodeCapabilities, resolveCapabilities, type NodeCapability } from '../capabilities/policy'
import type { TeamActor } from '../cloud/types'
import { detectMachineLeakReason } from '../cloud/workflow-record-sanitize'
import type { CollabStage } from './types'

export interface NodePolicy {
  capabilityActorId?: number
  capabilities?: NodeCapability[]
  consultTargets?: string[]
  questions: boolean
  review: boolean
  outputName: string
  requirements: string
}

export function nodeDefaults(slot: string): NodePolicy {
  return {
    questions: slot === 'clarifier' || slot === 'spec_reviewer',
    review: slot === 'spec_reviewer',
    outputName: '',
    requirements: '',
  }
}

export function nodeKey(scope: string, workflowId: number, id: string) {
  return 'railmark.collab.node.' + JSON.stringify([scope, workflowId, id])
}

export function validateNode(policy: NodePolicy) {
  if (policy) nodeCapabilities(policy)
  if (policy?.consultTargets !== undefined && (!Array.isArray(policy.consultTargets) || policy.consultTargets.length > 32 ||
      new Set(policy.consultTargets).size !== policy.consultTargets.length || policy.consultTargets.some(id =>
        typeof id !== 'string' || !id.trim() || id.length > 128 || detectMachineLeakReason(id)))) throw Error('咨询对象配置无效')
  if (typeof policy?.questions !== 'boolean' || typeof policy.review !== 'boolean' ||
      typeof policy.outputName !== 'string' || typeof policy.requirements !== 'string' ||
      policy.outputName.length > 80 || /[\r\n]/.test(policy.outputName) || policy.requirements.length > 2000 ||
      detectMachineLeakReason(policy.outputName) || detectMachineLeakReason(policy.requirements))
    throw Error('节点配置无效或包含敏感信息')
  return { ...policy, outputName: policy.outputName.trim(), requirements: policy.requirements.trim() }
}

export function nodeSettings(key: string, slot: string): NodePolicy {
  const raw = typeof window !== 'undefined' ? localStorage.getItem(key) : null
  if (!raw) return nodeDefaults(slot)
  const settings = validateNode(JSON.parse(raw))
  return slot === 'spec_reviewer' ? { ...settings, review: true } : settings
}

export function configureNodes(stages: CollabStage[], actors: TeamActor[], scope: string, workflowId: number) {
  return stages.map(stage => {
    const actor = actors.find(a => a.id === stage.actorId)
    if (!stage.id || actor?.kind !== 'bot') return stage
    const policy = nodeSettings(nodeKey(scope, workflowId, stage.id), stage.slot)
    resolveCapabilities(policy, actor)
    if (policy.consultTargets?.some(id => !stages.some(target => target.id === id && target.actorId !== stage.actorId)))
      throw Error('咨询对象配置无效')
    if (policy.review && stage.slot !== 'spec_reviewer') {
      const inputs = stages.filter(s => stage.inputs?.includes(s.id!))
      if (!inputs.length || inputs.some(s => s.actorId === stage.actorId || Object.values(s.targetActors ?? {}).includes(stage.actorId)))
        throw Error('独立评审需要其他成员的上游产物 · ' + stage.title)
    }
    return { ...stage, nodePolicy: policy }
  })
}
