import { useTeamStore } from '@/lib/cloud/team-store'
import type { Run } from '@/lib/orchestration/run'
import { handoffSnapshot } from '@/lib/planning/handoff'
import { useWorkspace } from '@/lib/workspace-store'

// Local data notifications are an early cancellation path; the worker still
// rechecks the server independently when this renderer has not received one.
export function watchExecutionInputs(run: Run | undefined, controller: AbortController) {
  const id = run?.plan.requirementId
  const assigned = new Set(run?.plan.steps.flatMap(step => [step.actorId, step.approverId, ...Object.values(step.targetActors ?? {})]))
  function inputs() {
    const team = useTeamStore.getState(), data = useWorkspace.getState().data
    const req = data?.requirements.find(r => r.id === id)
    if (!data || !req) return ''
    const history = data.planning?.handoffs.filter(h => h.requirementId === id) ?? []
    const sign = history.findLast(h => h.action === 'confirm')
    return JSON.stringify([team.user?.id, req.state, data.versions.find(v => v.id === req.versionId)?.state,
      data.requirements.find(r => r.id === req.parentId)?.state, handoffSnapshot(req,data.requirements), history.at(-1), sign,
      req.projects?.map(p => [p.projectId,p.directoryId,p.group,p.branch,p.baseBranch,p.pushTarget,p.bindingState]),
      team.actors.filter(a => a.teamId === run?.plan.teamId && (assigned.has(a.id) || a.id === sign?.actorId || (!!team.user && a.userId === team.user.id)))])
  }
  const initial = inputs()
  const check = () => { if (!controller.signal.aborted && inputs() !== initial) controller.abort(Error('任务的成员、签署、需求或交付目标已变化')) }
  const stopTeam = useTeamStore.subscribe(check), stopData = useWorkspace.subscribe(check)
  return () => { stopTeam(); stopData() }
}
