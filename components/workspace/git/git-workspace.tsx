import { ContentSkeleton } from '@/components/ui/content-skeleton'
import { t } from '@/lib/i18n'
import { Popover } from '@heroui/react/popover'
import { ArrowUpRight, ChevronDown, Folder, FolderGit2, FolderOpen, GitBranch, RefreshCw, SlidersHorizontal } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { requirementStateLabel } from '@/lib/constants'
import type { Directory, Requirement } from '@/lib/mygo'
import { usePlatform } from '@/lib/platform'
import type { GitRequest } from '@/lib/types'
import { displayDate, localBranchName } from '@/lib/workspace-data'
import { useWorkspace } from '@/lib/workspace-store'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { EmptyPanel } from '../shared/empty-panel'
import { StateGlyph } from '../shared/status'
import { GitBranchRail } from './git-branch-rail'
import { GitWorkspaceHistory } from './git-workspace-history'
import type { useGitPanel } from './use-git-panel'
import styles from './git-workspace.module.scss'

export interface GitWorkspaceOptions {
  directories: Directory[]
  onDirectory: (id: number) => void
  onEdit: () => void
  onRequirement: (item: Requirement) => void
  onBind: () => void
}

type GitWorkspaceProps = {
  options: GitWorkspaceOptions
  request: GitRequest
  panel: ReturnType<typeof useGitPanel>
  dirtyCount: number
  renderBranches: (onSelect: (ref: string) => void) => ReactNode
  metadata: ReactNode
  actions: ReactNode
  alerts: ReactNode
}

