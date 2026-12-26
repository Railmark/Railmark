import { t } from '@/lib/i18n'
import { Popover } from '@heroui/react/popover'
import { ArrowUpRight, ChevronDown } from 'lucide-react'
import { requirementStateLabel } from '@/lib/constants'
import type { Requirement } from '@/lib/mygo'
import type { GitRequest } from '@/lib/types'
import { localBranchName } from '@/lib/workspace-data'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { StateGlyph } from '../shared/status'
import styles from './git-workspace.module.scss'

export function GitRequirements({ request, branch, onOpen }: {
  request: GitRequest
  branch: string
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
  if (!linked.length) return null

  return (
    <div className={styles.requirements}>
      {primary && (
        <Button variant="ghost" size="xs" className={styles.relatedPill} onClick={() => onOpen(primary.item)}>
          <StateGlyph state={primary.item.state} />
          <code>{primary.item.key}</code>
          <span className="truncate">{primary.item.title}</span>
          <span className="sr-only">{requirementStateLabel(primary.item.state)}</span>
          <ArrowUpRight aria-hidden className="size-3" />
        </Button>
      )}
      {linked.length > Number(!!primary) && (
        <Popover>
          <Button variant="ghost" size="xs" className={styles.moreReqPill} aria-label={t('目录关联需求，共 {0} 条', linked.length)}>
            {primary ? `+${linked.length - 1}` : t('目录需求 {0}', linked.length)}
            <ChevronDown aria-hidden className="size-3" />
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
                    </span>
                    <ArrowUpRight aria-hidden />
                  </Button>
                ))}
              </ScrollArea>
            </Popover.Dialog>
          </Popover.Content>
        </Popover>
      )}
    </div>
  )
}
