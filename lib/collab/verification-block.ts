export class VerificationBlock extends Error {
  delivery?: import('./delivery-records').DeliveryRecord
  constructor(readonly status: 'manual' | 'failed', detail: string) {
    super(detail)
    this.name = 'VerificationBlock'
  }
}

export function recordCheck(status: string, project: string, remaining: number, manual: string[]) {
  if (status === 'passed') return
  if (status === 'manual') {
    manual.push(project)
    return
  }
  if (status !== 'failed') throw Error('独立验证返回未知状态')
  const detail = project + ' 独立验证失败'
  throw new VerificationBlock(status, detail + (remaining ? '，另有 ' + remaining + ' 个仓库尚未核验' : ''))
}

export function requireManualChecks(manual: string[]) {
  if (manual.length) throw new VerificationBlock('manual', '需逐仓人工核验 ' + manual.join('、'))
}
