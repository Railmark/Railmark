import { describe, expect, it } from 'vitest'
import { nodeTestResults } from '@/components/workspace/requirement/workflow-presentation'

describe('recorded workflow test results', () => {
  const report = '隔离 node --test\nlib/orchestration · ok 1 - AC1 first\nok 2 - 41-AC2 second\n# pass 2'
  it('shows a count from a complete independent TAP receipt and links explicit IDs', () => {
    expect(nodeTestResults(report, 'passed')).toEqual({
      cases: [
        { id: 'AC1', line: 'AC1 first', passed: true },
        { id: '41-AC2', line: '41-AC2 second', passed: true },
      ],
      count: 2,
    })
  })

  it.each([
    [report, 'manual'],
    [report, 'failed'],
    [report.replace('# pass 2', '# pass 10'), 'passed'],
    [report.replace('ok 2', 'not ok 2'), 'passed'],
    [report.replace('second', 'second # SKIP unavailable'), 'passed'],
    [report.replace('隔离 node --test', 'Bot 建议'), 'passed'],
  ])('does not claim a complete pass count from mismatched or incomplete records', (text, status) => {
    expect(nodeTestResults(text, status).count).toBeUndefined()
  })
})
