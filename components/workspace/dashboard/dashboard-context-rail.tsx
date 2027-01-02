import { t } from '@/lib/i18n'
import { Bot, ChevronRight, FolderGit2, GitFork, Layers, Users, Workflow } from 'lucide-react'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { Project } from '@/lib/mygo'
import type { TeamView } from '@/lib/types'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { OverflowTip } from '@/components/ui/tip'
import { Direction, Meter } from './dashboard-parts'
import { type Row } from './dashboard-data'
import styles from './dashboard-stream.module.scss'

export function DashboardContextRail({ groups, projects, rows, choose, onProject, onProjects, onPickProject, onTeamSection }: {
  groups: Map<string, Row[]>, projects: Project[], rows: Row[], choose: (name: string) => void,
  onProject: (id: number) => void, onProjects: () => void, onPickProject?: () => void, onTeamSection?: (section: TeamView) => void
}) {
  const { squads, actors, workflows } = useTeamStore()
  const counts = new Map<number, number>()
  for (const row of rows) {
    for (const id of row.projects.keys()) counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  const ordered = [...projects].sort((a, b) => Number(counts.has(b.id)) - Number(counts.has(a.id)))
  const collab = [
    [Users, t('小团队'), squads.length, 'team-squads'],
    [Bot, t('可用 Bot'), actors.filter(a => a.kind === 'bot' && a.enabled).length, 'team-bots'],
    [Workflow, t('编排流'), workflows.length, 'team-workflow'],
  ] as const
  return <Card role="complementary" className={styles.rail} aria-label={t('业务线进度与项目协作')}>
    <section>
      <h3><Layers size={15} />{t('业务线进度')}</h3>
      {!groups.size && <p>{t('当前范围暂无业务需求')}</p>}
      {[...groups].map(([name, group]) => {
        const done = group.reduce((n, r) => n + r.done, 0)
        const total = group.reduce((n, r) => n + r.total, 0)
        return <button key={name} type="button" className={styles.groupProgress} onClick={() => choose(name)}>
          <span className="flex w-full items-center justify-between gap-1"><Direction name={name} />
            <span className="shrink-0 whitespace-nowrap font-mono">{done} / {total}</span></span>
          <Meter done={done} total={total} />
        </button>
      })}
    </section>
    <section>
      <h3><FolderGit2 size={15} />{t('本地项目')} {projects.length}<span className="flex-1" />
        <Button size="xs" variant="ghost" onClick={onProjects}>{t('查看全部')}<ChevronRight /></Button>
      </h3>
      {ordered.slice(0, 5).map(p => <button type="button" key={p.id} onClick={() => onProject(p.id)}>
        <FolderGit2 size={14} /><OverflowTip as="span" className="flex-1" text={p.name} />
        <span className="shrink-0 text-muted">{t('{0} 个版本', counts.get(p.id) ?? 0)}</span><ChevronRight size={12} />
      </button>)}
      {!ordered.length && <Button size="xs" variant="outline" onClick={onPickProject ?? onProjects}>{t('导入项目目录')}</Button>}
    </section>
    {onTeamSection && <section>
      <h3><Workflow size={15} />{t('AI 协作编排')}</h3>
      {collab.map(([Icon, label, count, target]) => <button type="button" key={target} onClick={() => onTeamSection(target)}>
        <Icon size={14} /><span className="flex-1">{label}</span>{count}<ChevronRight size={12} />
      </button>)}
      {workflows[0] && <button type="button" onClick={() => onTeamSection('team-workflow')}>
        <GitFork size={14} /><OverflowTip as="span" className="text-muted" text={workflows[0].name} />
      </button>}
    </section>}
  </Card>
}
