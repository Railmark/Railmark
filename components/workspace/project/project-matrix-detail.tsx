import { t } from '../../../lib/i18n'
import { ArrowUpRight, ChevronRight, GitBranch, Settings2 } from 'lucide-react'
import { useState } from 'react'
import type { Directory, Requirement } from '../../../lib/mygo'
import { hasBoundLocalGit } from '../../../lib/workspace-adapter'
import { localBranchName } from '../../../lib/workspace-data'
import { Button } from '../../ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select'
import { dateLabel } from '../dashboard/dashboard-data'
import { Health, IssueState, Person, useOwner } from '../dashboard/dashboard-parts'
import { IssueKeyBadge } from '../shared/issue-key-badge'
import { PriorityLabel } from '../shared/priority-picker'
import { useProjectBranch } from './project-detail-branch'
import type { MatrixProps } from './project-matrix'
import type { MatrixCell } from './project-matrix-data'
import styles from './project-matrix.module.scss'

function Branches({ item, projectId, directory, branch }: {
  item: Requirement, projectId: number, directory?: Directory, branch?: string
}) {
  const links = item.projects.filter(link => link.projectId === projectId)
  const deliveries = Map.groupBy(links, link => link.branch.trim())
  return <span className={styles.branches}>
    {Array.from(deliveries, ([name, group]) => {
      const paths = group.map(link => link.path).join('、')
      const current = branch && localBranchName(name) === branch && group.some(link => link.directoryId === directory?.id)
      return <span key={name} className="flex min-w-0 items-center gap-2">
        <span className="truncate font-mono" title={`${paths} · ${name || t('待绑定')}`}>
          <span className="sr-only">{t('交付分支')} </span>{name || t('待绑定')}
        </span>
        {current && (
          <span className="flex shrink-0 items-center gap-1 text-accent-soft-foreground"><GitBranch size={13} aria-hidden />{t('当前分支')}</span>
        )}
      </span>
    })}
  </span>
}

type Props = Pick<MatrixProps, 'project' | 'directoryId' | 'onDirectory' | 'onEdit' | 'onGit' | 'onRequirement' | 'onVersion'> & {
  cell: MatrixCell
}

export function MatrixDetail({ cell, project, directoryId, onDirectory, onEdit, onGit, onRequirement, onVersion }: Props) {
  const { version, pending } = cell
  const owner = useOwner(version)
  const { directories } = project
  const [localId, setLocalId] = useState(directoryId)
  const selectedId = onDirectory ? directoryId : localId
  const directory = directories.find(dir => dir.id === selectedId) ?? directories[0]
  const branch = useProjectBranch(project, directory)

  return <section className={styles.detail} aria-label={t('{0} · {1} 未完成需求', project.name, version.name)}>
    <header className={styles.header}>
      <h2 aria-live="polite" className={styles.selection}>
        <span className="truncate" title={project.name}>{project.name}</span>
        <ChevronRight size={15} aria-hidden className="text-muted" />
        <span className="truncate" title={version.name}>{version.name}</span>
      </h2>
      <Health version={version} />
      <Button id="matrix-version-link" size="xs" variant="ghost" className="text-accent-soft-foreground"
        onClick={() => onVersion(version.id)}>{t('查看版本看板')}<ArrowUpRight aria-hidden /></Button>
      <span className={styles.owner}>{t('版本负责人')}<Person name={owner} /></span>
      <div className={styles.actions}>
        {directories.length > 1 ? (
          <Select aria-label={t('项目目录')} className={styles.directory} value={String(directory.id)}
            onValueChange={value => (onDirectory ?? setLocalId)(Number(value))}>
            <SelectTrigger title={directory.path} className="h-7! min-h-7! w-full bg-transparent! px-2 shadow-none!">
              <SelectValue className="font-mono text-xs text-muted" />
            </SelectTrigger>
            <SelectContent align="end" className="max-w-[90vw]">
              {directories.map(dir => (
                <SelectItem key={dir.id} value={String(dir.id)} textValue={dir.path}>
                  <span className="font-mono text-xs wrap-anywhere">{dir.path}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : directory && <span title={directory.path} className={styles.directory}>{directory.path}</span>}
        {directory && directory.id > 0 && hasBoundLocalGit([directory]) ? (
          <Button size="xs" type="button" variant="secondary"
            onClick={() => onGit({ projectId: project.id, name: project.name, directoryId: directory.id, path: directory.path })}>
            <GitBranch aria-hidden />{t('查看 Git')}
          </Button>
        ) : <span className="text-muted">{t('未连接本机')}</span>}
        <Button size="xs" type="button" variant="outline" onClick={() => onEdit(project)}>
          <Settings2 aria-hidden />{t('项目设置')}
        </Button>
      </div>
    </header>
    <div className={styles.labels}>
      <h3>{t('未完成需求')} <span className="ml-1 text-foreground">{pending.length}</span></h3>
      <span>{t('优先级')}</span><span>{t('状态')}</span><span>{t('经办人')}</span><span>{t('计划日')}</span><span>{t('交付分支')}</span>
    </div>
    {pending.length === 0 && <p className="py-5 text-center text-muted">{t('当前项目在该版本中没有未完成需求')}</p>}
    {pending.map(item => (
      <button key={item.id} id={`project-requirement-${item.id}`} type="button"
        className={styles.issue} onClick={() => onRequirement(item)}>
        <span className={styles.title}>
          <IssueKeyBadge issueKey={item.key || '#' + item.id} className="truncate font-normal" />
          <span title={item.title} className="truncate">{item.title}</span>
        </span>
        <PriorityLabel priority={item.priority} />
        <IssueState item={item} />
        <Person name={item.assignee} />
        <span title={item.plannedDate}><span className="sr-only">{t('计划日')} </span>{dateLabel(item.plannedDate ?? '')}</span>
        <Branches item={item} projectId={project.id} directory={directory} branch={branch} />
        <ChevronRight className="text-muted" size={14} aria-hidden />
      </button>
    ))}
  </section>
}
