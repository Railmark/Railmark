import { useEffect, useState } from 'react'
import { isDesktopRuntime } from '../../../lib/cloud/runtime'
import { loadDeliveryGit, recordBatchFetch, recordFetch, useDeliveryGit } from '../../../lib/delivery-git'
import { beginGitCheck, publishGitChecks, useGitChecks } from '../../../lib/git-checks'
import type { Requirement } from '../../../lib/mygo'
import { GitOps } from '../../../lib/mygo-git'
import { readableError } from '../../../lib/utils'
import { isCloudWorkspaceActive, isLocalGitAvailable } from '../../../lib/workspace-adapter'
import { useWorkspace } from '../../../lib/workspace-store'

function baseBranchForDir(dirId: number, requirements: Requirement[]): string {
  const projects = useWorkspace.getState().data?.projects ?? []
  for (const req of requirements) {
    const d = req.projects.find(item => item.directoryId === dirId)
    if (d) return d.baseBranch || projects.find(p => p.id === d.projectId)?.defaultBaseBranch || ''
  }
  return ''
}

export function useVersionGitOverview(versionId: number, requirements: Requirement[]) {
  const checks = useGitChecks(state => state.checks)
  const directories = new Set(
    requirements.flatMap(item => item.projects.map(project => project.directoryId)).filter(id => id > 0),
  )
  const directoryKey = [...directories].sort((a, b) => a - b).join(',')
  const deliveryKey = requirements.flatMap(item => item.projects.filter(project => project.directoryId > 0).map(project =>
    `${item.id}:${project.directoryId}:${project.group}:${project.branch}:${project.baseBranch}`)).join('|')
  const [revision, setRevision] = useState(0)
  const [acknowledged, setAcknowledged] = useState(0)
  const [fetchingRemote, setFetchingRemote] = useState(false)
  const [fetchRemoteError, setFetchRemoteError] = useState('')
  const [result, setResult] = useState<{ directoryKey: string, revision: number, error?: string }>()
  const pureLocal = isLocalGitAvailable()
  const desktopCloudBridge = isDesktopRuntime() && isCloudWorkspaceActive() && directories.size > 0
  const canInspectGit = pureLocal || desktopCloudBridge
  const checking = canInspectGit && !!directoryKey && (result?.directoryKey !== directoryKey || result.revision !== revision)
  const inspectionError = checking || !directoryKey ? '' : result?.error
  const hasPrevious = [...directories].some(id => checks[id])
  const recentlyChecked = !!directoryKey && !checking && !inspectionError && revision > acknowledged

  useEffect(() => {
    if (!directoryKey || (!isLocalGitAvailable() && !(isDesktopRuntime() && isCloudWorkspaceActive()))) return
    const order = beginGitCheck()
    let active = true
    const ids = directoryKey.split(',').map(Number).filter(id => id > 0)
    const run = isLocalGitAvailable()
      ? Promise.all([GitOps.gitOverview(versionId).then(values => {
        if (active) publishGitChecks(order, values)
      }), loadDeliveryGit(versionId)])
      : Promise.all(ids.map(dirId => GitOps.inspectGit(dirId, baseBranchForDir(dirId, requirements)))).then(values => {
        if (active) publishGitChecks(order, values)
      })
    run.then(() => {
      if (active) setResult({ directoryKey, revision })
    }).catch(error => {
      if (active) setResult({ directoryKey, revision, error: readableError(error) })
    })
    return () => { active = false }
  }, [versionId, directoryKey, deliveryKey, revision])

  useEffect(() => {
    if (!recentlyChecked) return
    const timer = window.setTimeout(() => setAcknowledged(revision), 1800)
    return () => window.clearTimeout(timer)
  }, [recentlyChecked, revision])

  async function fetchRemote(): Promise<void> {
    if (!directoryKey || fetchingRemote || (!isLocalGitAvailable() && !(isDesktopRuntime() && isCloudWorkspaceActive()))) return
    setFetchingRemote(true)
    setFetchRemoteError('')
    try {
      if (isLocalGitAvailable()) {
        const results = await GitOps.fetchVersionGit(versionId)
        recordBatchFetch(results)
        const failed = results.filter(item => item.error)
        if (failed.length) setFetchRemoteError(`${failed.length} 个目录同步远端失败（仍按本地已有记录核对）`)
      } else {
        const ids = directoryKey.split(',').map(Number).filter(id => id > 0)
        const order = beginGitCheck()
        const values = await Promise.all(ids.map(dirId => GitOps.refreshGit(dirId, baseBranchForDir(dirId, requirements))))
        publishGitChecks(order, values)
        for (const s of values) recordFetch(s.directoryId, s.issue ? '' : s.fetchError)
        const failed = values.filter(s => s.fetchError || s.issue)
        if (failed.length) setFetchRemoteError(`${failed.length} 个目录同步远端失败（仍按本地已有记录核对）`)
      }
      setRevision(current => current + 1)
    } catch (err) {
      setFetchRemoteError(readableError(err))
    } finally {
      setFetchingRemote(false)
    }
  }

  return {
    checks,
    checking,
    fetchingRemote,
    recentlyChecked,
    error: inspectionError
      ? `Git 核对失败，${hasPrevious ? '显示上次核对结果' : '暂时无法判断工作区异常'}。 ${inspectionError}`
      : fetchRemoteError,
    refresh: () => setRevision(current => current + 1),
    fetchRemote,
  }
}
