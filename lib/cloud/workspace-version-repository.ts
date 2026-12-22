import type { Version } from '../mygo'
import { command } from './planning-rpc'
import { commitAndLoad } from './workspace-loader'

export const saveCloudVersion = (teamId: number, version: Version, key?: string) =>
  command(teamId, { kind: 'version', version }, undefined, key)
export const pinCloudVersion = (teamId: number, id: number, pinned: boolean, revision: number) =>
  commitAndLoad(teamId, { kind: 'pin', id, pinned, revision })
export const updateCloudVersionHealth = (teamId: number, id: number, health: string, revision: number) =>
  commitAndLoad(teamId, { kind: 'health', id, health, revision })
export const deleteCloudVersion = (teamId: number, version: Version) =>
  commitAndLoad(teamId, { kind: 'deleteVersion', version })
