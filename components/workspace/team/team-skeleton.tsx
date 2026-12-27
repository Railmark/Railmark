'use client'

import { Skeleton } from '@heroui/react/skeleton'
import type { TeamView } from '@/lib/types'
import { usePageArchetype } from '@/lib/page-archetype'
import { useIsMobile } from '@/lib/use-mobile'
import { useHasWorkspaceHeader } from '../shell/workspace-header-layout'
import { FloatingIslandSplit } from '../shared/floating-island-tray'
import { ListDetailSplit, useListPane } from '../shared/list-detail-split'
import bots from './team-bots-studio.module.scss'
import squads from './squad-views.module.scss'
import members from './team-members.module.scss'
import roster from './member-island.module.scss'
import workflow from './workflow-canvas.module.scss'
import switcher from './workflow-switcher.module.scss'
import staffing from './staffing.module.scss'
import styles from './team-skeleton.module.scss'

const widths = [64, 47, 58, 73, 52, 69]

function Bar({ w, h = 10 }: { w: string | number, h?: number }) {
  return <Skeleton animationType="none" className={styles.bar} style={{ width: w, height: h }} />
}

function Identity({ width, size = 28 }: { width: number, size?: number }) {
  return <div className={styles.identity}>
    {size > 0 && <Bar w={size} h={size} />}
    <div><Bar w={width + '%'} h={11} /><Bar w={width * 0.72 + '%'} h={8} /></div>
  </div>
}

function SquadPane() {
  return <div className={squads.detail}>
    <div className={squads.detailHeader}><Bar w="32%" h={16} /><Bar w={76} h={24} /></div>
    <div className={squads.studioBody}>
      <div className="min-w-0 flex-1">
        <div className={squads.tonalSheet}>
          <div className={squads.sectionHead}><Bar w={90} /></div>
          <div className={squads.botGrid}>
            {widths.slice(0, 5).map(w => <div className={styles.card} key={w}><Identity width={w} size={22} /></div>)}
          </div>
          <div className="mt-4"><div className={squads.sectionHead}><Bar w={72} /></div></div>
          <div className={squads.humanPills}><Bar w={148} h={30} /><Bar w={124} h={30} /></div>
        </div>
      </div>
      <div className={squads.workflowCol}>
        <div className={styles.sheet}>
          <Bar w={104} h={14} />
          {widths.slice(0, 5).map(w => <Identity key={w} width={w} size={20} />)}
        </div>
      </div>
    </div>
  </div>
}

function BotPane() {
  return <div className={bots.detailPane}>
    <div className={bots.paneHead}>
      <Identity width={44} size={42} /><Bar w={120} h={26} />
    </div>
    <div className={bots.studioGrid}>
      <div className={bots.promptCol}>
        <div className={bots.editorSurface}>
          <div className={bots.wellTabsBar}><Bar w={110} h={24} /><Bar w={50} /></div>
          <div className="grid gap-3 pt-2">
            {[44, 91, 82, 58, 72, 86].map(w => <Bar key={w} w={w + '%'} />)}
          </div>
          <div className="mt-auto"><Bar w="80%" h={28} /></div>
        </div>
      </div>
      <div className={bots.contextRail}>
        <div className={bots.contextViewport}>
          {[38, 49, 32].map(w => <div key={w} className={styles.sheet}>
            <Bar w={w + '%'} /><Identity width={w + 22} size={22} />
          </div>)}
        </div>
      </div>
    </div>
  </div>
}

function Directory({ bot }: { bot: boolean }) {
  const header = useHasWorkspaceHeader()
  const pane = useListPane(bot ? 'bots' : 'squads', true)
  const layout = bot ? bots : squads
  return <div className={bot ? bots.studioRoot : squads.squadTheme + ' ' + squads.fullPage}>
    {bot && !header && <div className={bots.standaloneHeader}><Bar w={105} h={27} /><Bar w={80} h={27} /></div>}
    <div className={layout.splitStage}>
      <ListDetailSplit pane={pane} flush seamless mobileDetail={false} list={
        <div className={layout.listPane}>
          <div className={bot ? bots.paneHead : squads.listPaneHead}>
            <Bar w="100%" h={29} />{bot && <Bar w={86} h={29} />}{pane.desktop && <Bar w={22} h={22} />}
          </div>
          <div className={styles.section}><Bar w={62} h={9} /><Bar w={16} h={9} /></div>
          {widths.map(w => <div className={styles.entry} key={w}>
            <Identity width={w} size={bot ? 28 : 0} /><Bar w={24} h={9} />
          </div>)}
        </div>
      }>
        {bot ? <BotPane /> : <SquadPane />}
      </ListDetailSplit>
    </div>
  </div>
}

