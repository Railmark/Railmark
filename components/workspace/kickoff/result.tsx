import { CircleCheck, CircleAlert, Clock3 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { publishCopy } from '@/lib/kickoff/arrangement'
import { openSession } from '@/lib/collab/store'
import { BusinessFlow } from './business'
import type { Props, WizardState } from './use-wizard'
import styles from './assistant.module.scss'
import { t } from '@/lib/i18n'

export function Result({ w, onOpen }: { w: WizardState; onOpen: Props['onOpen'] }) {
  const { d, result, team, issue, openIssue, close, busy, reconcile, review, advance } = w
  if (!result)
    return (
      <div className={styles.scroll}>
        <p>{t('开工结果待核实，请核对原请求。')}</p>
        <Button type="button" isPending={busy} onClick={reconcile}>
          {t('核对原请求')}
        </Button>
      </div>
    )
  const titles = {
    manual: t('已交给负责人'),
    pending: t('启动待核实'),
    started: t('Bot 已启动'),
    waiting: t('等待人工处理'),
    failed: t('执行未启动或失败'),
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
          {t('负责人')} · {w.humans.find((a) => a.id === d.owner)?.displayName || '—'}
        </p>
        {d.arrangement && (
          <p>
            {t('交付流程')} · {d.arrangement.flow.name}
          </p>
        )}
        {d.savedId && (
          <p>
            {t('需求编号')} · #{d.savedId}
          </p>
        )}
      </div>
      <div className={styles.resultLinks}>
        {!!result.id && (issue || d.savedId) && (
          <Button type="button" variant="outline" size="sm" onClick={openIssue}>
            {t('查看需求')}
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
            {t('查看协作')}
          </Button>
        )}
        {d.intent && result.status === 'pending' && !result.session && (
          <Button type="button" disabled={busy} size="sm" onClick={reconcile}>
            {t('核对原请求')}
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
              {t('重新核对并重试')}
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
              {t('改走人工')}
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
            {d.published ? t('已另存') : t('另存为团队资产（非默认）')}
          </Button>
        )}
        <BusinessFlow d={d} scope={w.scope} />
      </div>
    </div>
  )
}
