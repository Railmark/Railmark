import { readStoredCatalog, useBusinessLines } from '../business-lines'
import type { Workspace } from '../mygo'
import { useWorkspace } from '../workspace-store'

type State = { data: Workspace | null; activeDirection: string }
export function syncCatalog(next: State, prev: State) {
  if (next.data === prev.data) return
  const pins = readStoredCatalog()
  const lines = next.data?.planning?.lines ?? []
  useBusinessLines.setState({
    catalog: lines.map((line) => ({
      ...line,
      pinned: pins.some((item) => item.id === line.id && item.pinned),
    })),
  })
  const old = prev.data?.planning?.lines.find((l) => l.name === next.activeDirection)
  const renamed = lines.find((l) => l.id === old?.id)
  if (renamed && renamed.name !== next.activeDirection) useWorkspace.setState({ activeDirection: renamed.name })
}
