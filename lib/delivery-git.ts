'use client'

import { create } from 'zustand'
import type { Delivery } from './mygo'
import { Tracker } from './mygo-tracker'
import type { DeliveryGit } from './mygo-tracker'

interface DeliveryGitState {
  versions: Partial<Record<number, DeliveryGit[]>>
  // 本次会话里 Git 面板「刷新」拉取远端失败的目录；下次拉取成功后清除。
  fetchErrors: Partial<Record<number, string>>
}

export const useDeliveryGit = create<DeliveryGitState>(() => ({ versions: {}, fetchErrors: {} }))

const latest = new Map<number, number>()
let order = 0

export async function loadDeliveryGit(versionId: number): Promise<DeliveryGit[]> {
  const current = ++order
  latest.set(versionId, current)
  const values = await Tracker.deliveryGit(versionId)
  if (latest.get(versionId) === current) {
    useDeliveryGit.setState(state => ({ versions: { ...state.versions, [versionId]: values } }))
  }
  return values
}

export function recordFetch(directoryId: number, error: string): void {
  useDeliveryGit.setState(state => ({ fetchErrors: { ...state.fetchErrors, [directoryId]: error || undefined } }))
  for (const versionId of Object.keys(useDeliveryGit.getState().versions)) {
    void loadDeliveryGit(Number(versionId)).catch(() => {})
  }
}

export function findDeliveryGit(values: DeliveryGit[] | undefined, requirementId: number, delivery: Delivery): DeliveryGit | undefined {
  return values?.find(item => item.requirementId === requirementId && item.directoryId === delivery.directoryId && item.group === delivery.group)
}

export function unmergedDeliveries(values: DeliveryGit[] | undefined): number {
  return values?.filter(item => item.unmergedBase && item.unmergedCount > 0).length ?? 0
}

export const notGitRepository = '该目录没有可读取的 Git 仓库'
