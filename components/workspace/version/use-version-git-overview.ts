import { useEffect, useState } from 'react'
import { loadDeliveryGit, recordBatchFetch } from '../../../lib/delivery-git'
import { beginGitCheck, publishGitChecks, useGitChecks } from '../../../lib/git-checks'
import { Desk } from '../../../lib/mygo'
import type { Requirement } from '../../../lib/mygo'
import { GitOps } from '../../../lib/mygo-git'
import { readableError } from '../../../lib/utils'
import { isLocalGitAvailable } from '../../../lib/workspace-adapter'

export function useVersionGitOverview(versionId: number, requirements: Requirement[]) {
  const checks = useGitChecks(state => state.checks)
  const directories = new Set(requirements.flatMap(item => item.projects.map(project => project.directoryId)))
  const directoryKey = [...directories].sort((a, b) => a - b).join(',')
  const deliveryKey = requirements.flatMap(item => item.projects.map(project =>
    `${item.id}:${project.directoryId}:${project.group}:${project.branch}:${project.baseBranch}`)).join('|')
  const [revision, setRevision] = useState(0)
  const [acknowledged, setAcknowledged] = useState(0)
  const [fetchingRemote, setFetchingRemote] = useState(false)
  const [fetchRemoteError, setFetchRemoteError] = useState('')
  const [result, setResult] = useState<{ directoryKey: string, revision: number, error?: string }>()
  const localGit = isLocalGitAvailable()
  const checking = localGit && !!directoryKey && (result?.directoryKey !== directoryKey || result.revision !== revision)
  const inspectionError = checking || !directoryKey ? '' : result?.error
  const hasPrevious = [...directories].some(id => checks[id])
  const recentlyChecked = !!directoryKey && !checking && !inspectionError && revision > acknowledged

  useEffect(() => {
    if (!directoryKey || !isLocalGitAvailable()) return
    const order = beginGitCheck()
    let active = true
    Promise.all([Desk.gitOverview(versionId).then(values => {
      if (active) publishGitChecks(order, values)
    }), loadDeliveryGit(versionId)]).then(() => {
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
    if (!directoryKey || fetchingRemote || !isLocalGitAvailable()) return
    setFetchingRemote(true)
    setFetchRemoteError('')
    try {
      const results = await GitOps.fetchVersionGit(versionId)
      recordBatchFetch(results)
      const failed = results.filter(item => item.error)
      if (failed.length) setFetchRemoteError(`${failed.length} 个目录同步远端失败（仍按本地已有记录核对）`)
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
