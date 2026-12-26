'use client'

import { ScrollArea } from '../ui/scroll-area'
import { t } from '@/lib/i18n'
import { Checkbox } from '@heroui/react/checkbox'
import { Chip } from '@heroui/react/chip'
import { FolderGit2, GitBranch, Terminal } from 'lucide-react'
import type { ScannedRepoPreview } from '@/lib/mygo-tracker'
import { cn } from '@/lib/utils'
import { Button } from '../ui/button'
import { Card } from '../ui/card'
import styles from './project-editor.module.scss'

const groupLabels: Record<string, string> = {
  get frontend() { return t('前端') },
  get backend() { return t('后端') },
}

export function ProjectBatchImport({
  repos,
  selectedPaths,
  onTogglePath,
  onToggleAll,
  onUseParent,
}: {
  repos: ScannedRepoPreview[]
  selectedPaths: ReadonlySet<string>
  onTogglePath: (path: string) => void
  onToggleAll: () => void
  onUseParent: () => void
}) {
  const importable = repos.filter(repo => !repo.alreadyImported)
  const allSelected = importable.length > 0 && importable.every(repo => selectedPaths.has(repo.path))

  return (
    <Card variant="default" aria-label={t('批量扫描子仓库')} className="gap-3 border border-border/70 p-4 shadow-none">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <h3 className="text-sm font-semibold">{t('发现')} {repos.length} {t('个 Git 子仓库')}</h3>
          <p className="text-xs text-muted">{t('已自动识别技术栈分组、基准分支与校验命令，可直接勾选批量导入。')}</p>
        </div>
        <div className="flex items-center gap-1">
          {importable.length > 0 && (
            <Button type="button" size="xs" variant="ghost" onClick={onToggleAll}>
              {allSelected ? t('取消全选') : t('全选未导入')}
            </Button>
          )}
          <Button type="button" size="xs" variant="outline" onClick={onUseParent}>
            {t('仅导入父目录')}
          </Button>
        </div>
      </div>
      <ScrollArea scrollbarSize="thin" viewportProps={{ size: 0, className: styles.repoList }}>
        {repos.map(repo => {
          const checked = !repo.alreadyImported && selectedPaths.has(repo.path)
          return (
            <Checkbox key={repo.path} isSelected={checked} isDisabled={repo.alreadyImported}
              onChange={() => onTogglePath(repo.path)}
              className={cn(styles.repoItem, checked && styles.repoItemSelected)}>
              <Checkbox.Control className="mt-0.5">
                <Checkbox.Indicator />
              </Checkbox.Control>
              <Checkbox.Content className="min-w-0 flex-1 gap-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <FolderGit2 aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
                  <span className="text-sm font-medium wrap-anywhere">{repo.name}</span>
                  {repo.suggestedGroup && (
                    <Chip size="sm" variant="soft">{groupLabels[repo.suggestedGroup] ?? repo.suggestedGroup}</Chip>
                  )}
                  {repo.alreadyImported && (
                    <Chip size="sm" variant="soft" color="success"><Chip.Label>{t('已导入')}</Chip.Label></Chip>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted">
                  {(repo.branch || repo.defaultBaseBranch) && (
                    <span className="inline-flex items-center gap-1 font-mono">
                      <GitBranch aria-hidden="true" className="size-3" />
                      {repo.branch || repo.defaultBaseBranch}
                    </span>
                  )}
                  {repo.verifyCommand && (
                    <span className="inline-flex items-center gap-1 font-mono">
                      <Terminal aria-hidden="true" className="size-3" />
                      {repo.verifyCommand}
                    </span>
                  )}
                </div>
              </Checkbox.Content>
            </Checkbox>
          )
        })}
      </ScrollArea>
    </Card>
  )
}
