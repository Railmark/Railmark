import { t } from '../i18n'
import type { Directory, Project } from '../mygo'
import { displayRemote, gitBindingKey, scpReviewAddress } from './git-remote'

export interface LocalDirectoryOption {
  projectName: string
  directory: Directory
  identity: string
  branch: string
  issue: string
}
export type Choice =
  { mode: 'off' } | { mode: 'manual'; id: number; path?: string; identity?: string; remote?: string; target?: string; confirmedSCP?: string }
export type CloudLocalBinding = { directory: Directory; source: 'manual' | 'remote'; identity?: string; branch?: string }
export type BindingState = 'unmatched' | 'auto' | 'manual' | 'ambiguous' | 'stale' | 'off'
export interface Resolution {
  state: BindingState
  match?: CloudLocalBinding
  previous?: Choice
  issue?: string
  needsConfirmation?: boolean
}
declare module '../mygo' {
  interface Project {
    gitBinding?: Resolution
    canonicalRemote?: string
  }
  interface Delivery {
    bindingState?: BindingState
  }
}
export const bindingLabels: Record<BindingState, string> = {
  get unmatched() { return t('未匹配') },
  get auto() { return t('自动匹配') },
  get manual() { return t('手动绑定') },
  get ambiguous() { return t('多个副本，待选择') },
  get stale() { return t('绑定已失效') },
  get off() { return t('已选择不绑定') },
}

// A valid binding only confirms its current checkout. A candidate gets its own review.
export function bindingReviewReason(projectRemote: string, candidateRemote: string) {
  if (scpReviewAddress(projectRemote)) return 'scp'
  const target = gitBindingKey(projectRemote)
  if (target && gitBindingKey(candidateRemote) !== target) return 'different-remote'
}

export function choiceFor(entry: LocalDirectoryOption, target: string): Choice {
  const { id, path, remote } = entry.directory
  return { mode: 'manual', id, path, remote, identity: entry.identity, target: gitBindingKey(target) || displayRemote(target), confirmedSCP: scpReviewAddress(target) }
}

export function buildDirectoryIndex(entries: LocalDirectoryOption[], parse = gitBindingKey) {
  const memo = new Map<string, string>()
  const key = (s: string) => {
    if (!memo.has(s)) memo.set(s, parse(s))
    return memo.get(s)!
  }
  const byId = new Map<number, LocalDirectoryOption>()
  const byRemote = new Map<string, LocalDirectoryOption[]>()
  for (const item of entries) {
    if (item.issue || !item.identity || item.directory.id <= 0) continue
    byId.set(item.directory.id, item)
    const remote = key(item.directory.remote)
    if (!remote) continue
    if (!byRemote.has(remote)) byRemote.set(remote, [])
    byRemote.get(remote)!.push(item)
  }
  return { key, byId, byRemote }
}

export function resolveProject(remote: string, index: ReturnType<typeof buildDirectoryIndex>, choice?: Choice): Resolution {
  const target = index.key(remote)
  const address = scpReviewAddress(remote)
  if (choice?.mode === 'off') return { state: 'off', needsConfirmation: !!address }
  if (address && choice?.confirmedSCP !== address) {
    return {
      state: choice ? 'stale' : 'unmatched',
      needsConfirmation: true,
      issue: t('SCP 地址含百分号，旧版可能转义过路径。请核对实际远端和本机目录，再确认绑定。'),
      previous: choice,
    }
  }
  if (choice) {
    const row = index.byId.get(choice.id)
    if (
      !row ||
      row.identity !== choice.identity ||
      row.directory.path !== choice.path ||
      row.directory.remote !== choice.remote ||
      choice.target !== (target || displayRemote(remote))
    )
      return { state: 'stale', previous: choice, needsConfirmation: !!address }
    return { state: 'manual', match: { ...row, source: 'manual' } }
  }
  const matches = index.byRemote.get(target)
  if (!matches?.length) return { state: 'unmatched' }
  if (matches.length !== 1) return { state: 'ambiguous' }
  return { state: 'auto', match: { ...matches[0], source: 'remote' } }
}

export function matchesDirectory(project: Project, id: number, path: string) {
  return project.directories.some((dir) => dir.id === id && dir.path === path && dir.id > 0)
}
