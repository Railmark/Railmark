import { t, appLocale } from './i18n'
import { localizedDateFormat } from './i18n/format'
import { useDeliveryGit } from './delivery-git'
import { listLocalDirectoriesForBinding, gitScope, readChoice } from './cloud/local-git-bridge'
import { bindingLabels, buildDirectoryIndex, resolveProject } from './cloud/git-resolution'
import { ensureCurrent, generation } from './cloud/scope'
import { isDesktopRuntime } from './cloud/runtime'
import { useTeamStore } from './cloud/team-store'
import { useWorkspace } from './workspace-store'
import { beginGitCheck, publishGitChecks } from './git-checks'
import { GitOps, type GitSnapshot } from './mygo-git'
import type { Requirement } from './mygo'
import { readableError } from './utils'
import { isCloudWorkspaceActive } from './workspace-adapter'
import { deliveryIssues, localBranchName } from './workspace-data'

export interface ReleaseFacts {
  dirtyProjects: number
  unmergedRequirements: number[]
  issueRequirements: number[]
  failures: {directoryId:number;reason:string}[]
  checks: { name: string; path: string; directoryId:number; projectId:number; requirementId:number; group:string; dirty:boolean;unmerged:number; state: 'passed' | 'risk' | 'failed' | 'unchecked'; reason: string }[]
  unfinished: number
  gitIssues: number
  unmerged: number
  doneButUndelivered: number
  gitError: string
  // 参与计算的目录里最早的一次 git fetch 时间；有目录从没拉取过时 neverFetched 为 true。
  fetchedAt: string
  neverFetched: boolean
}

