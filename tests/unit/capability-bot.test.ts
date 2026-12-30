import { beforeEach, expect, it, vi } from 'vitest'
import { authorizeNode } from '@/lib/capabilities/authorization'
import { botCapabilities, nodeCapabilities, resolveCapabilities, selectCapability,
  type BotCapability, type NodeCapability } from '@/lib/capabilities/policy'
import { normalizeBotConfig } from '@/lib/cloud/bot-skills-catalog'
import { configureNodes, nodeDefaults, validateNode } from '@/lib/collab/node-settings'
import type { TeamActor } from '@/lib/cloud/types'
import type { CollabSession } from '@/lib/collab/types'
import { botToDraft, draftToBotConfig } from '@/components/workspace/team/bot-studio-drafts'

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(),
  revoke: vi.fn(),
  current: vi.fn(),
  listeners: new Set<() => void>(),
  scope: vi.fn(() => 'desktop:device'),
}))
vi.mock('@/lib/cloud/scope', () => ({ generation: () => 1, ensureCurrent: vi.fn(), scopeKey: mocks.scope }))
vi.mock('@/lib/mygo-automation', () => ({
  Automation: { authorizeCapabilities: mocks.authorize, cancelCapabilityGrant: mocks.revoke },
}))
vi.mock('@/lib/cloud/team-store', () => ({ useTeamStore: {
  getState: mocks.current,
  subscribe: (fn: () => void) => { mocks.listeners.add(fn); return () => mocks.listeners.delete(fn) },
} }))

const db = { target: 'orders-test', capability: 'db.read' } as const
const web = { target: 'orders-web', capability: 'web.read' } as const
const click = { target: web.target, capability: 'web.interact' } as const
const ceiling: BotCapability[] = [db, web]
const actor: TeamActor = { id: 3, teamId: 1, kind: 'bot', enabled: true, botEngine: 'codex',
  displayName: 'Checker', botConfig: { capabilities: ceiling } }
const policy = { ...nodeDefaults('custom'), capabilities: [{ ...db, required: true }], capabilityActorId: actor.id }
const request = { sessionId: 's', stageId: 'x', runId: 'r', actorId: '3', engine: 'codex', requirementId: 42, mode: 'local', spaceKey: 'device' }
const session = { id: 's', stageIndex: 0, runId: 'r', requirementId: 42, workflowSnapshot: { version: 'v1' },
  stages: [{ actorId: actor.id, id: 'x', slot: 'custom', title: 'Test', nodePolicy: policy }] } as CollabSession

beforeEach(() => {
  mocks.current.mockReturnValue({ activeTeamId: 1, actors: [actor] })
  mocks.authorize.mockResolvedValue('private-grant')
  mocks.revoke.mockResolvedValue(undefined)
  mocks.listeners.clear()
})

it('saves only canonical aliases and preserves an explicit empty list during bot updates', () => {
  expect(draftToBotConfig(botToDraft(actor))?.capabilities).toEqual(ceiling)
  expect(draftToBotConfig({ ...botToDraft(actor), capabilities: [] })?.capabilities).toEqual([])
  expect(normalizeBotConfig({ capabilities: [] })).toEqual({ capabilities: [] })
  expect(normalizeBotConfig({})).toBeUndefined()
  for (const bad of [[db, db], [{ ...db, secret: 'x' }], [{ ...db, target: 'https://127.0.0.1' }],
    [{ ...db, capability: 'mcp.call' }], [{ ...db, capability: 'repo.edit' }], [null], [click]]) {
    expect(botCapabilities(bad)).toEqual([])
    expect(normalizeBotConfig({ capabilities: bad })).toBeUndefined()
  }
})

it('pairs required interactions with a required read and removes dependent actions', () => {
  const both = selectCapability<NodeCapability>([], { ...click, required: true }, true)
  expect(both).toEqual([{ ...web, required: true }, { ...click, required: true }])
  const optional = selectCapability(both, { ...web, required: false }, true)
  expect(optional.every(row => !row.required)).toBe(true)
  expect(selectCapability(optional, { ...web, required: false }, false)).toEqual([])
  expect(() => nodeCapabilities({ ...policy, capabilities: [{ ...web, required: false }, { ...click, required: true }] })).toThrow()
})

