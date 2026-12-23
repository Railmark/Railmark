import { t } from '@/lib/i18n'
import { useRef, useState } from 'react'
import { UNASSIGNED_DIRECTION } from '@/lib/business-lines'
import type { Requirement, Workspace } from '@/lib/mygo'
import type { GitRequest, TeamView, View } from '@/lib/types'
import { useWorkspace } from '@/lib/workspace-store'
import type { RequirementNavigation } from '../requirement/requirement-detail'
import type { WorkflowNavigation } from '../team/team-workflow-canvas'
import { useListReturn } from './use-list-return'
import type { ViewPosition } from './use-list-return'
import { emptyVersionFilters, useVersionLists } from '../version/version-list-state'

type Location =
  | { view: 'version', id: number }
  | { view: 'direction', name: string }
  | { view: 'requirement', id: number }
  | { view: 'project', id: number }
  | { view: 'dashboard' | 'my-work' | 'projects' | TeamView }

interface ReturnEntry {
  location: Location
  position: ViewPosition
  git?: GitRequest
  previous?: ReturnEntry
}

function locationKey(location: Location): string {
  if ('id' in location) return `${location.view}:${location.id}`
  if ('name' in location) return `${location.view}:${location.name}`
  return location.view === 'team-members' || location.view === 'team-staffing' ? 'team-squads' : location.view
}

function canReturn(location: Location, data: Workspace | null): boolean {
  switch (location.view) {
    case 'version': return !location.id || !!data?.versions.some(item => item.id === location.id)
    case 'project': return !!data?.projects.some(item => item.id === location.id)
    case 'requirement': return !!data?.requirements.some(item => item.id === location.id)
    default: return true
  }
}

function nextReturn(entry: ReturnEntry | undefined, data: Workspace | null): ReturnEntry | undefined {
  while (entry && !canReturn(entry.location, data)) entry = entry.previous
  return entry
}

