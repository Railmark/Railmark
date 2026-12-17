import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { scripts } from '../../package.json'

it('requires the independent Git audit in normal CI and before packaging', () => {
  for (const command of [scripts.ci, scripts['package:windows']]) {
    expect(command.split(' && ')).toContain('npm run audit:windows-git')
  }
  const jobs = readFileSync('.github/workflows/ci.yml', 'utf8').split('  windows:')[1]
  expect(jobs).toMatch(/run: npm run ci[\s\S]+run: npm run package:windows[\s\S]+run: npm run verify:windows[\s\S]+uses: actions\/upload-artifact/)
  expect(jobs).not.toContain('continue-on-error')
  expect(jobs).not.toContain('package:windows:test')
})
