import { t } from '@/lib/i18n'
import type { Project } from '@/lib/mygo'
import { projectGroup } from './project-summary'
import styles from './project-detail.module.scss'

export function ProjectConventionsCard({ project }: { project: Project }) {
  const cells = [
    { label: t('默认分组'), value: project.defaultGroup && projectGroup(project.defaultGroup), plain: true },
    { label: t('基准分支'), value: project.defaultBaseBranch },
    { label: t('分支前缀'), value: project.branchPrefix },
    { label: t('校验命令'), value: project.verifyCommand },
  ]
  return (
    <dl className={styles.conventions} aria-label={t('默认交付约定')}>
      {cells.map(({ label, value, plain }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>
            {value ? <span className={plain ? '' : 'font-mono'}>{value}</span>
              : <span className="text-muted">{plain ? t('不指定') : t('未设置')}</span>}
          </dd>
        </div>
      ))}
    </dl>
  )
}
