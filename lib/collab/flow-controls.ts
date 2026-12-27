import { scopeKey } from '../cloud/scope'

const key = (id: number) => 'railmark.collab.flow-controls.' + JSON.stringify([scopeKey(), id])

export function flowControls(id: number) {
  try {
    const data = JSON.parse(localStorage.getItem(key(id)) ?? '{}')
    return { state: data.state === true, confirm: data.confirm !== false, review: data.review !== false }
  } catch {
    return { state: false, confirm: true, review: true }
  }
}

export function saveFlowControls(id: number, change: Partial<ReturnType<typeof flowControls>>) {
  if (id <= 0) return false
  try {
    localStorage.setItem(key(id), JSON.stringify({ ...flowControls(id), ...change }))
    return true
  } catch { return false }
}
