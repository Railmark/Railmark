import { beforeEach, describe, expect, it } from 'vitest'
import {
  clearManualCloudBinding, getManualCloudBinding, matchLocalDirectory, normalizeGitRemote, setManualCloudBinding,
} from '../../lib/cloud/local-git-bridge'
import { mapCloudDelivery, mapCloudProject, mapCloudRequirement } from '../../lib/cloud/workspace-mapper'
import type { Directory } from '../../lib/mygo'

function installLocalStorage(): void {
  const store = new Map<string, string>()
  Object.defineProperty(globalThis, 'window', {
    value: {
      localStorage: {
        get length() { return store.size },
        clear() { store.clear() },
        getItem(key: string) { return store.get(key) ?? null },
        key(index: number) { return [...store.keys()][index] ?? null },
        removeItem(key: string) { store.delete(key) },
        setItem(key: string, value: string) { store.set(key, String(value)) },
      },
    },
    configurable: true,
    writable: true,
  })
}

const localDirs: Directory[] = [
  { id: 11, projectId: 1, path: '/Users/dev/Railmark', remote: 'git@github.com:Wipclub/Railmark.git' },
  { id: 22, projectId: 2, path: '/Users/dev/Bridge', remote: 'https://gitlab.example.com/team/bridge/' },
]

describe('local-git-bridge', () => {
  beforeEach(() => {
    installLocalStorage()
  })

  it('normalizes SSH, ssh://, HTTPS, .git suffix, and mixed case remotes', () => {
    expect(normalizeGitRemote('git@github.com:Wipclub/Railmark.git')).toBe('github.com/wipclub/railmark')
    expect(normalizeGitRemote('ssh://git@github.com/Wipclub/Railmark.git/')).toBe('github.com/wipclub/railmark')
    expect(normalizeGitRemote('https://github.com/wipclub/railmark')).toBe('github.com/wipclub/railmark')
    expect(normalizeGitRemote('https://token@gitlab.example.com/Team/Bridge.git/')).toBe('gitlab.example.com/Team/Bridge')
    expect(normalizeGitRemote('https://gitlab.example.com/team/bridge')).toBe('gitlab.example.com/team/bridge')
    expect(normalizeGitRemote('   ')).toBe('')
  })

  it('prefers manual binding override over normalized remote match and returns null when unmatched', () => {
    const autoMatched = matchLocalDirectory('https://github.com/wipclub/railmark.git', localDirs)
    expect(autoMatched).toEqual({ directory: localDirs[0], source: 'remote' })

    const manualMatched = matchLocalDirectory('https://github.com/wipclub/railmark.git', localDirs, 22)
    expect(manualMatched).toEqual({ directory: localDirs[1], source: 'manual' })

    expect(matchLocalDirectory('https://github.com/other/repo.git', localDirs)).toBeNull()
    expect(matchLocalDirectory('', localDirs)).toBeNull()
  })

  it('persists manual cloud project <-> local directory overrides per team and project', () => {
    expect(getManualCloudBinding(3, 9)).toBe(0)
    setManualCloudBinding(3, 9, 22)
    expect(getManualCloudBinding(3, 9)).toBe(22)
    clearManualCloudBinding(3, 9)
    expect(getManualCloudBinding(3, 9)).toBe(0)
  })

  it('keeps directoryId=0 for unbound cloud projects/deliveries and injects local directoryId when bound', () => {
    const unboundProj = mapCloudProject({ id: 7, name: 'API', canonical_remote: 'git@github.com:wipclub/api.git' })
    expect(unboundProj.directories[0]?.id).toBe(0)
    expect(unboundProj.directories[0]?.path).toBe('git@github.com:wipclub/api.git')

    const boundProj = mapCloudProject(
      { id: 8, name: 'Railmark', canonical_remote: 'https://github.com/wipclub/railmark.git' },
      { directory: localDirs[0]!, source: 'remote' },
    )
    expect(boundProj.directories[0]?.id).toBe(11)
    expect(boundProj.directories[0]?.path).toBe('/Users/dev/Railmark')

    const byId = new Map([unboundProj, boundProj].map(p => [p.id, p]))
    const unboundDelivery = mapCloudDelivery({ project_id: 7, group_name: 'backend', state: 'in_review' }, byId)
    expect(unboundDelivery.directoryId).toBe(0)

    const boundDelivery = mapCloudDelivery({ project_id: 8, group_name: 'frontend', state: 'in_progress' }, byId)
    expect(boundDelivery.directoryId).toBe(11)
    expect(boundDelivery.path).toBe('/Users/dev/Railmark')

    const req = mapCloudRequirement({ id: 5, version_id: 1, title: 'Sync', squad_id: 12, workflow_id: 34 }, [boundDelivery])
    expect(req.squadId).toBe(12)
    expect(req.workflowId).toBe(34)
  })
})
