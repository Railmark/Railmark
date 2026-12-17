import { useWorkspace } from '../workspace-store'
import type { Command } from './types'

export async function plan(command: Command, expectedRevision = useWorkspace.getState().data?.planning?.revision ?? 0) {
  await useWorkspace.getState().plan(command, expectedRevision)
}
