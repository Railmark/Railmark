// Entry for the opt-in Go desktop test. All data lives in the test profile.
import { createRoot } from 'react-dom/client'
import { KickoffEntry } from '@/components/workspace/kickoff/entry'
import { useWorkspace } from '@/lib/workspace-store'
import { useTeamStore } from '@/lib/cloud/team-store'
import { scopeKey } from '@/lib/cloud/scope'
import { setAppLocale } from '@/lib/i18n'
import { bindAgent } from '@/lib/kickoff/agent'
import { kickoffScope, savedFor } from '@/lib/kickoff/storage'
import { useCollab, run } from '@/lib/collab/store'
import { createCollabLedger } from '@/lib/collab/ledger'
import { saveBatchLimit } from '@/lib/collab/batch-limit'
import { receipt, confirmKickoff } from '@/lib/kickoff/confirm'
import { Desk } from '@/lib/mygo'
import '@/app/globals.css'
import '@/styles/workspace.scss'

export async function boot(spaceKey: string) {
  setAppLocale('zh-CN')
  useTeamStore.setState({
    initialized: true,
    activeTeamId: 1,
    teams: [{ id: 1, role: 'owner', name: 'QA', source: 'local', issuePrefix: 'RM', spaceKey }],
    actors: [{ id: 1, teamId: 1, enabled: true, kind: 'human', displayName: 'QA', userId: 'local-owner', role: 'owner' }],
    squads: [],
    workflows: [],
  })
  const reload = async () => useWorkspace.setState({ data: await Desk.workspace() })
  useWorkspace.setState({ reload })
  await reload()
  const ledger = createCollabLedger({ spaceKey, teamId: 1, actorId: 1, cloud: false })
  useCollab.setState({ key: scopeKey(), ledger, sessions: [], busy: [], offline: false })
  const scope = kickoffScope()
  await bindAgent('codex', scope)
  createRoot(document.getElementById('root')!).render(<KickoffEntry />)
  const draft = () => savedFor(scope, 0)
  const session = () => useCollab.getState().sessions[0]
  return {
    observe: () => {
      const d = draft()
      if (d?.arrangement) saveBatchLimit(d.arrangement.flow.id, 1)
      return {
        phase: d?.phase,
        answers: d?.answers.length,
        confirmed: d?.confirmed,
        botCount: d?.arrangement?.bots.length,
        error: useCollab.getState().error,
        busy: useCollab.getState().busy.length,
        stage: session()?.stages[session()?.stageIndex]?.slot,
        status: session()?.status,
      }
    },
    accept: async () => {
      const s = session()
      if (s.status !== 'blocked' || s.stages[s.stageIndex]?.slot !== 'freeze' || s.gate?.ownerActorId !== 1)
        throw Error('unexpected manual gate')
      await run(s, '确认需求', 'accept')
    },
    verify: async () => {
      const rows = await ledger.list()
      const issues = (await Desk.workspace()).requirements
      if (issues.length !== 1 || rows.length !== 1 || rows[0].requirementId !== issues[0].id)
        throw Error('expected one linked session')
      const d = savedFor(scope, issues[0].id)
      if (!d?.digest || !d.arrangement || d.savedId !== issues[0].id) throw Error('missing persisted intent or receipt')
      const s = rows[0],
        bots = d.arrangement.bots
      const outputs = s.messages.filter((m) => m.type === 'summary' && bots.some((b) => b.id === m.actorId) && m.text.trim())
      if (outputs.length !== 1) throw Error('missing first model summary')
      if (!s.workflowSnapshot?.privateRoles?.bots?.length) throw Error('private bots not persisted')
      const next = await confirmKickoff(scope, d, d.digest)
      if (next.result?.session !== s.id || (await ledger.list()).length !== 1) throw Error('duplicate dispatch on retry')
      const team = useTeamStore.getState()
      if (team.actors.length !== 1 || team.workflows.length) throw Error('modified team assets')
      return {
        id: issues[0].id,
        session: s.id,
        botCount: bots.length,
        status: receipt(s).status,
        summaries: outputs.length,
        outputCharacters: outputs[0].text.length,
        docs: s.docs.length,
      }
    },
  }
}
