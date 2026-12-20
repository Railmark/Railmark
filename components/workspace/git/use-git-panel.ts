'use client'

import { t, displayError } from '../../../lib/i18n'
import { useEffect, useRef, useState } from 'react'
import { applyGit, reviewGit, type Review } from '../../../lib/git-operations'
import { gitScope } from '../../../lib/cloud/local-git-bridge'
import { generation } from '../../../lib/cloud/scope'
import { recordFetch, refreshCachedDeliveryGit, useDeliveryGit } from '../../../lib/delivery-git'
import { beginGitCheck, publishGitChecks, useGitChecks } from '../../../lib/git-checks'
import { Desk } from '../../../lib/mygo'
import { GitOps, type GitBranch as Branch, type GitHistory, type GitSnapshot } from '../../../lib/mygo-git'
import type { GitRequest } from '../../../lib/types'
import { readableError } from '../../../lib/utils'
import { deliveryIssues, deliveryNotices, displayDate, localBranchName } from '../../../lib/workspace-data'
import { useWorkspace } from '../../../lib/workspace-store'
import { gitActionLabels, gitInProgressLabels, externalAbortHint } from './git-branch-actions'
import type { GitBranchAction } from './git-branch-actions'
import { gitCommitGroups, resolveMergeTarget, resolveUpstreamBranch } from './git-panel-groups'