export function GitWorkspace({ options, request, panel, dirtyCount, renderBranches, metadata, actions, alerts }: GitWorkspaceProps) {
  const [open, setOpen] = useState(false)
  const { openFolder } = usePlatform()
  const { snapshot, branch, branchLabel } = panel
  const ready = snapshot && (!snapshot.issue || !!snapshot.head || snapshot.branches.length > 0)
  const { directories, onDirectory, onEdit, onRequirement } = options
  const current = snapshot?.branch || t('分离 HEAD')
  const message = panel.footerStatus !== displayDate(snapshot?.checkedAt ?? '', 'time') ? panel.footerStatus : ''

  return (
    <div className={styles.shell}>
      <div className={styles.tools}>
        <div className={styles.contextStrip}>
          <div className={styles.stripLeft}>
            <h2 ref={panel.heading} tabIndex={-1} aria-label={t('Git 工作区，{0}', request.name)} title={request.name}
              className={styles.repoPill}>
              <FolderGit2 size={14} aria-hidden /><span className="truncate">{request.name}</span>
            </h2>
            <div className={styles.dirPill}>
              {directories.length > 1 ? (
                <Select aria-label={t('选择本地目录')} value={String(request.directoryId)}
                  onValueChange={id => onDirectory(Number(id))} disabled={!!panel.pending} className="min-w-0">
                  <SelectTrigger className={styles.selector} title={request.path}>
                    <Folder size={13} aria-hidden /><SelectValue className={styles.path}>{request.path}</SelectValue>
                  </SelectTrigger>
                  <SelectContent className={styles.directories}>
                    {directories.map(dir => (
                      <SelectItem key={dir.id} value={String(dir.id)} textValue={dir.path}>
                        <code className="text-xs wrap-anywhere">{dir.path}</code>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <>
                  <Folder size={13} aria-hidden />
                  <code title={request.path} className="truncate select-text">
                    {request.path.replace(/^\/(?:Users|home)\/[^/]+\//, '~/')}
                  </code>
                </>
              )}
            </div>
            {ready && (
              <Popover isOpen={open} onOpenChange={setOpen}>
                <Button size="xs" variant="ghost" className={styles.branchPill} aria-label={t('浏览 Git 分支，{0}', branchLabel)}>
                  <GitBranch aria-hidden /><code className="truncate">{branchLabel}</code><ChevronDown aria-hidden />
                </Button>
                <Popover.Content placement="bottom start" className={styles.popover}>
                  <Popover.Dialog aria-label={t('分支与工作区状态')} className={styles.branchDialog}>
                    {metadata}
                    <div className="min-h-0 flex-1">
                      {renderBranches(ref => { panel.showBranch(ref); setOpen(false) })}
                    </div>
                  </Popover.Dialog>
                </Popover.Content>
              </Popover>
            )}
            {ready && (
              <GitRequirements request={request} branch={branch?.name || snapshot.branch} base={panel.base} onOpen={onRequirement} />
            )}
          </div>
          <div className={styles.stripRight} role="group" aria-label={t('仓库操作')}>
            {ready && (branch ? (
              <Button size="xs" variant="outline" className="min-w-0 max-w-full rounded-full" onClick={() => panel.showBranch('')}>
                <span className="truncate">{t('返回本地检出')} {current}</span>
              </Button>
            ) : <div className={styles.extraActions}>{actions}</div>)}
            <Button size="xs" variant="ghost" className="rounded-full" aria-label={t('刷新 Git')}
              disabled={panel.loading || !!panel.pending} onClick={ready ? panel.refreshGit : panel.bumpRefresh}>
              <RefreshCw aria-hidden className={panel.loading ? 'motion-safe:animate-spin' : undefined} />
              <span>{t('刷新')}</span>
            </Button>
            <Button size="xs" variant="ghost" className="rounded-full" aria-label={t('打开目录')} tooltip={openFolder}
              onClick={panel.openDirectory}>
              <FolderOpen aria-hidden /><span>{t('打开目录')}</span>
            </Button>
            <Button size="xs" variant="ghost" className="rounded-full" aria-label={t('项目设置')} onClick={onEdit}>
              <SlidersHorizontal aria-hidden /><span>{t('项目设置')}</span>
            </Button>
          </div>
        </div>
        {message && !panel.checking && <p role="status" className="px-2 text-xs text-muted wrap-anywhere">{message}</p>}
        {ready && alerts}
      </div>

      {ready ? (
        <div className={styles.body}>
          <GitBranchRail
            directories={directories}
            activeDirectoryId={request.directoryId}
            onDirectory={onDirectory}
            snapshot={snapshot}
            selectedRef={panel.branch?.ref ?? ''}
            boundRef={panel.boundRef}
            onSelectBranch={panel.showBranch}
            disabled={!!panel.pending}
          />
          <div className={styles.historySurface}>
            <GitWorkspaceHistory key={branch?.ref ?? panel.currentRef} directoryId={request.directoryId} panel={panel}
              dirtyCount={branch ? 0 : dirtyCount} />
          </div>
        </div>
      ) : panel.checking ? (
        <div className={styles.loadingSurface}>
          <ContentSkeleton rows={10} label={t('正在读取本地 Git 状态…')} />
        </div>
      ) : (
        <div className={styles.loadingSurface}>
          <EmptyPanel variant="inline" surface="outline" className="m-3" icon={<FolderGit2 size={16} />}
            title={t('无法打开本地 Git 仓库')}
            body={snapshot?.issue || t('请检查本机目录是否可用，或返回项目目录重新绑定。')}
            action={<Button size="sm" variant="outline" className="rounded-full" onClick={options.onBind}>{t('返回项目目录')}</Button>} />
        </div>
      )}
    </div>
  )
}

function GitRequirements({ request, branch, base, onOpen }: {
  request: GitRequest
  branch: string
  base: string
  onOpen: (r: Requirement) => void
}) {
  const data = useWorkspace(s => s.data)
  const active = useWorkspace(s => s.requirementId)
  const versions = new Map(data?.versions.map(v => [v.id, v]))
  const linked = data?.requirements.flatMap(item => {
    const links = item.projects.filter(link => link.projectId === request.projectId &&
      link.directoryId === request.directoryId && link.path === request.path)
    if (!links.length) return []
    const matching = !!branch && links.some(link => localBranchName(link.branch) === branch)
    const version = versions.get(item.versionId)
    const ongoing = (!item.versionId || version?.state === 'open') && !['done', 'canceled'].includes(item.state)
    const score = Number(matching) * 4 + Number(ongoing) * 2 + Number(active === item.id)
    const branches = [...new Set(links.map(link => link.branch || t('分支待绑定')))].join('、')
    return [{ item, matching, score, version: version?.name || t('待排期'), branches }]
  }).sort((a, b) => b.score - a.score) ?? []
  const primary = linked[0]?.matching ? linked[0] : undefined
  return (
    <div className={styles.requirements}>
      {primary ? (
        <Button variant="ghost" size="xs" className={styles.relatedPill} onClick={() => onOpen(primary.item)}>
          <StateGlyph state={primary.item.state} />
          <code>{primary.item.key}</code>
          <span className="truncate">{primary.item.title}</span>
          <span className="sr-only">{requirementStateLabel(primary.item.state)}</span>
          <ArrowUpRight aria-hidden />
        </Button>
      ) : null}
      {linked.length > Number(!!primary) && (
        <Popover>
          <Button variant="ghost" size="xs" className={styles.moreReqPill} aria-label={t('目录关联需求，共 {0} 条', linked.length)}>
            {primary ? `+${linked.length - 1}` : t('目录需求 {0}', linked.length)}<ChevronDown aria-hidden />
          </Button>
          <Popover.Content className={styles.popover} placement="bottom start">
            <Popover.Dialog aria-label={t('目录关联需求')}>
              <ScrollArea scrollbarSize="thin" viewportProps={{ size: 0, className: styles.linked }}>
                <Popover.Heading className="p-2 text-xs text-muted">{t('目录关联需求')}</Popover.Heading>
                {linked.map(({ item, branches, version }) => (
                  <Button key={item.id} size="xs" variant="ghost" className="h-auto w-full justify-start rounded-xl py-2 text-start"
                    onClick={() => onOpen(item)}>
                    <span className="min-w-0 flex-1 whitespace-normal wrap-anywhere">
                      <span>{item.key} {item.title}</span>
                      <span className="mt-1 block text-muted">{version} · {requirementStateLabel(item.state)} · {branches}</span>
                    </span><ArrowUpRight aria-hidden />
                  </Button>
                ))}
              </ScrollArea>
            </Popover.Dialog>
          </Popover.Content>
        </Popover>
      )}
      {base && base !== branch && (
        <span className={styles.basePill} title={base}>
          <span className="shrink-0">{t('基准分支')}</span>
          <code className="truncate">{base}</code>
        </span>
      )}
    </div>
  )
}
