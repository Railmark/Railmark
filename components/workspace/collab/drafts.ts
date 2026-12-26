import { useState } from 'react'

export function readDraft(key: string) {
  try { return localStorage.getItem(key) ?? '' } catch { return '' }
}

export function writeDraft(key: string, next: string) {
  try {
    if (next) localStorage.setItem(key, next)
    else localStorage.removeItem(key)
  } catch { /* The input still retains its current value. */ }
}

export function useDraft(key: string) {
  const [value, setValue] = useState(() => readDraft(key))
  function update(next: string) {
    setValue(next)
    writeDraft(key, next)
  }
  return [value, update] as const
}
