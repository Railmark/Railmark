import { ensureCurrent, generation } from './cloud/scope'
import { useTeamStore } from './cloud/team-store'
import { WorkspaceAdapter } from './workspace-adapter'
import { readableError } from './utils'

let preferenceWrite = Promise.resolve()
let workspaceWrite = Promise.resolve()

useTeamStore.subscribe(() => {
  if (queueScope !== generation()) {
    queueScope = generation()
    preferenceWrite = workspaceWrite = Promise.resolve()
  }
})
let queueScope = generation()

export function applyWorkspaceWrite(write: (guard: () => void) => Promise<void>): Promise<void> {
  const token = generation()
  const guard = () => ensureCurrent(token)
  const pending = workspaceWrite.then(() => {
    guard()
    return write(guard)
  })
  workspaceWrite = pending.catch(() => {})
  return pending
}

export function waitPreferences() {
  return preferenceWrite
}

export function persistVersion(id: number, onError: (message: string) => void): void {
  if (!id) return
  const token = generation()
  preferenceWrite = preferenceWrite
    .then(() => {
      ensureCurrent(token)
      return WorkspaceAdapter.selectVersion(id)
    })
    .catch((error) => {
      if (token === generation()) onError(readableError(error))
    })
}
