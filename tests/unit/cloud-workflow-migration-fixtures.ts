import type { Delivery } from '@/lib/mygo'

export function makeDelivery(
  projectId: number,
  directoryId: number,
  projectName: string,
  group = 'backend',
  bindingState?: Delivery['bindingState'],
  branch = 'feat/legacy',
): Delivery {
  return {
    projectId, directoryId, projectName, path: '/local/' + directoryId,
    group, state: 'todo', branch, baseBranch: 'main', pushTarget: '', conflicts: [], bindingState,
  }
}

export function memStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial))
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v) },
    removeItem: (k: string) => { map.delete(k) },
  }
}
