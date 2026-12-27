'use client'

import { t as translate } from '../i18n'
import { openDesktopSpace,desktopProfile,onProfileChange } from './desktop-profile'
import type { Directory, Project } from '../mygo'
import { GitOps, type GitBinding } from '../mygo-git'
import { resetDeliveryGit } from '../delivery-git'
import {
  bindingReviewReason,
  buildDirectoryIndex,
  choiceFor,
  resolveProject,
  type Choice,
  type CloudLocalBinding,
  type LocalDirectoryOption,
  type Resolution,
} from './git-resolution'
import { gitBindingKey, scpReviewAddress } from './git-remote'
import { isDesktopRuntime } from './runtime'
import { ensureCurrent, generation, scopeKey } from './scope'
import { useTeamStore } from './team-store'
import { clearCloudExecutionSession } from './workflow-auth'

export { normalizeGitRemote } from './git-remote'
export type { CloudLocalBinding, LocalDirectoryOption } from './git-resolution'

const legacyKey = 'railmark.cloud_dir_bind.v1'
// An unavailable native profile must never adopt a previous session's manual preference.
const ephemeral=crypto.randomUUID()
function profileId(){
  const p=desktopProfile()
  return p?.teams.find(t=>t.id===1)?.spaceKey || p?.profile || ephemeral
}
const prefKey = (teamId: number, projectId: number) =>
  'railmark.git-choice.v3:'+JSON.stringify([profileId(),scopeKey(),teamId,projectId])
const invalid = { mode: 'manual', id: 0 } as const
type CloudProject = { id: number; canonicalRemote: string }

function legacyBindings(): Record<string, unknown> | null {
  try {
    return typeof window === 'undefined' ? {} : JSON.parse(window.localStorage.getItem(legacyKey) ?? '{}')
  } catch {
    return null
  }
}

export function readChoice(teamId: number, id: number, legacy = legacyBindings()): Choice | undefined {
  if (typeof window === 'undefined') return
  try {
    const raw = window.localStorage.getItem(prefKey(teamId, id))
    if (raw != null) {
      const value = JSON.parse(raw)
      if (value?.mode === 'auto') return
      return value?.mode === 'off' || value?.mode === 'manual' ? value : invalid
    }
    // V2 lacked a profile identifier. Do not reveal another profile's path or authorize fallback.
    if(window.localStorage.getItem('railmark.git-choice.v2:' + scopeKey() + ':personal:' + teamId + ':' + id)!=null)return invalid
    // V1 was only a number. Retain it for review, never authorize a checkout from it.
    if (!legacy) return invalid
    const saved = legacy[[scopeKey(), 'personal', teamId, id].join(':')]
    return saved ? { mode: 'manual', id: Number(saved) } : undefined
  } catch {
    return invalid
  }
}

export function getManualCloudBinding(teamId: number, id: number) {
  const choice = readChoice(teamId, id)
  return choice?.mode === 'manual' ? choice.id : 0
}

export function saveChoice(teamId: number, id: number, choice?: Choice) {
  window.localStorage.setItem(prefKey(teamId, id), JSON.stringify(choice ?? { mode: 'auto' }))
  invalidateCatalog()
}

export function setManualCloudBinding(teamId: number, id: number, directoryId: number) {
  saveChoice(teamId, id, directoryId > 0 ? { mode: 'manual', id: directoryId } : undefined)
}
export function clearManualCloudBinding(teamId: number, id: number) {
  saveChoice(teamId, id)
}

export function matchLocalDirectory(remote: string, dirs: Directory[], manual = 0): CloudLocalBinding | null {
  if (scpReviewAddress(remote)) return null
  const key = gitBindingKey(remote)
  const matches = dirs.filter((d) => (manual > 0 ? d.id === manual : !!key && gitBindingKey(d.remote) === key))
  return matches.length === 1 ? { directory: matches[0], source: manual > 0 ? 'manual' : 'remote' } : null
}

let catalog: { generation: number; expires: number; value: Promise<LocalDirectoryOption[]> } | undefined
let epoch = 0
let latestLoad = 0
let serial = Promise.resolve()
let registered = false
export function gitScope() {
  return JSON.stringify([profileId(),scopeKey(),generation()])
}

export function expireCatalog() {
  catalog = undefined
}

function invalidateCatalog() {
  catalog = undefined
  epoch++
  latestLoad++
  resetDeliveryGit()
}

function watch() {
  if (registered) return
  registered = true
  let last = generation()
  function clear() {
    if (generation() === last) return
    last = generation()
    invalidateCatalog()
    void clearCloudExecutionSession()
    void configure(0, false, []).catch(() => {})
  }
  useTeamStore.subscribe(clear)
  onProfileChange(clear)
}

// Serialize activation across the MyGo bridge so a late team A response cannot activate A inside B.
function configure(space: number, cloud: boolean, bindings: GitBinding[]) {
  const token = generation()
  const next = serial.then(async () => {
    if (space !== 0) ensureCurrent(token)
    await GitOps.configureGit(space ? gitScope() : '', space, cloud, bindings)
    if (space !== 0) ensureCurrent(token)
  })
  serial = next.catch(() => {})
  return next
}