export function useWorkspaceNavigation({ view, activeDirection, versionId, requirementId, projectId, data, enterProject }: {
  enterProject: (id?: number) => void
  view: View
  activeDirection: string
  versionId: number
  requirementId: number
  projectId: number
  data: Workspace | null
}) {
  const detailNavigation = useRef<RequirementNavigation>(null)
  const workflowNavigation = useRef<WorkflowNavigation>(null)
  const [route, setRoute] = useState<{ destination: string, entry?: ReturnEntry }>()
  const current: Location = view === 'version' ? { view, id: versionId }
    : view === 'direction' ? { view, name: activeDirection }
    : view === 'requirement' ? { view, id: requirementId }
    : view === 'project' ? { view, id: projectId } : { view }
  const location = locationKey(current)
  const entry = route?.destination === location ? route.entry : undefined
  const returnEntry = nextReturn(entry, data)
  const { viewport, capturePosition, restorePosition, rememberVersion } = useListReturn(location)
  const latestRef = useRef({ view, versionId, requirementId, projectId, current, entry })
  latestRef.current = { view, versionId, requirementId, projectId, current, entry }

  function navigate(action: () => void, destination?: View): void {
    const run = () => {
      rememberVersion()
      action()
    }
    if (detailNavigation.current) detailNavigation.current.leave(run)
    // The workflow editor asks before leaving its tab while it has unsaved changes.
    else if (workflowNavigation.current && destination !== 'team-workflow') workflowNavigation.current.leave(run)
    else run()
  }

  function recordVisit(destination: Location, triggerId?: string, git?: GitRequest): void {
    const latest = latestRef.current
    setRoute({ destination: locationKey(destination), entry: {
      location: latest.current, position: capturePosition(triggerId), git, previous: latest.entry,
    } })
  }

  function showRequirement(item: Requirement, sourceGit?: GitRequest): void {
    const latest = latestRef.current
    if (latest.view === 'requirement' && item.id === latest.requirementId) return
    navigate(() => {
      const activeView = latestRef.current.view
      const trigger = (activeView === 'project' || activeView === 'projects') ? `project-requirement-${item.id}`
        : activeView === 'version' ? `requirement-link-${sourceGit?.requirementId ?? item.id}`
        : activeView === 'dashboard' ? document.activeElement?.id || undefined
        : activeView === 'requirement' ? 'requirement-detail-title' : undefined
      recordVisit({ view: 'requirement', id: item.id }, trigger, sourceGit)
      useWorkspace.getState().openRequirement(item.id, item.versionId)
    }, 'requirement')
  }

  function showProject(id: number, triggerId?: string, sourceGit?: GitRequest): void {
    const latest = latestRef.current
    if (latest.view === 'project' && id === latest.projectId) {
      enterProject(id)
      return
    }
    navigate(() => {
      const activeView = latestRef.current.view
      const trigger = triggerId ?? (activeView === 'projects' ? `project-link-${id}`
        : sourceGit && activeView === 'version' ? `requirement-link-${sourceGit.requirementId}`
        : sourceGit && activeView === 'requirement' ? 'requirement-detail-title' : undefined)
      enterProject(id)
      if (activeView === 'project') setRoute({ destination: 'project:' + id, entry: latestRef.current.entry })
      else recordVisit({ view: 'project', id }, trigger, sourceGit)
      useWorkspace.getState().openProject(id)
    }, 'project')
  }

  function showDirection(name: string): void {
    navigate(() => {
      setRoute(undefined)
      useWorkspace.getState().openDirection(name)
    }, 'direction')
  }

  function showMatrixBoard(id: number): void {
    navigate(() => {
      const { filters, setFilters } = useVersionLists.getState()
      setFilters(id, { ...(filters[id] ?? emptyVersionFilters), viewMode: 'board' })
      recordVisit({ view: 'version', id }, 'matrix-version-link')
      useWorkspace.getState().openVersion(id)
    }, 'version')
  }

  function showVersion(id: number, newRequirementId?: number): void {
    navigate(() => {
      setRoute(undefined)
      if (newRequirementId) {
        const { setFilters, setOpen } = useVersionLists.getState()
        setFilters(id, id ? emptyVersionFilters : { ...emptyVersionFilters, groupBy: 'membership' })
        setOpen(id, newRequirementId, true)
      }
      useWorkspace.getState().openVersion(id, newRequirementId)
    }, 'version')
  }

  function showRoot(view: 'dashboard' | 'my-work' | 'projects' | TeamView): void {
    navigate(() => {
      setRoute(undefined)
      const { openDashboard, openMyWork, openProjects, openTeam } = useWorkspace.getState()
      if (view === 'dashboard') openDashboard()
      else if (view === 'my-work') openMyWork()
      else if (view === 'projects') { enterProject(); openProjects() }
      else openTeam(view)
    }, view)
  }

  function showTeam(section = useWorkspace.getState().lastTeamView, resume = true): void {
    if (resume && returnEntry?.location.view === section && section === 'team-squads') back()
    else showRoot(section)
  }

  function showTeamDetail(section: 'team-bots' | 'team-workflow', triggerId: string): void {
    navigate(() => {
      recordVisit({ view: section }, triggerId)
      useWorkspace.getState().openTeam(section)
    }, section)
  }

  function back(): void {
    const backTarget = nextReturn(entry, useWorkspace.getState().data)?.location.view
    navigate(() => {
      const store = useWorkspace.getState()
      const backEntry = nextReturn(entry, store.data)
      if (!backEntry) {
        setRoute(undefined)
        if (view === 'project') store.openProjects()
        else if (!versionId) store.openVersion(0)
        else if (store.data?.versions.some(item => item.id === versionId)) store.openVersion(versionId)
        else store.openDashboard()
        return
      }

      const target = backEntry.location
      const destination = locationKey(target)
      setRoute({ destination, entry: backEntry.previous })
      if (destination !== location) restorePosition(destination, backEntry.position)
      switch (target.view) {
        case 'dashboard':
          store.openDashboard()
          break
        case 'my-work':
          store.openMyWork()
          break
        case 'direction':
          store.openDirection(target.name)
          break
        case 'projects':
          store.openProjects()
          break
        case 'team-squads':
        case 'team-members':
        case 'team-staffing':
        case 'team-bots':
        case 'team-workflow':
          store.openTeam(target.view)
          break
        case 'version':
          store.openVersion(target.id)
          break
        case 'project':
          store.openProject(target.id)
          break
        case 'requirement': {
          const requirement = store.data?.requirements.find(item => item.id === target.id)
          if (requirement) store.openRequirement(requirement.id, requirement.versionId)
          break
        }
      }
      if (backEntry.git) store.setGit(backEntry.git)
    }, backTarget)
  }

  const target = returnEntry?.location
  const backLabel = target?.view === 'project' ? t('返回项目')
    : target?.view === 'requirement' ? view === 'requirement' ? t('返回原需求') : t('返回需求')
    : target?.view === 'dashboard' ? t('返回版本工作台')
    : target?.view === 'my-work' ? t('返回我的工作')
    : target?.view === 'direction' ? t('返回 {0}', target.name === UNASSIGNED_DIRECTION ? t('未归属业务线') : target.name)
    : target?.view === 'projects' ? t('返回本地项目')
    : target?.view === 'team-squads' ? t('返回小团队')
    : target?.view === 'team-members' ? t('返回成员')
    : target?.view === 'team-staffing' ? t('返回人员与版本')
    : target?.view === 'team-bots' ? t('返回 Bot 机器')
    : target?.view === 'team-workflow' ? t('返回编排流')
    : target?.view === 'version'
      ? !target.id ? t('返回 需求池') : t('返回 {0}', data?.versions.find(item => item.id === target.id)?.name ?? t('版本'))
      : view === 'project' && !target ? t('返回本地项目') : t('返回版本')

  return {
    fromProjects: target?.view === 'project' || target?.view === 'projects',
    fromPool: target?.view === 'version' && !target.id,
    viewport, detailNavigation, workflowNavigation, showDirection, showRequirement, showProject, showVersion, showMatrixBoard, back, backLabel,
    showProjects: () => showRoot('projects'),
    showDashboard: () => showRoot('dashboard'),
    showMyWork: () => showRoot('my-work'),
    showTeam, showTeamDetail,
  }
}
