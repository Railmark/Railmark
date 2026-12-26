import { Channel } from 'mygo-runtime'
import type { Requirement } from '../mygo'
import { Automation, type AgentCopy, type AgentRequest, type WorkflowTarget } from '../mygo-automation'
import { handoffSnapshot, latestHandoff } from '../planning/handoff'
import { sha256Hex } from '../orchestration/hash'
import { sameSignedSnapshot } from '../orchestration/signed-snapshot'
import { useWorkspace } from '../workspace-store'
import type { CollabSession } from './types'
import { cloudDelivery } from './cloud-delivery'
import { codingInputs } from './coding-inputs'
import { editContext } from './edit-context'
import { recordCheck, requireManualChecks } from './verification-block'

type Receipt = Pick<AgentCopy, 'artifact' | 'baseCommit' | 'digest'> & { summary: string, failed?: boolean }
const staleArtifact = /\[ARTIFACT_(?:INVALID|TARGET_CHANGED)\]/

function staleCopy(project: string) {
  return Error(project + ' 交付副本缺失或与当前协作内容不一致，请回到研发节点，@研发 补充重新改码说明后再验证')
}

function readReceipt(key: string, hash: string): Receipt | undefined {
  const raw = localStorage.getItem(key)
  if (!raw) return
  try {
    const record = JSON.parse(raw)
    if (record?.hash === hash && (record.failed === undefined || record.failed === true) &&
      [record.artifact, record.baseCommit, record.digest, record.summary]
      .every(value => typeof value === 'string') && record.artifact && record.baseCommit && record.digest) {
      return record
    }
  } catch {
    // Legacy entries contain only the artifact name and cannot prove which inputs were used.
  }
}

async function edit(target: WorkflowTarget, key: string, hash: string): Promise<Receipt> {
  // Invalidate the old binding before attempting a different edit, including a failed attempt.
  localStorage.removeItem(key)
  const channel = new Channel<string>(() => {})
  try {
    const { artifact, baseCommit, digest, summary } = await Automation.editWorkflow(target, channel)
    if (!artifact || !baseCommit || !digest) throw Error('未生成可验证的独立副本')
    const receipt = { artifact, baseCommit, digest, summary }
    localStorage.setItem(key, JSON.stringify({ ...receipt, hash }))
    return receipt
  } finally { channel.close() }
}

async function reusable(target: WorkflowTarget, receipt: Receipt) {
  // Probe outside the agent turn so a stale copy cannot close the retry before its replacement.
  try {
    const check = await Automation.verifyWorkflow({ ...target, sessionId: '' }, false)
    return check.artifact === receipt.artifact && check.base === receipt.baseCommit && check.digest === receipt.digest
  } catch (error) {
    if (staleArtifact.test(String(error))) return false
    throw error
  }
}

export async function deliveryEvidence(s: CollabSession, req: Requirement, request: Omit<AgentRequest, 'prompt'>,
  signal: AbortSignal, copies: AgentCopy[] = [], reports: string[] = []) {
  const slot = s.stages[s.stageIndex].slot
  if (!req.projects.length || !['coder', 'tester'].includes(slot)) return []
  if (request.mode === 'cloud') return cloudDelivery(s, req, request, signal, reports)
  const data = useWorkspace.getState().data
  const signed = latestHandoff(data?.planning?.handoffs ?? [], req.id)
  if (!data || !signed || !['confirmed', 'continued'].includes(signed.status)) throw Error('请先在需求交接中由产品确认当前版本')
  const snapshot = handoffSnapshot(req, data.requirements)
  if (!sameSignedSnapshot(snapshot, signed.snapshot)) throw Error('需求交接内容已变更，请重新确认')
  const coder = s.stages.findIndex(stage => stage.slot === 'coder')
  if (coder < 0) throw Error('缺少研发节点')
  const input = codingInputs(s, coder, req)
  const revision = signed.revision
  const hash = sha256Hex(JSON.stringify([input.hash, revision, snapshot]))
  const context = slot === 'coder' ? editContext(input.context, s, req) : ''
  const lock = JSON.stringify(['railmark.collab.artifact', request.spaceKey, s.id, req.id])
  const deliver = async () => {
    const evidence: string[] = []
    const manual: string[] = []
    const targets = req.projects.map(({ projectName, projectId, directoryId, group, branch }) => {
      const key = JSON.stringify([lock, projectId, directoryId, group, branch])
      const receipt = readReceipt(key, hash)
      if (slot === 'tester' && !receipt) throw staleCopy(projectName)
      const target = {
        ...request, directoryId, group, branch, requirementId: req.id, revision, snapshot,
        provider: request.engine, artifact: receipt?.artifact ?? '', jobId: request.runId, context,
      }
      return { key, projectName, receipt, target }
    })
    for (const [index, { key, projectName, receipt, target }] of targets.entries()) {
      signal.throwIfAborted()
      let current = receipt
      if (slot === 'coder' && current && !await reusable(target, current)) current = undefined
      signal.throwIfAborted()
      current ??= await edit({ ...target, artifact: '' }, key, hash)
      const { artifact, baseCommit, digest, summary } = current
      signal.throwIfAborted()
      if (slot === 'coder') {
        evidence.push(projectName + ' · ' + baseCommit + ' · ' + summary)
      } else {
        const result = await Automation.verifyWorkflow(target, true).catch((error: unknown) => {
          if (staleArtifact.test(String(error))) throw staleCopy(projectName)
          throw error
        })
        signal.throwIfAborted()
        if (result.artifact !== artifact || result.base !== baseCommit || result.digest !== digest)
          throw Error(projectName + ' 独立验证回执与交付副本不一致，请退回研发，@研发 重新交付后再验证')
        if (result.status === 'failed') localStorage.setItem(key, JSON.stringify({ ...current, hash, failed: true }))
        const status = result.status === 'manual' && current.failed ? 'failed' : result.status
        recordCheck(status, projectName, targets.length - index - 1, manual)
        if (status === 'passed') {
          reports.push(result.report)
          evidence.push(projectName + ' · ' + status + ' · ' + result.report.slice(0, 500))
        }
      }
      copies.push({ directoryId: target.directoryId, group: target.group, branch: target.branch,
        revision, snapshot, artifact, baseCommit, digest })
    }
    requireManualChecks(manual)
    return evidence
  }
  const locks = globalThis.navigator?.locks
  return locks ? locks.request(lock, { signal }, deliver) : deliver()
}
