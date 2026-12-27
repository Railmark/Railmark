import type { CollabMessage } from '@/lib/collab/types'
import { ownerFor } from '@/lib/collab/delivery-records'
import { taskStatus } from '@/lib/collab/delivery-tasks'
import { useWorkspace as useWorkspaceStore } from '@/lib/workspace-store'
import { t } from '@/lib/i18n'
import { actorName, useSession } from './context'

export function DeliveryRecords({ message }: { message: CollabMessage }) {
  const view = useSession()
  const { session } = view
  const projects = useWorkspaceStore(state => state.data?.requirements.find(req => req.id === session.requirementId)?.projects)
  const record = message.delivery
  if (!record) return null
  const stage = session.stages[message.stageIndex!]
  const title = stage.slot === 'coder' ? t('研发自测报告') : stage.slot === 'tester' ? t('独立测试回执') : t('代码评审回执')
  const target = (id: number) => projects?.[id - 1]?.projectName ?? '#' + id
  return <div className="grid gap-2 wrap-anywhere">
    {stage.slot !== 'tester' && record.tasks?.map(task => <div className="grid gap-1 border-t border-default pt-2" key={task.id}>
      <strong>{task.id} · {t(taskStatus(session, task))}</strong>
      <p>{task.text}</p>
      <p>{task.tags.join(' · ')}{task.dependsOn.length > 0 && ' · ' + t('前置任务') + ' ' + task.dependsOn.join('、')}</p>
      {task.targets.map(id => <p key={id}>{target(id)} · {projects?.[id - 1] && actorName(view, ownerFor(session, projects[id - 1]))}</p>)}
    </div>)}
    {record.checks.length > 0 && <strong>{title}
      {record.reviewed !== undefined && ' · ' + t(record.reviewed ? '已通过' : '待复核')}
      {record.level && ' · ' + t('复杂度') + ' L' + record.level}
    </strong>}
    {record.checks.map(check => <div key={check.target} className="grid gap-1 border-t border-default pt-2">
      <p>{target(check.target)} · {actorName(view, check.owner)} · v{check.revision}</p>
      <p>{check.existing ? t('原分支验真') : t('交付副本')} · {check.artifact}</p>
      {check.scope && <p>{t('{0} 个文件 · {1} 个目录 · {2} 个测试文件', check.scope.files, check.scope.modules, check.scope.tests)}
        {' · +' + check.scope.added + ' / −' + check.scope.removed}
        {check.scope.sensitive && ' · ' + t('涉及敏感模块')}</p>}
      <p>{t('基准提交')} · {check.base}</p>
      <p>{t('交付摘要')} · {check.digest}</p>
      {check.diffDigest && <p>{t('差异摘要')} · {check.diffDigest}</p>}
      {record.reviewed === undefined && <p>{t(check.status === 'passed' ? '已通过' : check.status === 'failed' ? '失败' : '待人工核验')}</p>}
      {check.runs?.map((run, i) => <div key={i}>
        <p>{run.command} · {t('退出值')} {run.exitCode ?? t('未取得')}</p>
        {!!run.passed?.length && <p>{t('已通过')} · {run.passed.join('、')}</p>}
        {!!run.failed?.length && <p>{t('失败')} · {run.failed.join('、')}</p>}
      </div>)}
    </div>)}
  </div>
}
