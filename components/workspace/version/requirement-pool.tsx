'use client'

import type { Requirement, Workspace } from '../../../lib/mygo'
import { useWorkspace } from '../../../lib/workspace-store'
import { VersionView } from './version-view'

export function RequirementPool({ data, onCreate, onOpen }: {
  data: Workspace
  onCreate: (direction?: string, versionId?: number, squadId?: number) => void
  onOpen: (requirement: Requirement) => void
}) {
  const { openProject, setGit, openDirection, newRequirementId } = useWorkspace()
  return (
    <VersionView pool={data} requirements={data.requirements} projects={data.projects}
      newRequirementId={newRequirementId} onCreate={onCreate} onOpen={onOpen}
      onDirection={openDirection} onProject={openProject} onGit={setGit} />
  )
}
