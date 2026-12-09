'use client'

import { useCallback, useRef, useState } from 'react'
import { readableError } from '../../../lib/utils'

export function useAsyncAction() {
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const run = useCallback(async (action: () => Promise<void>): Promise<boolean> => {
    if (pending.current) return false
    pending.current = true
    setBusy(true)
    setError('')
    try {
      await action()
      return true
    } catch (problem) {
      setError(readableError(problem))
      return false
    } finally {
      pending.current = false
      setBusy(false)
    }
  }, [])

  const clearError = useCallback(() => setError(''), [])

  return { busy, error, pending, run, clearError }
}
