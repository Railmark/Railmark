// Shared verifier output contains only a fixed classification and numbered ACs.
const taggedPass = /^(?:包 [1-8] · )?(?:GO_TEST_PASSED · 隔离行为测试通过|NODE_TEST_PASSED · Node 行为测试通过) · (AC[1-9]\d{0,5}(?:V[1-9]\d{0,5})?(?:,AC[1-9]\d{0,5}(?:V[1-9]\d{0,5})?){0,31})$/

export function verifiedACs(line: string) {
  return taggedPass.exec(line)?.[1].split(',')
}
