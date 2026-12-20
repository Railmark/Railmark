import { t } from '../../../lib/i18n'
import { checkRelease,type ReleaseFacts } from '../../../lib/release-check'
import { fetchDirectories } from '../../../lib/git-operations'
import { generation } from '../../../lib/cloud/scope'
import { useEffect, useState } from 'react'
import { isDesktopRuntime } from '../../../lib/cloud/runtime'
import { loadDeliveryGit, recordBatchFetch, useDeliveryGit } from '../../../lib/delivery-git'
import { beginGitCheck, publishGitChecks, useGitChecks } from '../../../lib/git-checks'
import type { Requirement } from '../../../lib/mygo'
import { GitOps } from '../../../lib/mygo-git'
import { readableError } from '../../../lib/utils'
import { isCloudWorkspaceActive, isLocalGitAvailable } from '../../../lib/workspace-adapter'
import { gitScope } from '../../../lib/cloud/local-git-bridge'

export function useVersionGitOverview(versionId: number, requirements: Requirement[], summary=false) {
  const [facts,setFacts]=useState<ReleaseFacts>()
  const checks = useGitChecks(state => state.checks)
  const directories = new Set(
    requirements.flatMap(item => item.projects.map(project => project.directoryId)).filter(id => id > 0),
  )
  const directoryKey = [...directories].sort((a, b) => a - b).join(',')
  const deliveryKey = requirements.flatMap(item => item.projects.filter(project => project.directoryId > 0).map(project =>
    `${item.id}:${item.parentId}:${item.state}:${project.pushTarget}:${project.directoryId}:${project.projectId}:${project.path}:${project.group}:${project.branch}:${project.baseBranch}`)).join('|')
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
  useEffect(() => {
    if (!summary || !directoryKey) return
    const ids = new Set(directoryKey.split(',').map(Number))
    const changed = (event: Event) => {
      if (ids.has((event as CustomEvent<number>).detail)) setRevision(value => value + 1)
    }
    window.addEventListener('railmark:git-changed', changed)
    return () => window.removeEventListener('railmark:git-changed', changed)
  }, [directoryKey, summary])

  const recentlyChecked = !!directoryKey && !checking && !inspectionError && revision > acknowledged

  useEffect(() => {
    setFacts(undefined)
    if (!directoryKey || (!isLocalGitAvailable() && !(isDesktopRuntime() && isCloudWorkspaceActive()))) return
    const order = beginGitCheck()
    let active = true
    const links = new Map(requirements.flatMap(r=>r.projects).filter(d=>d.directoryId>0).map(d=>[d.directoryId,d]))
    const run = summary ? checkRelease(versionId,requirements).then(next=>{if(active)setFacts(next)}) : isLocalGitAvailable()
      ? Promise.all([GitOps.gitOverview(versionId).then(values => {
        if (active) publishGitChecks(order, values)
      }), loadDeliveryGit(versionId)])
      : Promise.all([...links.values()].map(link => {
          return GitOps.inspectGit(gitScope(),link.projectId,link.directoryId,link.path)
        })).then(values => {
        if (active) publishGitChecks(order, values)
      })
    run.then(() => {
      if (active) setResult({ directoryKey, revision })
    }).catch(error => {
      if (active) setResult({ directoryKey, revision, error: readableError(error) })
    })
    return () => { active = false }
  }, [versionId, directoryKey, deliveryKey, revision,summary])

  useEffect(() => {
    if (!recentlyChecked) return
    const timer = window.setTimeout(() => setAcknowledged(revision), 1800)
    return () => window.clearTimeout(timer)
  }, [recentlyChecked, revision])

  async function fetchRemote(): Promise<void> {
    if (!directoryKey || fetchingRemote || (!isLocalGitAvailable() && !(isDesktopRuntime() && isCloudWorkspaceActive()))) return
    setFetchingRemote(true)
    setFetchRemoteError('')
    const token=generation()
    try {
      const results=await fetchDirectories(requirements)
      if(token!==generation())return
      recordBatchFetch(results)
      const failed=results.filter(item=>item.error)
      if(failed.length)setFetchRemoteError(failed.length+t(' 个目录同步失败，')+failed[0].error)
      setRevision(current => current + 1)
    } catch (err) {
      setFetchRemoteError(readableError(err))
    } finally {
      setFetchingRemote(false)
    }
  }

  return {
    facts,checks,
    checking,
    fetchingRemote,
    recentlyChecked,
    error: inspectionError
      ? t('Git 核对失败，{0}。 {1}', hasPrevious ? t('显示上次核对结果') : t('暂时无法判断工作区异常'), inspectionError)
      : fetchRemoteError,
    refresh: () => setRevision(current => current + 1),
    fetchRemote,
  }
}
