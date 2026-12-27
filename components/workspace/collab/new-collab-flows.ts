import type { TeamWorkflow } from '@/lib/cloud/types'
import { activeSession } from '@/lib/collab/launch'
import type { CollabSession } from '@/lib/collab/types'
import type { Requirement, Version } from '@/lib/mygo'

export function frozenRequirement(versions: Version[]) {
  const released = new Set(versions.filter(v => v.state === 'released').map(v => v.id))
  return (req: Requirement) => req.state === 'canceled' || released.has(req.versionId)
}

export function collabFlows(req: Requirement, sessions: CollabSession[], workflows: TeamWorkflow[],
  teamId: number, squadDefault?: number, choice?: number) {
  const enabled = workflows.filter(flow => flow.enabled && flow.teamId === teamId)
  const available = enabled.filter(flow => !activeSession(sessions, req.id, flow.id))
  const preferred = available.find(flow => flow.id === req.workflowId)
    ?? available.find(flow => flow.id === squadDefault)
    ?? available.find(flow => flow.isDefault)
    ?? available[0]
  const flow = choice === undefined ? preferred : enabled.find(item => item.id === choice)
  const existing = flow && activeSession(sessions, req.id, flow.id)
  return { available, preferred, flow, existing }
}
