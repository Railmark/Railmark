'use client'

import { ArrowUpRight, UserCheck } from 'lucide-react'
import { Activity, useEffect, useMemo, useState } from 'react'
import { isTeamAdminRole, useTeamStore } from '@/lib/cloud/team-store'
import { useCollabList } from '@/lib/collab/store'
import { t } from '@/lib/i18n'
import type { Requirement, Workspace } from '@/lib/mygo'
import type { GitRequest } from '@/lib/types'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { InboxPage } from '../inbox/page'
import { usePersonalMessages } from '../inbox/provider'
import { EmptyPanel } from '../shared/empty-panel'
import { ListDetailSplit, useListPane } from '../shared/list-detail-split'
import { useHasWorkspaceHeader, WorkspaceHeaderSlot } from '../shell/workspace-header-layout'
import { MyWorkCapacityPopover } from './my-work-capacity-popover'
import { buildWorkModel, type WorkTab } from './my-work-model'
import { MyWorkQueue } from './my-work-queue'
import { MyWorkStage } from './my-work-stage'
import { inboxMember } from '@/lib/inbox/model-pending'
import { useRoomData } from '../collab/rooms'
import { computeActorWorkloads } from './workload-utils'
import styles from './my-work.module.scss'

interface WorkItemsProps {
  data: Workspace
  onOpenRequirement: (item: Requirement) => void
  onOpenSquad: (id: number) => void
  onOpenTeam: () => void
  onOpenProject?: (id: number) => void
  onGit?: (request?: GitRequest) => void
}

export function MyWorkPage({ active = true, ...props }: WorkItemsProps & { active?: boolean }) {
  const hasHeader = useHasWorkspaceHeader()
  const inbox = usePersonalMessages()
  const section = useWorkspace(s => s.myWorkSection)
  const showInbox = !!inbox && section === 'inbox'
  const switcher = inbox && (
    <Tabs value={section} variant="secondary"
      onValueChange={key => key === 'inbox' ? inbox.open() : useWorkspace.getState().openMyWork()}>
      <TabsList aria-label={t('我的工作')} className="rounded-full">
        <TabsTrigger value="items" className="rounded-full text-xs">
          <span>{t('工作事项')}</span>
        </TabsTrigger>
        <TabsTrigger value="inbox" className="rounded-full text-xs">
          <span className="inline-flex items-center gap-1.5">
            {t('收件箱')}
            {inbox.counts.unread > 0 && <span className="tabular-nums">{inbox.counts.unread}</span>}
          </span>
        </TabsTrigger>
      </TabsList>
    </Tabs>
  )

  return (
    <section className={styles.pageRoot} aria-label={t('我的工作')}>
      <h1 className="sr-only">{t('我的工作')}</h1>
      {hasHeader ? <WorkspaceHeaderSlot active={active} tabs={switcher} />
        : switcher && <div className={styles.standaloneBar}>{switcher}</div>}
      <Activity mode={showInbox ? 'hidden' : 'visible'}>
        <WorkItems {...props} />
      </Activity>
      {inbox && <Activity mode={showInbox ? 'visible' : 'hidden'}>
        <InboxPage />
      </Activity>}
    </section>
  )
}