export function useGitPanel(request: GitRequest, onClose: () => void) {
  const { directoryId, delivery, resume } = request
  const projectId=request.projectId??delivery?.projectId
  const projectDefaultBase = useWorkspace(state =>
    state.data?.projects.find(project => (projectId===undefined||project.id===projectId) && project.directories.some(dir => dir.id === directoryId))?.defaultBaseBranch ?? '')
  const base = delivery?.baseBranch || projectDefaultBase
  const [refresh, setRefresh] = useState(0)
  const [fetching,setFetching]=useState(false)
  const fetchError = useDeliveryGit(state => state.fetchErrors[directoryId])
  const [data, setData] = useState<{ refresh: number, snapshot?: GitSnapshot, review?:Review, error?: string }>()
  const [chosenRef, selectBranch] = useState(resume?.branchRef)
  const [branchData, setBranchData] = useState<{ ref: string, refresh: number, history?: GitHistory, error?: string }>()
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')
  const [pending, setPending] = useState<GitBranchAction['kind']>()
  const [merge, setMerge] = useState<{ source: Branch, target: string, review?:Review }>()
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
  const operationsDisabled = checking || fetching || !data?.review || Boolean(pending || data?.error)
  const review = data?.review
  const abortReview = !operationsDisabled && review && review.generation === generation() &&
    review.target.path === request.path && review.target.directoryId === directoryId &&
    review.snapshot.abortAllowed && review.snapshot.inProgressOp === status?.inProgressOp &&
    latest?.order === requested.current ? review : undefined

  const bound = localBranchName(delivery?.branch ?? '')
  const boundBranch = bound ? snapshot?.branches.find(item => !item.remote && item.name === bound) : undefined
  const boundRef = boundBranch?.ref
  const currentRef = snapshot?.branch ? `refs/heads/${snapshot.branch}` : ''
  const mergeTarget = resolveMergeTarget(snapshot, delivery?.baseBranch ?? '', projectDefaultBase)
  const upstreamBranch = resolveUpstreamBranch(snapshot)
  const selectedRef = chosenRef === '' || snapshot?.branches.some(item => item.ref === chosenRef)
    ? chosenRef ?? '' : boundRef || ''
  const branch = snapshot?.branches.find(item => item.ref === selectedRef && item.ref !== currentRef)
  const branchLabel = branch?.name || snapshot?.branch || (snapshot?.head ? t('分离 HEAD') : t('未产生提交'))
  const history = branchData?.ref === branch?.ref ? branchData : undefined
  const loading = checking || Boolean(branch && history?.refresh !== refresh)

  const issues = delivery ? deliveryIssues(delivery, status) : status?.issue ? [displayError(status.issue)] : []
  if (!delivery && status?.conflicted) issues.push(t('工作区有 {0} 个冲突项', status.conflicted))
  if (status?.inProgressOp) {
    const label = gitInProgressLabels[status.inProgressOp] ?? status.inProgressOp
    const abortIssue = snapshot?.inProgressOp === status.inProgressOp ? snapshot.abortIssue : undefined
    const hint = abortReview ? t('可解决冲突后提交，或中止合并。') : abortIssue ? displayError(abortIssue) : externalAbortHint
    issues.push(t('当前正在进行{0}。{1}', label, hint))
  }
  const missingBound = Boolean(bound && snapshot && !snapshot.issue && !snapshot.branchesIssue && !boundRef && bound !== snapshot.branch)
  const notices = (delivery ? deliveryNotices(delivery, status) : [])
    .filter(item => !(missingBound && item.startsWith(t('本地检出 ')) && item.includes(t('需求绑定 '))))
  if (missingBound) {
    issues.push(t('本地尚未创建需求分支 {0}（当前检出 {1}）', bound, snapshot?.branch || t('分离 HEAD')))
  }
  const groups = gitCommitGroups({ snapshot, base: snapshot?.issue ? '' : base, branch, history, boundRef, branchLabel })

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
    const epoch = generation()
    void reviewGit({directoryId,projectId,path:request.path},base,delivery || request.requirementId ? {
      requirementId:request.requirementId??0,group:delivery?.group??'',branch:delivery?.branch??'',target:delivery?.pushTarget??'',
    } : undefined).then(review => {
      const value=review.snapshot
      if (!ignore) {
        publishGitChecks(order, [value])
        setData({ refresh, snapshot: value, review })
      }
    }).catch(async error => {
      if (ignore || epoch !== generation()) return
      // Native inspection can return branch/history evidence even when no write ticket is safe.
      const snapshot = projectId ? await GitOps.inspectGit(gitScope(), projectId, directoryId, request.path)
        .catch(() => undefined) : undefined
      if (ignore || epoch !== generation()) return
      if (snapshot?.issue && (snapshot.head || snapshot.branches.length)) {
        publishGitChecks(order, [snapshot])
        setData({ refresh, snapshot })
      } else setData({ refresh, error: readableError(error) })
    })
    return () => { ignore = true }
  }, [directoryId, projectId, request.path, request.requirementId, delivery?.group, delivery?.branch, delivery?.pushTarget, base, refresh])

  useEffect(() => {
    if (latest && latest.order > requested.current && !checking) setRefresh(value => value + 1)
  }, [latest, checking])

  const ref = branch?.ref
  useEffect(() => {
    if (!ref || checking) return
    let ignore = false
    GitOps.gitHistory(directoryId, ref, base).then(value => {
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
    if (!data?.review || data.error) {setRefresh(n=>n+1); return}
    const token=generation()
    setFetching(true)
    void applyGit(data.review,'fetch').then(message=>{
      if(token===generation()) recordFetch(directoryId,message)
    }).catch(error=>{if(token===generation())setActionError(readableError(error))})
      .finally(()=>{setFetching(false); setRefresh(n=>n+1)})
  }

  function copyBranch(value: string): void {
    setActionError('')
    setNotice('')
    void Desk.copyText(value).then(() => setNotice(t('已复制 {0}', value)))
      .catch(error => setActionError(readableError(error)))
  }

  function showBranch(targetRef: string): void {
    if (targetRef === selectedRef || (!targetRef && selectedRef === currentRef)) return
    setNotice('')
    setBranchData(undefined)
    selectBranch(targetRef)
  }

  async function runBranchAction(action: GitBranchAction, target: string, upstream = '', confirmed=data?.review): Promise<void> {
    const source = action.kind === 'pull' ? undefined : action.branch
    setPending(action.kind)
    setActionError('')
    setNotice('')
    try {
      if (target!==snapshot?.branch) throw new Error(t('目标分支已变化，请重新核对'))
      await applyGit(confirmed,action.kind,source?.ref)
      if (action.kind !== 'pull') selectBranch('')
      setNotice(`${gitActionLabels[action.kind].done} ${source?.name ?? upstream}`)
      refreshCachedDeliveryGit()
      window.dispatchEvent(new CustomEvent('railmark:git-changed', { detail: directoryId }))
    } catch (error) {
      setActionError(readableError(error))
    } finally {
      setPending(undefined)
      setRefresh(value => value + 1)

    }
  }

  function requestBranchAction(action: GitBranchAction): void {
    if (!snapshot || operationsDisabled) return
    if (action.kind === 'merge') setMerge({ source: action.branch, target: snapshot.branch, review:data?.review })
    else if (action.kind === 'delete') setDeleteBranch(action.branch)
    else void runBranchAction(action, snapshot.branch, snapshot.upstream)
  }

  const footerStatus = pending ? gitActionLabels[pending].pending
    : notice || (fetching ? t('正在拉取远端…') : loading ? '' : data?.error || history?.error ? t('读取失败')
      : fetchError || (snapshot ? displayDate(snapshot.checkedAt, 'time') : ''))

  return {
    review, abortReview, base, snapshot, status, checking, loading, operationsDisabled, bound, boundBranch, boundRef,
    currentRef, selectedRef, mergeTarget, upstreamBranch, branch, branchLabel, groups, issues, notices,
    actionError, setActionError, dataError: data?.error, setNotice, pending, merge, setMerge, deleteBranch, setDeleteBranch,
    heading, historyViewport, footerStatus, refreshKey: refresh,
    bumpRefresh: () => setRefresh(value => value + 1),
    onMutated: () => {
      setRefresh(value => value + 1)
      refreshCachedDeliveryGit()
      window.dispatchEvent(new CustomEvent('railmark:git-changed', { detail: directoryId }))
    },
    resumeRequest, close, openDirectory, refreshGit, copyBranch, showBranch,
    runBranchAction, requestBranchAction,
  }
}
