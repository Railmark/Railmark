'use client'

import { Chip } from '@heroui/react/chip'
import { Link2, Unlink } from 'lucide-react'
import { useEffect, useState } from 'react'
import {
  clearManualCloudBinding, getManualCloudBinding, listLocalDirectoriesForBinding,
  setManualCloudBinding, type LocalDirectoryOption,
} from '../../../lib/cloud/local-git-bridge'
import { useTeamStore } from '../../../lib/cloud/team-store'
import type { Project } from '../../../lib/mygo'
import { useWorkspace } from '../../../lib/workspace-store'
import { Button } from '../../ui/button'
import { Card } from '../../ui/card'
import { OptionSelect } from '../../ui/option-select'

export function CloudLocalBindCard({ project }: { project: Project }) {
  const activeTeamId = useTeamStore(state => state.activeTeamId)
  const reload = useWorkspace(state => state.reload)
  const [options, setOptions] = useState<LocalDirectoryOption[]>([])
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)

  const currentDir = project.directories[0]
  const boundId = currentDir?.id ?? 0
  const manualId = getManualCloudBinding(activeTeamId, project.id)

  useEffect(() => {
    let active = true
    void listLocalDirectoriesForBinding().then(list => {
      if (active) {
        setOptions(list)
        setLoaded(true)
      }
    })
    return () => { active = false }
  }, [])

  async function applyBinding(directoryId: number): Promise<void> {
    if (busy) return
    setBusy(true)
    try {
      if (directoryId > 0) setManualCloudBinding(activeTeamId, project.id, directoryId)
      else clearManualCloudBinding(activeTeamId, project.id)
      await reload()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card variant="secondary" className="gap-2.5 rounded-xl border border-border px-3.5 py-3 shadow-none">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-xs">
          <Link2 aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
          <span className="font-medium text-foreground">桌面本机仓库桥接</span>
          <Chip size="sm" variant="soft" color={boundId > 0 ? 'success' : 'default'}>
            <Chip.Label className="text-[11px]">
              {boundId > 0 ? (manualId > 0 ? '手动指定目录' : 'Remote 自动匹配') : '未匹配本机目录'}
            </Chip.Label>
          </Chip>
        </div>
        {manualId > 0 && (
          <Button type="button" size="xs" variant="ghost" disabled={busy}
            className="text-muted hover:text-foreground" onClick={() => void applyBinding(0)}>
            <Unlink aria-hidden="true" className="size-3" />
            恢复自动匹配
          </Button>
        )}
      </div>

      {loaded && options.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <OptionSelect
            label="选择本机已导入目录"
            className="min-w-52 flex-1 [&_.select__trigger]:h-8 [&_.select__trigger]:min-h-8 [&_.select__trigger]:text-xs"
            value={String(boundId)}
            disabled={busy}
            onChange={value => void applyBinding(Number(value))}
            options={[
              { value: '0', label: '不绑定本机目录（仅云端展示）' },
              ...options.map(opt => ({
                value: String(opt.directory.id),
                label: `${opt.projectName} · ${opt.directory.path}`,
              })),
            ]}
          />
        </div>
      ) : loaded ? (
        <p className="text-xs text-muted">
          尚未在本机工作台导入本地 Git 目录，切换回「个人研发空间」导入后即可在此按 Remote 自动或手动桥接。
        </p>
      ) : null}
    </Card>
  )
}