function WorkItems({ data, onOpenRequirement, onOpenSquad, onOpenTeam, onOpenProject, onGit }: WorkItemsProps) {
  const openVersion = useWorkspace(s => s.openVersion)
  const { user, teams, activeTeamId, actors, squads } = useTeamStore()
  const sessions = useCollabList()

  const [tab, setTab] = useState<WorkTab>('all')
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string>()
  const [mobileDetail, setMobileDetail] = useState(false)

  const pane = useListPane('myWork', true)
  const activeTeam = teams.find(team => team.id === activeTeamId)
  const cloud = activeTeam?.source === 'cloud'
  const isAdmin = isTeamAdminRole(activeTeam?.role)

  const myActor = inboxMember({ actors, teams, activeTeamId, user })
  const rooms = useRoomData()?.rooms

  const model = useMemo(
    () => buildWorkModel({ data, actors, myActor, sessions, rooms, cloud }),
    [data, actors, myActor, sessions, rooms, cloud],
  )

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase()
    return model.items.filter(item => {
      if (!item.tabs.includes(tab)) return false
      if (!q) return true
      return item.searchText.includes(q)
    })
  }, [model.items, tab, query])

  const selectedItem = useMemo(
    () => filteredItems.find(item => item.id === selectedId) ?? filteredItems[0],
    [filteredItems, selectedId],
  )

  useEffect(() => {
    if (selectedItem && selectedItem.id !== selectedId) {
      setSelectedId(selectedItem.id)
    } else if (!selectedItem && selectedId) {
      setSelectedId(undefined)
    }
  }, [selectedItem, selectedId])

  const workloads = useMemo(() => computeActorWorkloads(data), [data])
  const myWorkload = myActor ? workloads.get(myActor.id) : undefined
  const totalPercent = myWorkload?.percent ?? 0
  const overloaded = Boolean(myWorkload?.overloaded)
  const loadBreakdown = myWorkload?.breakdown ?? ''
  const joinedSquads = useMemo(
    () => (myActor ? squads.filter(sq => sq.actorIds.includes(myActor.id)) : []),
    [squads, myActor],
  )

  if (!myActor) {
    return (
      <div className={styles.emptyWrap}>
        <EmptyPanel
          icon={<UserCheck className="size-4" />}
          title={t('当前账号尚未绑定团队成员席位')}
          body={t('前往「团队与成员」认领占位成员或加入小团队后，即可在此集中处理交接、需求与版本排期。')}
          action={<Button type="button" size="sm" className="rounded-full" onClick={onOpenTeam}>{t('前往团队与成员')}</Button>}
        />
      </div>
    )
  }

  const filterTabs = (
    <Tabs value={tab} className="min-w-0 max-w-full" variant="secondary" onValueChange={value => setTab(value as WorkTab)}>
      <TabsList aria-label={t('事项状态')} className="rounded-full">
        <TabsTrigger value="all" className="whitespace-nowrap rounded-full text-xs">
          <span className="inline-flex items-center gap-1">{t('全部事项')}<span className="tabular-nums opacity-75">{model.counts.all}</span></span>
        </TabsTrigger>
        <TabsTrigger value="pending" className="whitespace-nowrap rounded-full text-xs">
          <span className="inline-flex items-center gap-1">{t('待我处理')}<span className="tabular-nums opacity-75">{model.counts.pending}</span></span>
        </TabsTrigger>
        <TabsTrigger value="active" className="whitespace-nowrap rounded-full text-xs">
          <span className="inline-flex items-center gap-1">{t('进行中')}<span className="tabular-nums opacity-75">{model.counts.active}</span></span>
        </TabsTrigger>
        <TabsTrigger value="following" className="whitespace-nowrap rounded-full text-xs">
          <span className="inline-flex items-center gap-1">{t('跟进验收')}<span className="tabular-nums opacity-75">{model.counts.following}</span></span>
        </TabsTrigger>
      </TabsList>
    </Tabs>
  )

  const headerActions = (
    <div className={styles.headerActions}>
      <MyWorkCapacityPopover
        data={data}
        actor={myActor}
        isAdmin={isAdmin}
        totalPercent={totalPercent}
        overloaded={overloaded}
        loadBreakdown={loadBreakdown}
        pendingCount={model.counts.pending}
        activeCount={model.counts.active}
        joinedSquads={joinedSquads}
        onOpenSquad={onOpenSquad}
      />
      <Button
        type="button"
        size="xs"
        variant="secondary"
        className="h-7 shrink-0 whitespace-nowrap rounded-full px-3 text-xs"
        onClick={() => openVersion(0)}
      >
        <span>{t('前往需求池')}</span>
        <ArrowUpRight className="size-3" aria-hidden="true" />
      </Button>
    </div>
  )

  return (
    <>
      <div className={styles.standaloneBar}>
        {filterTabs}
        {headerActions}
      </div>
      <div className={styles.splitStage}>
        <ListDetailSplit
          pane={pane}
          seamless
          mobileDetail={mobileDetail}
          list={(
            <MyWorkQueue
              pane={pane}
              items={filteredItems}
              selectedId={selectedItem?.id}
              query={query}
              hasActiveFilter={Boolean(query.trim()) || tab !== 'all'}
              onQueryChange={setQuery}
              onClearFilter={() => { setQuery(''); setTab('all') }}
              onSelect={id => { setSelectedId(id); setMobileDetail(true) }}
            />
          )}
        >
          <MyWorkStage
            pane={pane}
            mobileDetail={mobileDetail}
            item={selectedItem}
            data={data}
            actors={actors}
            latestSessionByReqId={model.latestSessionByReqId}
            onBackToList={() => setMobileDetail(false)}
            onOpenRequirement={onOpenRequirement}
            onOpenVersion={id => openVersion(id)}
            onOpenProject={onOpenProject}
            onGit={onGit}
          />
        </ListDetailSplit>
      </div>
    </>
  )
}
