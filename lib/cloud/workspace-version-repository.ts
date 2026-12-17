import type { Version, VersionPlacement } from '../mygo'
import { command } from './planning-rpc'
import { commitAndLoad } from './workspace-loader'

export const saveCloudVersion = (teamId: number, version: Version) => command(teamId, { kind: 'version', version })
export const reorderCloudVersions = (teamId: number, placements: VersionPlacement[], expected?: number) =>
  commitAndLoad(teamId, { kind: 'order', placements }, expected)
export const pinCloudVersion = (teamId: number, id: number, pinned: boolean) =>
  commitAndLoad(teamId, { kind: 'pin', id, pinned })
export const updateCloudVersionHealth = (teamId: number, id: number, health: string) =>
  commitAndLoad(teamId, { kind: 'health', id, health })
export const deleteCloudVersion = (teamId: number, version: Version) =>
  commitAndLoad(teamId, { kind: 'deleteVersion', version })
