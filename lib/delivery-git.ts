'use client'

import { create } from 'zustand'
import type { Delivery, Requirement } from './mygo'
import type { GitBatchFetchResult } from './mygo-git'
import { Tracker } from './mygo-tracker'
import { readableError } from './utils'
import type { DeliveryGit } from './mygo-tracker'

interface DeliveryGitState {
  versions: Partial<Record<number, DeliveryGit[]>>
  // 本次会话里 Git 面板「刷新」拉取远端失败的目录；下次拉取成功后清除。
  fetchErrors: Partial<Record<number, string>>
  // 刷新后重载未合并统计失败的版本；该版本下次重载成功后清除。
  reloadErrors: Partial<Record<number, string>>
}

export const useDeliveryGit = create<DeliveryGitState>(() => ({ versions: {}, fetchErrors: {}, reloadErrors: {} }))

const latest = new Map<number, number>()
let order = 0

export async function loadDeliveryGit(versionId: number): Promise<DeliveryGit[]> {
  const current = ++order
  latest.set(versionId, current)
  try {
    const values = await Tracker.deliveryGit(versionId)
    if (latest.get(versionId) === current) {
      useDeliveryGit.setState(state => ({
        versions: { ...state.versions, [versionId]: values },
        reloadErrors: withoutVersion(state.reloadErrors, versionId),
      }))
    }
    return values
  } catch (error) {
    if (latest.get(versionId) === current) {
      useDeliveryGit.setState(state => ({
        reloadErrors: { ...state.reloadErrors, [versionId]: readableError(error) },
      }))
    }
    throw error
  }
}

function withoutVersion(errors: Partial<Record<number, string>>, versionId: number): Partial<Record<number, string>> {
  const next = { ...errors }
  delete next[versionId]
  return next
}

export function refreshCachedDeliveryGit(): void {
  for (const versionId of Object.keys(useDeliveryGit.getState().versions)) {
    // 失败已写入 reloadErrors，由需求详情和版本视图提示；这里只避免未处理的 rejection。
    void loadDeliveryGit(Number(versionId)).catch(() => undefined)
  }
}

export function recordFetch(directoryId: number, error: string): void {
  useDeliveryGit.setState(state => ({ fetchErrors: { ...state.fetchErrors, [directoryId]: error || undefined } }))
  refreshCachedDeliveryGit()
}

export function recordBatchFetch(results: GitBatchFetchResult[]): void {
  useDeliveryGit.setState(state => {
    const fetchErrors = { ...state.fetchErrors }
    for (const item of results) {
      fetchErrors[item.directoryId] = item.error || undefined
    }
    return { fetchErrors }
  })
  refreshCachedDeliveryGit()
}

export function findDeliveryGit(values: DeliveryGit[] | undefined, requirementId: number, delivery: Delivery): DeliveryGit | undefined {
  return values?.find(item => item.requirementId === requirementId && item.directoryId === delivery.directoryId && item.group === delivery.group)
}

export function countUnmergedProjects(requirements: Requirement[], values: DeliveryGit[] | undefined): number {
  if (!values?.length) return 0
  const unmerged = new Set(values.filter(item => item.unmergedBase && item.unmergedCount > 0)
    .map(item => `${item.requirementId}:${item.directoryId}:${item.group}`))
  const projects = new Set<number>()
  for (const item of requirements) {
    for (const link of item.projects) {
      if (unmerged.has(`${item.id}:${link.directoryId}:${link.group}`)) projects.add(link.projectId)
    }
  }
  return projects.size
}

export const notGitRepository = '该目录没有可读取的 Git 仓库'
