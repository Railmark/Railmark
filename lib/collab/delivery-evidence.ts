import type { Verification } from '../mygo-automation'
import type { Requirement } from '../mygo'
import { assess } from '../orchestration/risk'
import type { CollabSession } from './types'

// The verifier is the only source of executed commands. Do not echo arbitrary
// tool output, including any echoed shell command found inside a test name.
export function checkEvidence(project: string, check: Verification, selfTest = false) {
  const command = /^隔离 (go test -count=1|node --test)(?:\r?\n|$)/.exec(check.report)?.[1]
    ?? (/^GO_TEST_PASSED ·/.test(check.report) ? 'go test -count=1'
      : /^NODE_TEST_PASSED ·/.test(check.report) ? 'node --test' : undefined)
  const status = check.status === 'passed' ? '通过' : check.status === 'failed' ? '失败' : '待人工核验'
  return [project, selfTest ? '研发自测' : '独立验证', check.base, command, status].filter(Boolean).join(' · ')
}

export function riskAdvice(session: CollabSession, req: Requirement) {
  const frozen = session.workflowSnapshot?.risk
  if (!frozen) return
  const current = assess(req)
  const added = current.reasons.filter(reason => !frozen.reasons.includes(reason))
  if (current.level === frozen.level && !added.length) return
  return '风险评估已变化（L' + frozen.level + ' → L' + current.level + '）' +
    (added.length ? ' · ' + added.join('、') : '') + '。请重新核对签署范围及评审节点。'
}
