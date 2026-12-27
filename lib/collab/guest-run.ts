import { Channel } from 'mygo-runtime'
import { Automation, type AgentEvent } from '../mygo-automation'
import { ensureCurrent, generation, scopeKey } from '../cloud/scope'
import { createRunnerCheck } from '../consult/preflight'
import { t } from '../i18n'
import { currentMember, runnerId } from './plan'
import { parseOutcome } from './documents'
import { guestPrompt, type ConsultItem } from './guest-consult'
import type { TeamActor } from '../cloud/types'
import type { CollabSession } from './types'
import { codeModeEnabled } from './execution-settings'
import { flowParticipant } from './participants'

// Guest consultations do not pass through the normal stage runner. A metered
// turn still needs the initiating member's lease for reserve and start.
async function withGuestLease(session: CollabSession, epoch: number, run: () => Promise<string>, abort: () => Promise<void>) {
  const { context, useCollab } = await import('./store')
  ensureCurrent(epoch)
  const { ledger, member, session: current } = context(session.id)
  const { busy, offline, conflicts } = useCollab.getState()
  if (!current || current.revision !== session.revision || current.requirementId !== session.requirementId ||
      busy.includes(session.id) || offline || conflicts.some(c => c.local.id === session.id))
    throw Error(t('当前无法发起咨询'))
  if (!flowParticipant(current, member.id)) throw Error(t('仅流程成员可执行协作'))
  const token = await ledger.acquire(current)
  let timer: ReturnType<typeof setInterval> | undefined
  let lost: unknown
  try {
    await ledger.confirmExecution(current, token)
    ensureCurrent(epoch)
    timer = setInterval(() => void ledger.renew(current.id, token).catch(error => {
      if (!timer || lost) return
      lost = error
      clearInterval(timer)
      void abort().catch(() => {})
    }), 30000)
    const result = await run().catch(error => { throw lost ?? error })
    if (lost) throw lost
    return result
  } finally {
    clearInterval(timer)
    timer = undefined
    await ledger.release(current.id, token)
  }
}

export class GuestNotStarted extends Error {}

export async function runGuest(session: CollabSession, bot: TeamActor, item: ConsultItem, lookupOnly: boolean) {
  let dispatched = false
  try {
    return await executeGuest(session, bot, item, lookupOnly, () => { dispatched = true })
  } catch (error) {
    // A lookup is already recovering a previous attempt. Never convert it into a fresh send.
    if (lookupOnly || dispatched) throw error
    throw new GuestNotStarted(error instanceof Error ? error.message : String(error), { cause: error })
  }
}

async function executeGuest(session: CollabSession, bot: TeamActor, item: ConsultItem, lookupOnly: boolean, onStart: () => void) {
  const epoch = generation()
  const { team, cloud } = currentMember()
  const engine = runnerId(bot)
  if (!team || team.id !== bot.teamId || !bot.enabled || bot.kind !== 'bot' || bot.id !== item.actorId ||
      !item.guest || !['api:grok', 'api:custom'].includes(engine) || session.stages.some(stage => stage.actorId === bot.id) ||
      session.workflowSnapshot?.allowGuestBots === false) throw Error('当前临时 Bot 不可用')
  const check = createRunnerCheck(cloud)
  const policy = lookupOnly ? undefined : await check(bot, true)
  ensureCurrent(epoch)
  if (policy && !item.invited) throw Error(t('请先邀请此 Bot 加入协作群'))
  const spaceKey = cloud ? scopeKey() : team.spaceKey ?? ''
  const codeMode = codeModeEnabled(session.workflowId)
  const gitScope = cloud ? (await import('../cloud/local-git-bridge')).gitScope() : ''
  if (cloud) await (await import('../cloud/workflow-auth')).syncCloudExecutionSession(gitScope, team.id, epoch)
  ensureCurrent(epoch)
  const request = {
    ...(cloud && { gitScope, cloudTeamId: team.id, requirementId: session.requirementId }),
    mode: cloud ? 'cloud' : 'local', spaceKey, sessionId: session.id, runId: item.id,
    actorId: String(bot.id), engine, model: bot.botConfig?.modelOverride ?? '', thinking: '',
    stage: '临时咨询', prompt: guestPrompt(bot, item, codeMode), targets: [], copies: [],
    ...(codeMode && { codeMode: true }),
    readOnly: true, lookupOnly, localLimit: 1,
  }
  const channel = new Channel<AgentEvent>(() => {})
  let raw: string
  const run = () => {
    onStart()
    return Automation.runAgent(request, channel)
  }
  const abort = () => Automation.agentControl(spaceKey, session.id, item.id, 'abort', '')
  try { raw = policy ? await withGuestLease(session, epoch, run, abort) : await run() }
  finally { channel.close() }
  try {
    const result = parseOutcome(raw, codeMode ? {
      prepare(value) {
        for (const key of Object.keys(value)) {
          if (['codeMode', 'summary', 'unverifiedItems', 'evidence'].includes(key)) continue
          if (value.codeMode === true) throw Error('临时咨询仅允许 reply')
          delete value[key]
        }
      },
      validate: () => true,
    } : undefined)
    return [result.summary, ...result.unverifiedItems].join('\n').slice(0, 7000)
  } catch (error) {
    await Automation.finishAgentTurn(spaceKey, session.id, item.id, 'run.failed', '临时咨询结果格式无效')
    throw error
  }
}

export async function finishGuest(sessionId: string, runId: string) {
  const { team, cloud } = currentMember()
  await Automation.finishAgentTurn(cloud ? scopeKey() : team?.spaceKey ?? '', sessionId, runId, 'run.completed', '')
}