export function configureLocal(space: number) {
  if (!isDesktopRuntime()) return Promise.resolve()
  watch()
  return configure(space, false, [])
}

export async function listLocalDirectoriesForBinding(fresh = false) {
  if (!isDesktopRuntime()) return []
  watch()
  const token = generation(),
    revision = epoch
  if (!fresh && catalog?.generation === token && catalog.expires > Date.now()) {
    const rows = await catalog.value
    ensureCurrent(token)
    if (epoch !== revision) throw new Error(translate('目录列表已更新，请重新选择'))
    return rows
  }
  const value = GitOps.localRepositories()
  catalog = { generation: token, expires: Date.now() + 10000, value }
  try {
    const rows = await value
    ensureCurrent(token)
    if (epoch !== revision) throw new Error(translate('目录列表已更新，请重新选择'))
    return rows
  } catch (e) {
    if (catalog?.value === value) catalog = undefined
    throw e
  }
}

export async function resolveCloudLocalBindings(teamId: number, projects: CloudProject[], fresh = false, signal?: AbortSignal) {
  const result = new Map<number, Resolution>()
  if (!isDesktopRuntime()) return result
  // Always install scope switch / sign-out cancellation even when a cloud team has zero projects.
  watch()
  const token = generation(),
    load = ++latestLoad
  const valid = () => {
    signal?.throwIfAborted()
    ensureCurrent(token)
    if (teamId !== useTeamStore.getState().activeTeamId || load !== latestLoad)
      throw new Error(translate('工作区或仓库绑定已更新，请重试'))
  }
  valid()
  await openDesktopSpace(1, valid)
  valid()
  let rows: LocalDirectoryOption[]
  try {
    rows = projects.length ? await listLocalDirectoriesForBinding(fresh) : []
  } catch {
    valid()
    await configure(1, true, [])
    valid()
    for (const p of projects) {
      const saved = readChoice(teamId, p.id)
      result.set(p.id, {
        state: saved?.mode === 'off' ? 'off' : saved ? 'stale' : 'unmatched',
        previous: saved,
        issue: translate('本机仓库读取失败，请重新检查'),
      })
    }
    return result
  }
  valid()
  const index = buildDirectoryIndex(rows)
  const legacy = legacyBindings()
  const bindings: GitBinding[] = []
  for (const p of projects) {
    const resolution = resolveProject(p.canonicalRemote, index, readChoice(teamId, p.id, legacy))
    result.set(p.id, resolution)
    const m = resolution.match
    if (m?.identity) bindings.push({ projectId: p.id, directoryId: m.directory.id, identity: m.identity })
  }
  await configure(1, true, bindings)
  valid()
  return result
}

type BindingReview = { identity: string }
const pending = new WeakMap<BindingReview, string>()
function reviewKey(project: Project, row: LocalDirectoryOption) {
  return JSON.stringify([gitScope(), epoch, project.id, project.canonicalRemote, row.identity,
    row.directory.id, row.directory.path, row.directory.remote])
}
export function beginBindingReview(project: Project, row: LocalDirectoryOption) {
  const review = { identity: row.identity }
  pending.set(review, reviewKey(project, row))
  return review
}

export function discardBindingReview(review: BindingReview) {
  pending.delete(review)
}

export function isBindingReviewCurrent(review: BindingReview, project: Project, row: LocalDirectoryOption) {
  return pending.get(review) === reviewKey(project, row)
}

export async function changeBinding(project: Project, selection: LocalDirectoryOption | 'off' | 'auto', review?: BindingReview) {
  const t = useTeamStore.getState().activeTeamId
  const token = generation()
  let choice: Choice | undefined
  if (typeof selection !== 'string') {
    const key = review && pending.get(review)
    if (review) pending.delete(review)
    if ((review || bindingReviewReason(project.canonicalRemote ?? '', selection.directory.remote)) && key !== reviewKey(project, selection))
      throw new Error(translate('仓库地址或工作区需要重新核对，请重新选择目录'))
    const rows = await listLocalDirectoriesForBinding(true)
    ensureCurrent(token)
    const item = rows.find((row) => row.identity === selection.identity && row.directory.id === selection.directory.id)
    if (!item?.identity || item.issue || item.directory.path !== selection.directory.path || item.directory.remote !== selection.directory.remote) throw new Error(translate('目录已发生变化，请刷新后重新选择'))
    if (key && key !== reviewKey(project, item)) throw new Error(translate('目录已发生变化，请刷新后重新选择'))
    choice = choiceFor(item, project.canonicalRemote ?? '')
  } else if (selection === 'off') choice = { mode: 'off' }
  saveChoice(t, project.id, choice)
  await configure(1, true, [])
}

export async function confirmCloudTarget(project: Project, catalog?: ReturnType<typeof buildDirectoryIndex>) {
  const index = catalog ?? buildDirectoryIndex(await listLocalDirectoriesForBinding(true))
  const teamId = useTeamStore.getState().activeTeamId
  const state = resolveProject(project.canonicalRemote ?? '', index, readChoice(teamId, project.id))
  if (
    !state.match ||
    state.match.identity !== project.gitBinding?.match?.identity ||
    state.state !== project.gitBinding?.state
  )
    throw new Error(translate('仓库绑定已变化，请在项目详情重新核对目录'))
}
