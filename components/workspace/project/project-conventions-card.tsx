import { GitBranch, Layers, Terminal } from 'lucide-react'
import type { Project } from '../../../lib/mygo'
import { projectGroup } from './project-summary'
import styles from './project-detail.module.scss'

export function ProjectConventionsCard({ project }: { project: Project, onEdit?: () => void }) {
  const cells = [
    { label: '默认分组', value: project.defaultGroup && projectGroup(project.defaultGroup), icon: Layers },
    { label: '基准分支', value: project.defaultBaseBranch, icon: GitBranch },
    { label: '分支前缀', value: project.branchPrefix },
    { label: '校验命令', value: project.verifyCommand, icon: Terminal },
  ]
  return (
    <dl className={styles.conventions} aria-label="默认交付约定">
      {cells.map(({ label, value, icon: Icon }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>
            {Icon && <Icon aria-hidden size={13} className="text-muted" />}
            {value ? <span className={Icon === Layers ? '' : 'font-mono'}>{value}</span>
              : <span className="text-muted">{Icon === Layers ? '不指定' : '未设置'}</span>}
          </dd>
        </div>
      ))}
    </dl>
  )
}
