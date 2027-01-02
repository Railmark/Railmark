import { t } from '@/lib/i18n'
import { ArrowUpRight, ChevronRight, GitBranch, Settings2 } from 'lucide-react'
import { useState } from 'react'
import type { Directory, Requirement } from '@/lib/mygo'
import { hasBoundLocalGit } from '@/lib/workspace-adapter'
import { localBranchName } from '@/lib/workspace-data'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { OverflowTip, Tip } from '@/components/ui/tip'
import { dateLabel } from '../dashboard/dashboard-data'
import { Health, IssueState, Person, useOwner } from '../dashboard/dashboard-parts'
import { FloatingInspectorTray } from '../shared/floating-island-tray'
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
  return (
    <span className={styles.branches}>
      {Array.from(deliveries, ([name, group]) => {
        const paths = group.map(link => link.path).join('、')
        const current = branch && localBranchName(name) === branch && group.some(link => link.directoryId === directory?.id)
        return (
          <span key={name} className="flex min-w-0 items-center gap-1.5">
            <Tip content={`${paths} · ${name || t('待绑定')}`}>
              <span className="truncate font-mono">
                <span className="sr-only">{t('交付分支')} </span>{name || t('待绑定')}
              </span>
            </Tip>
            {current && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-accent/12 px-1.5 py-0.5 text-[11px] font-medium text-accent-soft-foreground">
                <GitBranch size={11} aria-hidden />{t('当前分支')}
              </span>
            )}
          </span>
        )
      })}
    </span>
  )
}

type Props = Pick<MatrixProps, 'project' | 'directoryId' | 'onDirectory' | 'onEdit' | 'onGit' | 'onRequirement' | 'onVersion'> & {
  cell: MatrixCell
}

export function MatrixDetail({ cell, project, directoryId, onDirectory, onEdit, onGit, onRequirement, onVersion }: Props) {
  const { version, done, total, pending } = cell
  const owner = useOwner(version)
  const { directories } = project
  const [localId, setLocalId] = useState(directoryId)
  const selectedId = onDirectory ? directoryId : localId
  const directory = directories.find(dir => dir.id === selectedId) ?? directories[0]
  const branch = useProjectBranch(project, directory)

  return (
    <FloatingInspectorTray
      ariaLabel={t('{0} · {1} 未完成需求', project.name, version.name)}
      flush
      header={(
        <div className={styles.inspHead}>
          <h2 aria-live="polite" className={styles.selection}>
            <OverflowTip className="truncate">{project.name}</OverflowTip>
            <ChevronRight size={14} aria-hidden className="shrink-0 text-muted" />
            <OverflowTip className="truncate">{version.name}</OverflowTip>
          </h2>
          <Health version={version} />
        </div>
      )}
      footer={(
        <>
          <span className="text-xs text-muted tabular-nums">
            {t('已完成')} {done} / {total}
          </span>
          <span className="text-xs text-muted inline-flex items-center gap-1.5">
            {t('版本负责人')}<Person name={owner} />
          </span>
        </>
      )}
    >
      <div className={styles.inspBody}>
        <div className={styles.inspTop}>
          <div className={styles.actions}>
            <Button id="matrix-version-link" size="xs" className="rounded-full" onClick={() => onVersion(version.id)}>
              {t('查看版本看板')}<ArrowUpRight aria-hidden />
            </Button>
            {directory && directory.id > 0 && hasBoundLocalGit([directory]) ? (
              <Button size="xs" type="button" variant="outline" className="rounded-full"
                onClick={() => onGit({ projectId: project.id, name: project.name, directoryId: directory.id, path: directory.path })}>
                <GitBranch aria-hidden />{t('查看 Git')}
              </Button>
            ) : <span className="text-xs text-muted">{t('未连接本机')}</span>}
            <Button size="xs" type="button" variant="ghost" className="rounded-full" onClick={() => onEdit(project)}>
              <Settings2 aria-hidden />{t('项目设置')}
            </Button>
          </div>

          {directories.length > 1 ? (
            <Select aria-label={t('项目目录')} className="w-full" value={String(directory.id)}
              onValueChange={value => (onDirectory ?? setLocalId)(Number(value))}>
              <SelectTrigger title={directory.path} className={styles.dirSelect}>
                <SelectValue className="truncate font-mono text-xs text-muted" />
              </SelectTrigger>
              <SelectContent align="end" className="max-w-[90vw]">
                {directories.map(dir => (
                  <SelectItem key={dir.id} value={String(dir.id)} textValue={dir.path}>
                    <span className="font-mono text-xs wrap-anywhere">{dir.path}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : directory && (
            <OverflowTip as="div" className={styles.dirPill} text={directory.path}>
              {directory.path.replace(/^\/(?:Users|home)\/[^/]+/, '~')}
            </OverflowTip>
          )}
        </div>

        <div className={styles.reqSec}>
          <div className={styles.reqHead}>
            <h3>{t('未完成需求')}</h3>
            <span className="font-mono text-xs text-foreground">{pending.length}</span>
          </div>
          {pending.length === 0 ? (
            <p className="py-5 text-center text-xs text-muted">{t('当前项目在该版本中没有未完成需求')}</p>
          ) : (
            <div className={styles.reqList}>
              {pending.map(item => (
                <button key={item.id} id={`project-requirement-${item.id}`} type="button"
                  className={styles.issue} onClick={() => onRequirement(item)}>
                  <div className={styles.issueTop}>
                    <IssueKeyBadge issueKey={item.key || '#' + item.id} className="shrink-0 font-normal" />
                    <OverflowTip className="min-w-0 flex-1 truncate font-medium">{item.title}</OverflowTip>
                    <ChevronRight className="shrink-0 text-muted" size={13} aria-hidden />
                  </div>
                  <div className={styles.issueMeta}>
                    <PriorityLabel priority={item.priority} />
                    <IssueState item={item} />
                    <Person name={item.assignee} />
                    <Tip content={item.plannedDate} disabled={!item.plannedDate}>
                      <span className="ms-auto font-mono text-muted">
                        <span className="sr-only">{t('计划日')} </span>{dateLabel(item.plannedDate ?? '')}
                      </span>
                    </Tip>
                  </div>
                  <Branches item={item} projectId={project.id} directory={directory} branch={branch} />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </FloatingInspectorTray>
  )
}