it('freezes the node subset and rejects invalid, expanded and reassigned configurations', () => {
  vi.stubGlobal('window', {})
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(policy) })
  try {
    const configured = configureNodes(session.stages, [actor], 'device', 1)
    expect(configured[0].nodePolicy).toEqual(policy)
    expect(resolveCapabilities(policy, actor)).toEqual(policy.capabilities)
    expect(() => resolveCapabilities(policy, { ...actor, id: 4 })).toThrow()
    expect(() => resolveCapabilities(policy, { ...actor, botConfig: {} })).toThrow()
    expect(() => validateNode({ ...policy, capabilityActorId: undefined })).toThrow()
    expect(() => validateNode({ ...policy, capabilities: [{ ...db, required: 'yes' } as unknown as NodeCapability] })).toThrow()
    expect(() => validateNode({ ...policy, capabilities: [...policy.capabilities, ...policy.capabilities] })).toThrow()
  } finally { vi.unstubAllGlobals() }
})

it('sends only the permitted declarations and binds revocation to the run', async () => {
  const abort = new AbortController()
  const permit = await authorizeNode(session, actor, { ...request, prompt: 'not forwarded' } as typeof request, abort.signal)
  const { mode, spaceKey, ...identity } = request
  expect(mocks.authorize.mock.calls[0][0]).toBe('desktop:device')
  expect(JSON.parse(mocks.authorize.mock.calls[0][1])).toEqual({ ...identity, bot: ceiling, node: policy.capabilities })
  expect(permit?.token).toBe('private-grant')
  expect(JSON.stringify(session)).not.toContain('private-grant')
  abort.abort()
  expect(mocks.revoke).toHaveBeenCalledWith('private-grant')
  expect(() => permit?.check()).toThrow()
  permit?.close()
  expect(mocks.revoke).toHaveBeenCalledTimes(1)
  expect(mocks.listeners.size).toBe(0)
})

it('stops after scope loss even if approval arrives after the change', async () => {
  mocks.authorize.mockImplementationOnce(async () => {
    mocks.current.mockReturnValue({ activeTeamId: 2, actors: [actor] })
    return 'late'
  })
  await expect(authorizeNode(session, actor, request, new AbortController().signal)).rejects.toThrow()
  expect(mocks.revoke).toHaveBeenCalledWith('late')
  expect(mocks.listeners.size).toBe(0)
})

it('blocks missing required permission and lets the host skip optional targets', async () => {
  mocks.authorize.mockResolvedValue('')
  const signal = new AbortController().signal
  await expect(authorizeNode(session, actor, request, signal)).rejects.toThrow()
  const optional = structuredClone(session)
  optional.stages[0].nodePolicy!.capabilities![0].required = false
  expect(await authorizeNode(optional, actor, request, signal)).toBeUndefined()
})

it('withdraws the token on Bot deactivation and never reuses it after reactivation', async () => {
  const permit = await authorizeNode(session, actor, request, new AbortController().signal)
  mocks.current.mockReturnValue({ activeTeamId: 1, actors: [{ ...actor, enabled: false }] })
  mocks.listeners.forEach(check => check())
  mocks.current.mockReturnValue({ activeTeamId: 1, actors: [actor] })
  expect(() => permit?.check()).toThrow()
  permit?.close()
  expect(mocks.revoke).toHaveBeenCalledTimes(1)
})

it('uses the cloud scope verbatim and never requests access to a different team', async () => {
  const cloud = structuredClone(session)
  cloud.workflowSnapshot!.cloud = true
  const remote = { ...request, mode: 'cloud', spaceKey: 'cloud:owner:1' }
  const signal = new AbortController().signal
  await expect(authorizeNode(cloud, actor, remote, signal)).rejects.toThrow()
  expect(mocks.authorize).not.toHaveBeenCalled()
  mocks.scope.mockReturnValue(remote.spaceKey)
  try {
    const permit = await authorizeNode(cloud, actor, remote, signal)
    expect(mocks.authorize.mock.calls[0][0]).toBe(remote.spaceKey)
    permit?.close()
  } finally { mocks.scope.mockReturnValue('desktop:device') }
})

it('skips optional targets before requesting native approval of required scopes', async () => {
  const both = structuredClone(session)
  both.stages[0].nodePolicy!.capabilities!.push({ ...web, required: false })
  vi.stubGlobal('window', { confirm: vi.fn(() => false) })
  try {
    const permit = await authorizeNode(both, actor, request, new AbortController().signal)
    expect(JSON.parse(mocks.authorize.mock.calls[0][1]).node).toEqual(policy.capabilities)
    permit?.close()
  } finally { vi.unstubAllGlobals() }
})
