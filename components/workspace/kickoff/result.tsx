import { CircleCheck, CircleAlert, Clock3 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { label as l } from '@/lib/kickoff/draft'
import { publishCopy } from '@/lib/kickoff/arrangement'
import { openSession } from '@/lib/collab/store'
import { BusinessFlow } from './business'
import type { Props, WizardState } from './use-wizard'
import styles from './assistant.module.scss'

export function Result({ w, onOpen }: { w: WizardState; onOpen: Props['onOpen'] }) {
  const { d, result, team, issue, openIssue, close, busy, reconcile, review, advance } = w
  if (!result)
    return (
      <div className={styles.scroll}>
        <p>{l('开工结果待核实，请核对原请求。', 'Check the original request before proceeding.')}</p>
        <Button type="button" isPending={busy} onClick={reconcile}>
          {l('核对原请求', 'Check original request')}
        </Button>
      </div>
    )
  const titles = {
    manual: l('已交给负责人', 'Assigned for manual work'),
    pending: l('启动待核实', 'Awaiting confirmation'),
    started: l('Bot 已启动', 'Bot started'),
    waiting: l('等待人工处理', 'Waiting for a person'),
    failed: l('执行未启动或失败', 'Not started or failed'),
  }
  const Icon =
    result.status === 'failed' ? CircleAlert : result.status === 'pending' || result.status === 'waiting' ? Clock3 : CircleCheck
  return (
    <div className={styles.scroll}>
      <div role="status" className={styles.outcome}>
        <h3>
          <Icon aria-hidden />
          {titles[result.status]}
        </h3>
        {result.reason && <p>{result.reason}</p>}
      </div>
      <div className={styles.source}>
        <strong>{d.title}</strong>
        <p>
          {l('负责人', 'Owner')} · {w.humans.find((a) => a.id === d.owner)?.displayName || '—'}
        </p>
        {d.arrangement && (
          <p>
            {l('交付流程', 'Workflow')} · {d.arrangement.flow.name}
          </p>
        )}
        {d.savedId && (
          <p>
            {l('需求编号', 'Issue')} · #{d.savedId}
          </p>
        )}
      </div>
      <div className={styles.resultLinks}>
        {!!result.id && (issue || d.savedId) && (
          <Button type="button" variant="outline" size="sm" onClick={openIssue}>
            {l('查看需求', 'Open issue')}
          </Button>
        )}
        {!!result.session && (
          <Button
            type="button"
            size="sm"
            onClick={() => {
              if (!issue && d.savedId && onOpen) openIssue()
              else close()
              openSession(result.session!)
            }}
          >
            {l('查看协作', 'Open session')}
          </Button>
        )}
        {d.intent && result.status === 'pending' && !result.session && (
          <Button type="button" disabled={busy} size="sm" onClick={reconcile}>
            {l('核对原请求', 'Check original request')}
          </Button>
        )}
        {w.canRetry && (
          <>
            <Button
              type="button"
              size="sm"
              disabled={busy}
              onClick={() => (d.intent ? reconcile() : review(d.arrangement, { result: undefined }))}
            >
              {l('重新核对并重试', 'Review and retry')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() =>
                review(undefined, {
                  result: undefined,
                  request: undefined,
                  digest: undefined,
                  intent: undefined,
                  approvedAt: undefined,
                })
              }
            >
              {l('改走人工', 'Switch to manual')}
            </Button>
          </>
        )}
        {!!d.savedId && !!result.session && d.arrangement && team.role !== 'member' && (
          <Button
            type="button"
            size="sm"
            disabled={busy || d.published}
            variant="outline"
            onClick={() =>
              advance(async () => {
                await publishCopy(d)
                return { ...d, published: true }
              })
            }
          >
            {d.published ? l('已另存', 'Copy saved') : l('另存为团队资产（非默认）', 'Save a non-default team copy')}
          </Button>
        )}
        <BusinessFlow d={d} scope={w.scope} />
      </div>
    </div>
  )
}
