import { ChevronDown, ChevronRight, FolderGit2, Plus } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useTeamStore } from '@/lib/cloud/team-store'
import { openSession, useCollabList } from '@/lib/collab/store'
import { t } from '@/lib/i18n'
import type { Requirement } from '@/lib/mygo'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { Tip } from '@/components/ui/tip'
import { DeliveryGroups } from '../delivery/delivery-groups'
import { CollabLaunch } from '../requirement/collab-launch'
import { SubIssueList } from '../requirement/subissue-list'
import { BotCharacterAvatar } from '../team/bot-character-avatar'
import styles from './pool-reader.module.scss'

export function ReaderCollab({ item, readOnly }: { item: Requirement, readOnly: boolean }) {
  const sessions = useCollabList().filter(row => row.requirementId === item.id)
  const actors = useTeamStore(s => s.actors)
  const [open, setOpen] = useState(false)
  const session = sessions.find(row => row.status !== 'completed') ?? sessions[0]
  if (!session) return null
  const ids = [...new Set(session.stages.map(s => s.actorId))]
  const bots = ids.flatMap(id => actors.find(a => a.id === id && a.kind === 'bot') ?? []).slice(0, 5)
  return <div className={styles.collab}>
    {!!bots.length && <div className={styles.bots}>
      {bots.map(bot => <Tip key={bot.id} content={bot.displayName}>
        <span>
          <BotCharacterAvatar size={20} avatar={bot.botConfig?.avatar}
            seed={{ id: bot.id, name: bot.displayName, role: bot.botRole }} />
        </span>
      </Tip>)}
    </div>}
    <div className={styles.session}>
      {readOnly || item.state === 'canceled' ?
        <Button size="xs" variant="ghost" onClick={() => openSession(session.id)}>
          <span className="truncate">{session.name}</span><ChevronRight />
        </Button> : <CollabLaunch requirement={item} secondary />}
    </div>
    {sessions.length > 1 && <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger>
        <Button size="xs" variant="ghost" className="ms-auto text-accent-soft-foreground">
          {t('{0} 个会话', sessions.length)}<ChevronDown aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(19rem,92vw)]" viewportClassName="max-h-[50dvh]">
        <PopoverTitle>{t('协作空间')}</PopoverTitle>
        {sessions.map(row => <Button size="sm" variant="ghost" key={row.id} className="w-full justify-start"
          onClick={() => { setOpen(false); openSession(row.id) }}>
          <span className="truncate">{row.name}</span>
        </Button>)}
      </PopoverContent>
    </Popover>}
  </div>
}

export function ReaderLinks({ item, readOnly, childrenItems, onOpen, onEdit, projectEditor }: {
  item: Requirement, readOnly: boolean, childrenItems: Requirement[], onOpen: (child: Requirement) => void,
  onEdit: () => void, projectEditor?: ReactNode
}) {
  const [expanded, expand] = useState(false)
  const store = useWorkspace.getState()
  const projects = [...new Map(item.projects.map(project => [project.projectId, project])).values()]
  const compact = !item.parentId && !readOnly && !childrenItems.length && !projects.length && !projectEditor
  return <div className={compact ? styles.emptyLinks : undefined}>
    {!item.parentId && (!readOnly || childrenItems.length > 0) && <div className={styles.subissueWrap}>
      <SubIssueList parentId={item.id} parentRevision={item.revision} squadId={item.squadId}
        subIssues={childrenItems} onOpen={onOpen} readOnly={readOnly} pool />
    </div>}
    {projectEditor || (!readOnly || projects.length > 0) && <section className={styles.section}>
      <div className="flex min-h-7 flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold">{t('关联项目')}</h3>
        <span className="me-auto text-xs text-muted tabular-nums">{projects.length}</span>
        {projects.length > 0 && <Button type="button" variant="ghost" size="xs" aria-expanded={expanded}
          onClick={() => expand(!expanded)}>{t('交付状态')}<ChevronDown aria-hidden className={expanded ? 'rotate-180' : ''} /></Button>}
        {!readOnly && <Button type="button" variant="ghost" size="xs" data-edit-trigger="projects" aria-label={t('编辑关联项目')} onClick={onEdit}>
          <Plus aria-hidden />{t('添加')}
        </Button>}
      </div>
      {expanded ? (
        <div className="mt-2">
          <DeliveryGroups scope="version" requirementId={item.id} requirementRevision={item.revision} editable={!readOnly}
            deliveries={item.projects} onProject={store.openProject} onGit={store.setGit} />
        </div>
      ) : projects.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {projects.map(project => <Button key={project.projectId} size="xs" variant="secondary" className="max-w-full"
            onClick={() => store.openProject(project.projectId)}>
            <FolderGit2 aria-hidden /><span className="truncate">{project.projectName}</span>
          </Button>)}
        </div>
      ) : null}
    </section>}
  </div>
}
