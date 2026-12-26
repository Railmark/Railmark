import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { completeEvidence } from '@/lib/collab/manual-evidence'
import { t } from '@/lib/i18n'
import { useSession } from './context'
import { useDraft } from './drafts'

export function VerificationDecision({ disabled, stale }: { disabled: boolean, stale: boolean }) {
  const view = useSession()
  const gate = view.session.gate!
  const [draft, update] = useDraft('railmark.collab.evidence.' + view.myActorId + '.' + gate.id)
  const manual = gate.verification === 'manual'
  const canReturn = view.session.stages.slice(0, view.session.stageIndex).some(st => st.slot === 'coder')
  const input = manual ? t('人工核验依据') : t('修复说明')
  const send = async (action: 'manualEvidence' | 'returnCode') => {
    try {
      await view.send(draft.trim() || (manual ? t('验收依据已变化，请重新测试') : t('请修复独立验证失败项')), action)
      update('')
    } catch { /* The session retains the error and the draft. */ }
  }
  return <div className="grid min-w-0 gap-2">
    {manual && stale && <p className="text-xs text-warning">{t('验收依据已变化，请重新测试')}</p>}
    {manual && view.branches.length > 1 && <div className="text-xs text-muted">
      <p>{t('每仓一项，按以下编号分行填写')}</p>
      {view.branches.map((branch, i) => <p key={i} className="wrap-anywhere">[{i + 1}] {branch}</p>)}
    </div>}
    <Textarea rows={3} readOnly={disabled} aria-label={input} value={draft}
      placeholder={manual ? t('填写各仓库的核验环境、步骤、结果与证据') : t('补充修复说明（可选）')}
      onChange={event => update(event.target.value)} />
    <div className="flex flex-wrap gap-2">
      {manual && <Button size="xs" disabled={disabled || stale || !completeEvidence(draft, view.branches.length)}
        onClick={() => send('manualEvidence')}>{t('提交依据并送验')}</Button>}
      {canReturn && <Button variant="outline" size="xs" disabled={disabled || (manual && !stale && !draft.trim())}
        onClick={() => send('returnCode')}>{t('退回研发')}</Button>}
      <Button variant="secondary" size="xs" disabled={disabled}
        onClick={() => view.send(t('重新运行验证'), 'retry').catch(() => {})}>{t('重新运行验证')}</Button>
    </div>
  </div>
}
