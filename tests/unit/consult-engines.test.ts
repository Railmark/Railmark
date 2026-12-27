import { expect, it } from 'vitest'
import { isolatedEngine, supportsTeamPi } from '@/lib/consult/labels'

it('requires both an isolated engine and a provider explicitly granted by the team computer', () => {
  expect(isolatedEngine('pi')).toBe(true)
  expect(isolatedEngine('opencode')).toBe(false)
  const engines = ['pi', 'pi:openai', 'pi:google']
  expect(supportsTeamPi('openai/model', engines)).toBe(true)
  expect(supportsTeamPi('google/model', engines)).toBe(true)
  for (const model of ['openai/', 'openai', 'anthropic/model', 'deepseek/model', 'openrouter/model']) {
    expect(supportsTeamPi(model, engines)).toBe(false)
  }
})
