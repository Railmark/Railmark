import { t } from '@/lib/i18n'
import { Label } from '@heroui/react/label'
import { ListBox } from '@heroui/react/list-box'
import { FolderGit2, GitBranch, Terminal } from 'lucide-react'
import { useGitChecks } from '@/lib/git-checks'
import type { Project } from '@/lib/mygo'
import { OverflowTip, Tip } from '@/components/ui/tip'
import styles from './project-library.module.scss'

export function ProjectRow({ project, count, current }: { project: Project, count: number, current: boolean }) {
  const configured = !!project.verifyCommand.trim()
  const { name, id, directories } = project
  const firstDir = directories[0]
  const status = useGitChecks(s => firstDir ? s.checks[firstDir.id]?.status : undefined)
  const dirty = status ? status.staged + status.unstaged + status.untracked + status.conflicted : 0
  const branch = status?.branch || project.gitBinding?.match?.branch || ''
  // Keep clean repositories quiet: only surface warnings or offline states.
  const gitPill = status?.issue || project.gitBinding?.state === 'stale'
    ? { label: t('目录离线'), tone: 'danger' as const }
    : dirty > 0
      ? { label: t('{0} 项变更', dirty), tone: 'warning' as const }
      : undefined

  return (
    <ListBox.Item id={id} textValue={name} data-current={current} className={styles.row}>
      <FolderGit2 aria-hidden size={15} />
      <span id={`project-link-${id}`} className={styles.repository}>
        <span className={styles.rowTop}>
          <Label className="min-w-0 flex-1"><OverflowTip className="block truncate">{name}</OverflowTip></Label>
          {gitPill && (
            <span className={styles.rowStatus} data-tone={gitPill.tone}>{gitPill.label}</span>
          )}
        </span>
        <span className={styles.rowMeta}>
          {branch ? (
            <span className={styles.rowBranch}>
              <GitBranch aria-hidden size={11} className="shrink-0" />
              <OverflowTip className="truncate">{branch}</OverflowTip>
            </span>
          ) : (
            <span className="truncate">{directories.length ? t('{0} 个目录', directories.length) : t('未绑定目录')}</span>
          )}
          <span aria-hidden className="shrink-0">·</span>
          <span className="shrink-0 whitespace-nowrap">
            {count ? t('{0} 个进行中版本', count) : t('暂无进行中版本')}
          </span>
        </span>
      </span>
      {!configured && (
        <Tip content={t('未配置校验命令')}>
          <span className="inline-flex shrink-0 items-center text-muted" aria-label={t('未配置校验命令')}>
            <Terminal size={12} aria-hidden />
          </span>
        </Tip>
      )}
    </ListBox.Item>
  )
}