// 发布前核对：Git 数字只读本地已有记录（git status 和远程跟踪分支），不访问远端。
export async function checkRelease(versionId: number, requirements: Requirement[]): Promise<ReleaseFacts> {
  requirements=requirements.filter(r=>(r.versionId===undefined||r.versionId===versionId)&&r.state!=='canceled')
  const facts: ReleaseFacts = {
    unfinished: requirements.filter((item) => item.state !== 'done' && item.state !== 'canceled').length,
    doneButUndelivered: requirements.filter(
      (item) => item.state === 'done' && item.projects.some((link) => link.state !== 'done'),
    ).length,
    checks: [], dirtyProjects:0, unmergedRequirements:[], issueRequirements:[], failures:[],
    gitIssues: 0,
    unmerged: 0,
    gitError: '',
    fetchedAt: '',
    neverFetched: false,
  }
  const token = generation(),
    order = beginGitCheck()
  const desktop = isDesktopRuntime()
  const cloud = isCloudWorkspaceActive()
  const data = useWorkspace.getState().data
  const projects = new Map(data?.projects.map((p) => [p.id, p]))
  const team = useTeamStore.getState().activeTeamId
  let index: ReturnType<typeof buildDirectoryIndex> | undefined
  if (cloud && desktop && requirements.some((r) => r.projects.some((d) => d.directoryId > 0))) {
    try {
      index = buildDirectoryIndex(await listLocalDirectoriesForBinding(true))
    } catch {
      facts.gitError = t('本机目录核对失败')
    }
  }
  const checked = new Map<number, Promise<GitSnapshot>>()
  const results = new Map<string, ReturnType<typeof GitOps.checkDelivery>>()
  const issues = new Set<number>(), dirtyProjects=new Set<number>(), unmerged=new Set<number>()
  const affected=new Set<number>(), failed=new Map<string,{directoryId:number; reason:string}>(), pending=new Set<number>()

  for (const item of requirements) {
    if (item.state === 'canceled') continue
    for (const link of item.projects) {
      ensureCurrent(token)
      const { directoryId: id, projectId, path } = link
      const project = projects.get(projectId)
      let dirty=false, unmergedCount=0
      const top=item.parentId||item.id
      const risks:string[]=[]
      const add = (state: ReleaseFacts['checks'][number]['state'], reason: string) => {
        facts.checks.push({
          name: [item.key, link.projectName, link.group].filter(Boolean).join(' · '),
          path, directoryId:id,projectId,requirementId:item.id,group:link.group,dirty,unmerged:unmergedCount,
          state,reason:[reason,...risks,dirty?t('有未提交改动'):'',unmergedCount?t('{0} 个提交未合入', unmergedCount):''].filter(Boolean).join(appLocale === 'zh-CN' ? '，' : ', '),
        })
        if(state==='failed') failed.set(JSON.stringify([id||'project-'+projectId,reason]),{directoryId:id,reason})
        if (risks.length||state==='failed') {issues.add(projectId);affected.add(top)}
      }
      if (!desktop) {
        add('unchecked', t('网页端无法访问本机仓库'))
        continue
      }
      if (!id) {
        const info = project?.gitBinding
        add(info?.issue ? 'failed' : 'unchecked', info?.issue || bindingLabels[link.bindingState ?? 'unmatched'])
        continue
      }
      if (cloud) {
        if (!index || !project) {
          add('failed', t('无法核对仓库绑定'))
          continue
        }
        const current = resolveProject(project.canonicalRemote ?? '', index, readChoice(team, projectId))
        if (
          !current.match ||
          current.match.identity !== project.gitBinding?.match?.identity ||
          current.state !== project.gitBinding?.state
        ) {
          add('unchecked', current.match ? t('绑定已变化，请刷新') : bindingLabels[current.state])
          continue
        }
      }
      const base = link.baseBranch || project?.defaultBaseBranch || ''
      try {
        if (!checked.has(id)) checked.set(id, GitOps.inspectGit(gitScope(), projectId, id, path))
        const s = await checked.get(id)!
        ensureCurrent(token)
        if (s.directoryId !== id || s.issue) {
          add('failed', s.issue ? readableError(s.issue) : t('目录不一致'))
          continue
        }
        publishGitChecks(order, [s])
        dirty=!!(s.staged||s.unstaged||s.untracked)
        if(dirty)dirtyProjects.add(projectId)
        risks.push(...deliveryIssues(link,s))
        if(s.inProgressOp)risks.push(t('正在进行 {0}', s.inProgressOp))
        if(!s.branch||!s.head)risks.push(t('未检出有效分支'))
        if(s.upstream&&!s.trackingKnown)risks.push(t('无法核实上游分支 ')+s.upstream)
        if(s.ahead||s.behind)risks.push(t('本地与上游进度不同'))
        if(!link.branch?.trim()){add('unchecked',t('需求未绑定开发分支'));continue}
        if(s.branch!==localBranchName(link.branch))risks.push(t('当前 {0}，需求绑定 {1}', s.branch, link.branch))
        if(!base){add('unchecked',t('未核对合入目标'));continue}
        const key = JSON.stringify([id, projectId, path, link.branch, base])
        if (!results.has(key)) results.set(key, GitOps.checkDelivery(gitScope(), projectId, id, path, link.branch, base))
        const delivery = await results.get(key)!
        ensureCurrent(token)
        if (!delivery.fetchedAt) facts.neverFetched = true
        else if (!facts.fetchedAt || delivery.fetchedAt < facts.fetchedAt) facts.fetchedAt = delivery.fetchedAt
        if(delivery.unmergedBase && delivery.unmergedCount>0){
          unmergedCount=delivery.unmergedCount
          unmerged.add(projectId)
          pending.add(top)
        }
        const error=delivery.issue||useDeliveryGit.getState().fetchErrors[id]
        if(error)add('failed',readableError(error))
        else if(!delivery.unmergedBase)add('unchecked',t('未核对合入目标'))
        else if(risks.length||dirty||unmergedCount)add('risk','')
        else add('passed', s.branch + ' → ' + delivery.unmergedBase + t('（本地记录）'))
      } catch (e) {
        ensureCurrent(token)
        add('failed', readableError(e))
      }
    }
  }
  facts.gitIssues = issues.size
  facts.dirtyProjects=dirtyProjects.size
  facts.unmerged=unmerged.size
  facts.unmergedRequirements=[...pending]
  facts.issueRequirements=[...affected]
  facts.failures=[...failed.values()]
  if (failed.size) facts.gitError = t('{0} 项检查失败（按目录和原因合并）', failed.size)
  return facts
}

export function needsReleaseConfirm(facts: ReleaseFacts): boolean {
  return Boolean(
    facts.checks.some((check) => check.state !== 'passed') ||
    facts.unfinished ||
    facts.gitIssues ||
    facts.unmerged ||
    facts.doneButUndelivered ||
    facts.gitError,
  )
}

const clock = localizedDateFormat({ hour: '2-digit', minute: '2-digit', hour12: false })
const dayClock = localizedDateFormat({
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

export function fetchedAtLabel(facts: ReleaseFacts): string {
  if (!facts.fetchedAt) return t('按本地记录核对（尚未同步过远端）')
  const date = new Date(facts.fetchedAt)
  const today = date.toDateString() === new Date().toDateString()
  const time = (today ? clock : dayClock)(date)
  return t('上次同步：{0}{1}', time, facts.neverFetched ? t('（部分目录未同步）') : '')
}
