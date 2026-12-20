import { ContentSkeleton } from '../ui/content-skeleton'
import { t } from '../../lib/i18n'
import { Chip } from '@heroui/react/chip'
import { FolderGit2, GitBranch, Globe } from 'lucide-react'
import type { ProjectImportPreview } from '../../lib/mygo-tracker'
import { Card } from '../ui/card'
import { ErrorLine } from '../ui/form-parts'

export function ProjectProbeCard({
  probe,
  loading,
  error,
}: {
  probe?: ProjectImportPreview
  loading: boolean
  error: string
}) {
  if (loading) {
    return (
      <Card variant="default" className="flex-row items-center gap-2 border border-border/70 px-3.5 py-3 text-xs text-muted shadow-none">
        <ContentSkeleton rows={3} label={t('正在探测 Git 仓库信息、默认分支与校验脚本…')} />
      </Card>
    )
  }
  if (error) return <ErrorLine message={t('仓库探测失败：{0}', error)} />
  if (!probe) return null

  return (
    <Card variant="default" aria-label={t('仓库探测结果')} className="gap-2 border border-border/70 px-3.5 py-3 shadow-none">
      <div className="flex flex-wrap items-center gap-1.5">
        <Chip size="sm" variant="soft" color={probe.isGit ? 'success' : 'warning'}>
          <FolderGit2 aria-hidden="true" className="size-3 shrink-0" />
          <Chip.Label>{probe.isGit ? t('Git 仓库') : t('非 Git 目录')}</Chip.Label>
        </Chip>
        {probe.branch && (
          <Chip size="sm" variant="secondary">
            <GitBranch aria-hidden="true" className="size-3 shrink-0" />
            <Chip.Label className="font-mono">{probe.branch}</Chip.Label>
          </Chip>
        )}
        {probe.isGit && (
          <Chip size="sm" variant="soft" color={probe.dirtyCount > 0 ? 'warning' : 'default'}>
            <Chip.Label>{probe.dirtyCount < 0 ? t('工作区未检查') : probe.dirtyCount > 0 ? t('{0} 项未提交改动', probe.dirtyCount) : t('工作区干净')}</Chip.Label>
          </Chip>
        )}
        {probe.matchedDirectoryId > 0 && (
          <Chip size="sm" variant="soft" color="accent">
            <Chip.Label>{t('该目录已导入（将直接定位）')}</Chip.Label>
          </Chip>
        )}
        {probe.matchedProjectId > 0 && probe.matchedDirectoryId === 0 && (
          <Chip size="sm" variant="soft" color="accent">
            <Chip.Label>{t('将归入已有项目「{0}」', probe.matchedProjectName)}</Chip.Label>
          </Chip>
        )}
      </div>
      {probe.remote && (
        <p className="flex items-start gap-1.5 text-xs text-muted">
          <Globe aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          <span className="font-mono break-all select-text">{probe.remote}</span>
        </p>
      )}
    </Card>
  )
}
