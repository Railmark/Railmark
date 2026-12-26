import type { Requirement } from '../mygo'
import { deliveryId } from '../orchestration/delivery'
import { compareContract, parseContract } from '../orchestration/outputs'

export function sharedContract(text: string) {
  return [...parseContract(text)].map(([name, type]) => name + ':' + type).join('\n')
}

export function contractTemplate(req: Requirement, shared: string) {
  const fields = sharedContract(shared)
  return req.projects.map((_, index) => '[' + (index + 1) + ']\n' + fields).join('\n')
}

export function deliveryContracts(req: Requirement, shared: string, text: string) {
  const blocks = text.trim().split(/^\[(\d+)\][ \t]*\r?$/m)
  if (blocks[0] || blocks.length !== req.projects.length * 2 + 1) {
    throw Error('请按仓库顺序逐一填写实际契约，每组从 [1]、[2] 等编号开始')
  }
  const contracts: Record<string, string> = {}
  for (const [index, target] of req.projects.entries()) {
    const key = deliveryId(target, true)
    if (blocks[index * 2 + 1] !== String(index + 1) || key in contracts) {
      throw Error('仓库编号或交付目标重复，请核对仓库顺序')
    }
    const actual = sharedContract(blocks[index * 2 + 2])
    compareContract(shared, actual)
    contracts[key] = actual
  }
  return contracts
}
