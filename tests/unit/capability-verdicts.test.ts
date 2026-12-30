import { describe, expect, it, vi } from 'vitest'
import { refreshCapabilityVerdicts } from '@/lib/collab/capability-verdicts'
import { measuredCases, reportEvidence, type DeliveryRecord } from '@/lib/collab/delivery-records'
import { parseOutcome } from '@/lib/collab/documents'
import { codeRecords } from '@/lib/collab/code-records'
import { capabilityVerdicts } from '@/lib/orchestration/acceptance-capabilities'
import type { TrustedReceipt } from '@/lib/orchestration/acceptance-rules'

const fetchReceipts = vi.hoisted(() => vi.fn())
vi.mock('@/lib/cloud/workflow-receipts', () => ({ fetchCloudTrustedReceipts: fetchReceipts }))

function input() {
  const freeze: TrustedReceipt = {
    id: 1, eventKind: 'freeze', teamId: 1, requirementId: 4, recordKey: 'req:4', runId: 'run',
    confirmEventId: 2, signedSourceHash: 'a'.repeat(64), transportHash: 'b'.repeat(64),
    epoch: 1, stepId: 'freeze', round: 1, actorId: 3, handoffRevision: 2, deliverySession: 'session',
    capabilityChecks: [{ tag: 'AC1V2', status: 'passed', checks: [5, 6] }],
  }
  const record: DeliveryRecord = {
    checks: [1, 2].map(target => ({
      target, owner: 1, artifact: '20261230-' + target, base: 'f'.repeat(40),
      digest: String(target).repeat(64), revision: 2, status: 'passed', runs: [],
    })),
    tasks: [{ id: 'T1', targets: [1, 2], text: '跨仓核对', tags: ['AC1V2'], dependsOn: [] }],
  }
  const checks = record.checks.map((c, i) => ({
    ...freeze, id: 5 + i, eventKind: 'verify_receipt' as const, projectId: i + 1,
    artifact: c.artifact, digest: c.digest, baseCommit: c.base, status: c.status, stepId: 'tester',
  }))
  const sync = (tags = ['AC1V2']) => refreshCapabilityVerdicts(1, 4, 'session', record, tags, new AbortController().signal)
  fetchReceipts.mockResolvedValue([freeze, ...checks])
  return { freeze, checks, record, sync }
}

describe('能力证据独立验收', () => {
  it('只认可服务端本轮同版本的全部交付，旧标签和序列化副本都不能继承', async () => {
    const { record, sync } = input()
    await sync()
    expect([...measuredCases(record, ['AC1', 'AC1V2']).keys()]).toEqual(['AC1V2'])
    expect(reportEvidence(record).join()).toContain('AC1V2 · 独立验证器')
    const scenario = { tag: 'AC1V2', scenario: '订单', input: '编号', expected: '状态一致', actual: '状态一致' }
    const result = codeRecords({ probes: [scenario] }, ['AC1V2'], new Set(['AC1V2']), 'tester', [], 2, [], record)
    expect(result).toContain('通过 · 独立验证器 AC1V2')
    expect(measuredCases(JSON.parse(JSON.stringify(record)), ['AC1V2']).size).toBe(0)
    record.checks[1].digest = '9'.repeat(64)
    expect(measuredCases(record, ['AC1V2']).size).toBe(0)
    await expect(sync()).rejects.toThrow('本轮交付不一致')
  })
  it('回执被撤销、换轮次、缺仓时重读将撤销旧判断', async () => {
    const { freeze, checks, record, sync } = input()
    await sync()
    checks[0].round++
    await expect(sync()).rejects.toThrow('交付目标不一致')
    expect(measuredCases(record, ['AC1V2']).size).toBe(0)
    fetchReceipts.mockResolvedValue([freeze, checks[1]])
    await expect(sync()).rejects.toThrow('交付目标不一致')
    fetchReceipts.mockResolvedValue([{ ...freeze, deliverySession: 'another' }, ...checks])
    await expect(sync()).rejects.toThrow('交付会话')
  })
  it('失败、缺证和服务版本不匹配不能算通过', async () => {
    const { freeze, checks, sync } = input()
    await expect(sync(['AC1'])).rejects.toThrow('验收编号')
    freeze.capabilityChecks![0].status = 'failed'
    await expect(sync()).rejects.toMatchObject({ status: 'failed' })
    freeze.capabilityChecks![0].status = 'inconclusive'
    await expect(sync()).rejects.toThrow('缺少当前构建')
    delete freeze.capabilityChecks
    await expect(sync()).rejects.toThrow('服务版本')
    expect(capabilityVerdicts(freeze, checks)).toBeUndefined()
    freeze.capabilityChecks = []
    await expect(sync()).resolves.toBeUndefined()
  })
  it('模型输出的 delivery、回执与结果都不能自动写入实测凭据', () => {
    const { freeze, record } = input()
    const parsed = parseOutcome(JSON.stringify({
      summary: '通过', unverifiedItems: [], results: ['通过'], evidence: ['自述'],
      capabilityChecks: freeze.capabilityChecks, delivery: record,
    }))
    expect(parsed.delivery).toBeUndefined()
    expect(parsed).not.toHaveProperty('capabilityChecks')
    expect(measuredCases({ ...record, ...freeze }, ['AC1V2']).size).toBe(0)
  })
})
