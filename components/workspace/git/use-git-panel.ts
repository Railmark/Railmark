'use client'

import { useEffect, useRef, useState } from 'react'
import { recordFetch, refreshCachedDeliveryGit, useDeliveryGit } from '../../../lib/delivery-git'
import { beginGitCheck, publishGitChecks, useGitChecks } from '../../../lib/git-checks'
import { Desk } from '../../../lib/mygo'
import type { GitBranch as Branch, GitHistory, GitSnapshot } from '../../../lib/mygo'
import { GitOps } from '../../../lib/mygo-git'
import type { GitRequest } from '../../../lib/types'
import { readableError } from '../../../lib/utils'
import { deliveryIssues, deliveryNotices, displayDate, localBranchName } from '../../../lib/workspace-data'
import { useWorkspace } from '../../../lib/workspace-store'
import { gitActionLabels, gitInProgressLabels } from './git-branch-actions'
import type { GitBranchAction } from './git-branch-actions'
import { gitCommitGroups, resolveMergeTarget, resolveUpstreamBranch } from './git-panel-groups'

export function useGitPanel(request: GitRequest, onClose: () => void) {
  const { directoryId, delivery, resume } = request
  const projectDefaultBase = useWorkspace(state =>
    state.data?.projects.find(project => project.directories.some(dir => dir.id === directoryId))?.defaultBaseBranch ?? '')
  const base = delivery?.baseBranch || projectDefaultBase
  const [refresh, setRefresh] = useState(0)
  const [fetchAt, setFetchAt] = useState(-1)
  const fetchError = useDeliveryGit(state => state.fetchErrors[directoryId])
  const [data, setData] = useState<{ refresh: number, snapshot?: GitSnapshot, error?: string }>()
  const [chosenRef, selectBranch] = useState(resume?.branchRef)
  const [branchData, setBranchData] = useState<{ ref: string, refresh: number, history?: GitHistory, error?: string }>()
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')
  const [pending, setPending] = useState<GitBranchAction['kind']>()
  const [merge, setMerge] = useState<{ source: Branch, target: string }>()
  const [deleteBranch, setDeleteBranch] = useState<Branch>()
  const heading = useRef<HTMLHeadingElement>(null)
  const historyViewport = useRef<HTMLDivElement>(null)
  const appliedResume = useRef<GitRequest['resume']>(undefined)
  const priorFocus = useRef<HTMLElement | null>(null)
  const requested = useRef(0)

  const snapshot = data?.snapshot
  const latest = useGitChecks(state => state.checks[directoryId])
  const status = latest?.status ?? snapshot
  const checking = data?.refresh !== refresh
  const fetching = checking && fetchAt === refresh
  const operationsDisabled = checking || Boolean(pending || data?.error)
  const bound = localBranchName(delivery?.branch ?? '')
  const boundBranch = bound ? snapshot?.branches.find(item => !item.remote && item.name === bound) : undefined
  const boundRef = boundBranch?.ref
  const currentRef = snapshot?.branch ? `refs/heads/${snapshot.branch}` : ''
  const mergeTarget = resolveMergeTarget(snapshot, delivery?.baseBranch ?? '', projectDefaultBase)
  const upstreamBranch = resolveUpstreamBranch(snapshot)
  const selectedRef = chosenRef === '' || snapshot?.branches.some(item => item.ref === chosenRef)
    ? chosenRef ?? '' : boundRef || ''
  const branch = snapshot?.branches.find(item => item.ref === selectedRef && item.ref !== currentRef)
  const branchLabel = branch?.name || snapshot?.branch || (snapshot?.head ? '分离 HEAD' : '未产生提交')
  const history = branchData?.ref === branch?.ref ? branchData : undefined
  const loading = checking || Boolean(branch && history?.refresh !== refresh)

  const issues = delivery ? deliveryIssues(delivery, status) : status?.issue ? [status.issue] : []
  if (!delivery && status?.conflicted) issues.push(`工作区有 ${status.conflicted} 个冲突项`)
  if (status?.inProgressOp) {
    const label = gitInProgressLabels[status.inProgressOp] ?? status.inProgressOp
    issues.push(`当前正在进行${label}，可先解决冲突提交或直接中止${label}`)
  }
  const missingBound = Boolean(bound && snapshot && !snapshot.issue && !snapshot.branchesIssue && !boundRef && bound !== snapshot.branch)
  const notices = (delivery ? deliveryNotices(delivery, status) : [])
    .filter(item => !(missingBound && item.startsWith('本地检出 ') && item.includes('需求绑定 ')))
  if (missingBound) {
    issues.push(`本地尚未创建需求分支 ${bound}（当前检出 ${snapshot?.branch || '分离 HEAD'}）`)
  }
  const groups = gitCommitGroups({ snapshot, base, branch, history, boundRef, branchLabel })

  useEffect(() => {
    const active = document.activeElement
    if (active !== heading.current) {
      priorFocus.current = active instanceof HTMLElement && active !== document.body
        ? active : document.querySelector<HTMLElement>('[aria-controls="git-panel"]')
    }
    heading.current?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    let ignore = false
    const order = beginGitCheck()
    requested.current = order
    const fetch = fetchAt === refresh
    void (fetch ? Desk.refreshGit(directoryId, base) : Desk.inspectGit(directoryId, base)).then(value => {
      if (fetch) recordFetch(directoryId, value.issue ? '' : value.fetchError)
      if (!ignore) {
        publishGitChecks(order, [value])
        setData({ refresh, snapshot: value })
      }
    }).catch(error => {
      if (!ignore) setData(current => ({ refresh, snapshot: current?.snapshot, error: readableError(error) }))
    })
    return () => { ignore = true }
  }, [directoryId, base, refresh, fetchAt])

  useEffect(() => {
    if (latest && latest.order > requested.current && !checking) setRefresh(value => value + 1)
  }, [latest, checking])

  const ref = branch?.ref
  useEffect(() => {
    if (!ref || checking) return
    let ignore = false
    Desk.gitHistory(directoryId, ref, base).then(value => {
      if (!ignore) setBranchData({ ref, refresh, history: value })
    }).catch(error => {
      if (!ignore) setBranchData({ ref, refresh, error: readableError(error) })
    })
    return () => { ignore = true }
  }, [directoryId, ref, base, refresh, checking])

  useEffect(() => {
    if (!resume || appliedResume.current === resume || loading) return
    const viewport = historyViewport.current
    if (!viewport) return
    appliedResume.current = resume
    viewport.scrollTop = resume.scrollTop
    const target = document.getElementById(resume.focusId) ?? heading.current
    target?.focus({ preventScroll: true })
  }, [resume, loading])

  function resumeRequest(focusId: string): GitRequest {
    return { ...request, resume: { branchRef: chosenRef, scrollTop: historyViewport.current?.scrollTop ?? 0, focusId } }
  }

  function close(): void {
    onClose()
    if (priorFocus.current?.isConnected) priorFocus.current.focus({ preventScroll: true })
  }

  function openDirectory(): void {
    setActionError('')
    setNotice('')
    void Desk.openDirectory(directoryId).catch(error => setActionError(readableError(error)))
  }

  function refreshGit(): void {
    setActionError('')
    setNotice('')
    setFetchAt(refresh + 1)
    setRefresh(refresh + 1)
  }

  function copyBranch(value: string): void {
    setActionError('')
    setNotice('')
    void Desk.copyText(value).then(() => setNotice(`已复制 ${value}`))
      .catch(error => setActionError(readableError(error)))
  }

  function showBranch(targetRef: string): void {
    if (targetRef === selectedRef || (!targetRef && selectedRef === currentRef)) return
    setNotice('')
    setBranchData(undefined)
    selectBranch(targetRef)
  }

  async function runBranchAction(action: GitBranchAction, target: string, upstream = ''): Promise<void> {
    const source = action.kind === 'pull' ? undefined : action.branch
    setPending(action.kind)
    setActionError('')
    setNotice('')
    try {
      if (action.kind === 'checkout-remote' && source) {
        await GitOps.checkoutRemoteBranch(directoryId, source.ref)
      } else {
        await Desk.operateGitBranch(directoryId, action.kind, source?.ref ?? '', target, upstream)
      }
      if (action.kind !== 'pull') selectBranch('')
      setNotice(`${gitActionLabels[action.kind].done} ${source?.name ?? upstream}`)
      refreshCachedDeliveryGit()
    } catch (error) {
      setActionError(readableError(error))
    } finally {
      setPending(undefined)
      setRefresh(value => value + 1)
      if (!heading.current) {
        const order = beginGitCheck()
        void Desk.inspectGit(directoryId, base).then(value => publishGitChecks(order, [value])).catch(() => {})
      }
    }
  }

  function requestBranchAction(action: GitBranchAction): void {
    if (!snapshot || operationsDisabled) return
    if (action.kind === 'merge') setMerge({ source: action.branch, target: snapshot.branch })
    else if (action.kind === 'delete') setDeleteBranch(action.branch)
    else void runBranchAction(action, snapshot.branch, snapshot.upstream)
  }

  const footerStatus = pending ? gitActionLabels[pending].pending
    : notice || (fetching ? '正在拉取远端…' : loading ? '读取中…' : data?.error || history?.error ? '读取失败'
      : fetchError || (snapshot ? displayDate(snapshot.checkedAt, 'time') : ''))

  return {
    base, snapshot, status, checking, loading, operationsDisabled, bound, boundBranch, boundRef,
    currentRef, selectedRef, mergeTarget, upstreamBranch, branch, branchLabel, groups, issues, notices,
    actionError, setActionError, dataError: data?.error, setNotice, pending, merge, setMerge, deleteBranch, setDeleteBranch,
    heading, historyViewport, footerStatus, refreshKey: refresh,
    bumpRefresh: () => setRefresh(value => value + 1),
    onMutated: () => {
      setRefresh(value => value + 1)
      refreshCachedDeliveryGit()
    },
    resumeRequest, close, openDirectory, refreshGit, copyBranch, showBranch,
    runBranchAction, requestBranchAction,
  }
}
