import type { Verification } from '../mygo-automation'

const commands = ['go test -json -count=1 -timeout=20s -vet=off .', 'node --test']
const label = /^AC[1-9]\d{0,5}(?:V[1-9]\d{0,5})?$/

function tags(value: string[] | undefined) {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > 32 || value.some(item => typeof item !== 'string' || !label.test(item)))
    throw Error('验证器返回了无效的验收编号')
  return value
}

export function verificationDetails(check: Verification) {
  const { scope, runs, diffDigest, existing } = check
  if (diffDigest !== undefined && !/^[a-f0-9]{64}$/.test(diffDigest)) throw Error('交付差异摘要无效')
  if (scope && ([scope.files, scope.modules, scope.added, scope.removed, scope.tests]
    .some(value => !Number.isSafeInteger(value) || value < 0) || typeof scope.sensitive !== 'boolean'))
    throw Error('交付范围无效')
  if (runs !== undefined && (!Array.isArray(runs) || runs.length > 8)) throw Error('验证器执行记录无效')
  const measured = runs?.map(({ command, exitCode, status, passed, failed }) => {
    const success = status === 'passed'
    if (!commands.includes(command) || !['passed', 'failed', 'manual'].includes(status) ||
      (exitCode !== undefined && (!Number.isSafeInteger(exitCode) || exitCode < 0)) ||
      (success && exitCode !== 0) || (passed?.length && !success) || (failed?.length && status !== 'failed') ||
      (check.status === 'passed' && !success)) throw Error('验证器执行结果与退出码不一致')
    return { command, status, ...(exitCode !== undefined && { exitCode }), passed: tags(passed), failed: tags(failed) }
  })
  return {
    ...(existing === true && { existing: true }),
    ...(diffDigest && { diffDigest }),
    ...(scope && { scope: { files: scope.files, modules: scope.modules, added: scope.added,
      removed: scope.removed, tests: scope.tests, sensitive: scope.sensitive } }),
    ...(measured && { runs: measured }),
  }
}