function Members() {
  return <div className={members.pageRoot}>
    <FloatingIslandSplit className={roster.split} toolbar={<>
      <Bar w={220} h={30} /><Bar w={108} h={30} /><Bar w={236} h={30} />
    </>} table={
      <div className={styles.table}>
        {[0, ...widths].map(w => <div className={styles.row} key={w}>
          {w ? <Identity width={w} /> : <Bar w="38%" />}
          {[63, 78, 72, 46, 57].map(v => <Bar key={v} w={(w ? v : 40) + '%'} />)}
        </div>)}
      </div>
    } inspector={
      <div className={styles.tray}>
        <div className={styles.entry}><Identity width={52} /><Bar w={52} h={22} /></div>
        <div className={styles.sheet}>
          <Bar w="35%" /><Bar w="86%" h={22} />
          <Bar w="29%" /><Bar w="96%" h={6} />
          <Bar w="43%" />{widths.slice(0, 3).map(w => <Identity key={w} width={w} size={0} />)}
        </div>
      </div>
    } />
  </div>
}

function Workflow() {
  const island = usePageArchetype('workflows') === 'island'
  const mobile = useIsMobile()
  return <div className={workflow.pageShell}>
    {mobile ? <>
      <Bar w="89%" h={28} />
      {widths.map(w => <div className={styles.sheet} key={w}><Identity width={w} /><Bar w="60%" h={18} /></div>)}
    </> : <>
      {island && <div className={switcher.deckWrap}><div className={switcher.deckTrack}>
        {widths.map(w => <div key={w} className={switcher.deckCard}><Identity width={w} /></div>)}
      </div></div>}
      <div className={workflow.canvasStage}>
        {!island && <div className={switcher.dirIsland}>
          <div className={switcher.dirHeader}><Bar w={82} h={14} /><Bar w={25} h={25} /></div>
          <div className={styles.sheet}>
            <Bar w="100%" h={28} />
            {widths.slice(0, 4).map(w => <Identity key={w} width={w} size={0} />)}
          </div>
        </div>}
        <div className={styles.graph}>
          {[48, 63, 57].map(w => <div className={styles.sheet} key={w}><Identity width={w} /><Bar w="72%" /></div>)}
        </div>
        <div className={switcher.toolDock}><Bar w={210} h={26} /></div>
      </div>
    </>}
  </div>
}

export function TeamSkeleton({ page }: { page: TeamView }) {
  const header = useHasWorkspaceHeader()
  const tabs = !header && page !== 'team-workflow' && page !== 'team-bots'
  return <div inert aria-hidden="true" data-skeleton-view={page} className={styles.root}>
    {tabs && <div className={styles.tabRow}><Bar w={58} /><Bar w={64} /></div>}
    {page === 'team-workflow' ? <Workflow /> : page === 'team-bots' || page === 'team-squads'
      ? <Directory bot={page === 'team-bots'} /> : <Members />}
  </div>
}

export function StaffingTableSkeleton({ standalone = false }: { standalone?: boolean }) {
  if (standalone) return <div inert aria-hidden data-skeleton-view="staffing" className={styles.root}><Members /></div>
  return <div inert aria-hidden data-skeleton-view="staffing" className="@container space-y-2.5 pt-2">
    <div className={staffing.toolbar}>
      <div className={staffing.toolbarLeft}>
        <Bar w={176} h={28} /><Bar w={128} h={28} /><Bar w={144} h={28} />
      </div>
      <div className={staffing.toolbarRight}><Bar w={98} /><Bar w={94} h={28} /></div>
    </div>
    <div className={staffing.tableCard}>
      <div className={staffing.tableHeader}>
        <Bar w={48} /><Bar w={40} /><Bar w={96} /><Bar w={60} /><Bar w={24} />
      </div>
      <div className="divide-y divide-separator">
        {widths.map(w => <div key={w} className={staffing.row}>
          <div className={staffing.rowGrid}>
            <Identity width={w} size={24} /><Bar w={w} />
            <div className={staffing.segmentBtn}><Bar w={86} /><Bar w={70} h={6} /><Bar w={32} /></div>
            <Bar w={92} h={22} /><Bar w={22} h={22} />
          </div>
        </div>)}
      </div>
    </div>
  </div>
}
