'use client'

import { useEffect, useState } from 'react'
import { useTeamStore } from '@/lib/cloud/team-store'
import { t } from '@/lib/i18n'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { TabStage } from '@/components/ui/view-transition'
import board from '../dashboard/dashboard.module.scss'
import { useHasWorkspaceHeader, WorkspaceHeaderSlot } from '../shell/workspace-header-layout'
import { TeamMembersPage } from './team-members-panel'
import { TeamSquadsPage } from './team-squads-panel'
import styles from './team-organization.module.scss'

export type OrganizationSection = 'team-squads' | 'team-members' | 'team-staffing'
type ActiveOrganizationSection = 'team-squads' | 'team-members'

function parseSection(key: string): ActiveOrganizationSection {
  if (key === 'team-members' || key === 'team-staffing') return 'team-members'
  return 'team-squads'
}

export function TeamOrganization({ section, squadTarget, onSectionChange, onOpenWorkflow, onOpenBots }: {
  section: OrganizationSection
  squadTarget?: { id?: number, visit: number }
  onSectionChange: (section: OrganizationSection) => void
  onOpenWorkflow: (id: number, triggerId: string) => void
  onOpenBots: (triggerId: string, botId?: number) => void
}) {
  const teamId = useTeamStore(state => state.activeTeamId)
  const hasHeader = useHasWorkspaceHeader()
  const activeSection = parseSection(section)
  const [memberTarget, setMemberTarget] = useState<{ id?: number, visit: number }>()

  useEffect(() => {
    if (section === 'team-staffing') onSectionChange('team-members')
  }, [section, onSectionChange])

  function handleOpenMember(memberId: number) {
    setMemberTarget(prev => ({ id: memberId, visit: (prev?.visit ?? 0) + 1 }))
    onSectionChange('team-members')
  }

  const tabsList = (
    <TabsList aria-label={t('团队与成员')} className={hasHeader ? board.tabs : `${board.tabs} ${styles.navigation}`}>
      <TabsTrigger value="team-squads" className={board.tab}><span className={board.tabLabel}>{t('小团队')}</span></TabsTrigger>
      <TabsTrigger value="team-members" className={board.tab}><span className={board.tabLabel}>{t('成员名册')}</span></TabsTrigger>
    </TabsList>
  )

  if (hasHeader) {
    return (
      <section className={`${board.workspace} ${styles.fullHeight}`} aria-labelledby="team-organization-title">
        <h1 id="team-organization-title" data-detail-heading tabIndex={-1} className="sr-only">{t('团队与成员')}</h1>
        <WorkspaceHeaderSlot tabs={
          <Tabs value={activeSection} variant="secondary" onValueChange={key => onSectionChange(parseSection(String(key)))}>
            {tabsList}
          </Tabs>
        } />
        <div key={`squads:${teamId}`} role="tabpanel" hidden={activeSection !== 'team-squads'} className={styles.fullTabPanel}>
          <TabStage tabKey={activeSection === 'team-squads' ? `squads:${teamId}:on` : 'squads:off'} className="flex min-h-0 flex-1 flex-col">
            <TeamSquadsPage key={squadTarget?.visit} embedded active={activeSection === 'team-squads'} initialSquadId={squadTarget?.id}
              onOpenWorkflow={onOpenWorkflow} onOpenBots={onOpenBots} onOpenMember={handleOpenMember} />
          </TabStage>
        </div>
        <div key={`members:${teamId}`} role="tabpanel" hidden={activeSection !== 'team-members'} className={styles.fullTabPanel}>
          <TabStage tabKey={activeSection === 'team-members' ? `members:${teamId}:on` : 'members:off'} className="flex min-h-0 flex-1 flex-col">
            <TeamMembersPage embedded active={activeSection === 'team-members'} memberTarget={memberTarget} />
          </TabStage>
        </div>
      </section>
    )
  }

  return (
    <section className={`${board.workspace} ${styles.fullHeight}`} aria-labelledby="team-organization-title">
      <h1 id="team-organization-title" data-detail-heading tabIndex={-1} className="sr-only">{t('团队与成员')}</h1>
      <Tabs value={activeSection} variant="secondary" className={styles.frame} onValueChange={key => onSectionChange(parseSection(String(key)))}>
        {tabsList}
        <TabsContent key={`squads:${teamId}`} value="team-squads" shouldForceMount className={styles.panel}>
          <TabStage tabKey={activeSection === 'team-squads' ? `squads:${teamId}:on` : 'squads:off'} className="flex min-h-0 flex-1 flex-col">
            <TeamSquadsPage key={squadTarget?.visit} embedded initialSquadId={squadTarget?.id}
              onOpenWorkflow={onOpenWorkflow} onOpenBots={onOpenBots} onOpenMember={handleOpenMember} />
          </TabStage>
        </TabsContent>
        <TabsContent key={`members:${teamId}`} value="team-members" shouldForceMount className={styles.panel}>
          <TabStage tabKey={activeSection === 'team-members' ? `members:${teamId}:on` : 'members:off'} className="flex min-h-0 flex-1 flex-col">
            <TeamMembersPage embedded memberTarget={memberTarget} />
          </TabStage>
        </TabsContent>
      </Tabs>
    </section>
  )
}
