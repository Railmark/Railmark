import { useState } from 'react'
import { plan } from '../../../lib/planning/actions'
import type { Command } from '../../../lib/planning/types'
import { useAsyncAction } from '../shared/use-async-action'

export function useStaffingWrite(current: number, onClose: () => void) {
  const [revision, setRevision] = useState(current)
  const { busy, error, run, clearError } = useAsyncAction()
  const changed = revision !== current

  async function save(command: Command) {
    if (!changed && await run(() => plan(command, revision))) onClose()
  }

  return {
    busy, error, save, changed,
    review: () => { setRevision(current); clearError() },
  }
}
