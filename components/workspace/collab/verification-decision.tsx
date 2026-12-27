import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { verificationPreflight } from '@/lib/collab/verification-gate'
import { displayError, t } from '@/lib/i18n'
import { useWorkspace as useWorkspaceStore } from '@/lib/workspace-store'
import { latestDoc, useSession } from './context'
import { useDraft } from './drafts'

export function VerificationDecision({ disabled, stale }: { disabled: boolean, stale: boolean }) {
  const view = useSession()
  const gate = view.session.gate!
  const manual = gate.verification === 'manual'
  const approver = view.session.stages[view.session.stageIndex]?.approverId
  const restricted = manual && !!approver
  const [draft, update] = useDraft('railmark.collab.evidence.' + view.myActorId + '.' + gate.id + (restricted ? '.return' : ''))
  const req = useWorkspaceStore(state => state.data?.requirements.find(item => item.id === view.session.requirementId))
  const check = verificationPreflight(view.session, view.myActorId, draft, req, view.branches.length, stale, view.actors)
  const target = view.session.stages[check.returnCode.index]
  const report = latestDoc(view.session, 'report')
  const returns = view.session.messages.filter(m => m.stageIndex === view.session.stageIndex && m.returnTo === check.returnCode.index).length
  const evidenceError = check.manualEvidence.error
  const evidenceHint = !manual || !evidenceError || check.error ? undefined
    : approver ? t('本节点须由 {0} 审批，不能用人工依据替代',
      view.actors.find(a => a.id === approver)?.displayName ?? '#' + approver)
    : !draft.trim() && evidenceError === '请核对最新报告并补充人工核验依据' ? undefined : evidenceError
  const reasons = [...new Set([check.error, check.returnCode.error, check.retry.error, evidenceHint].filter(Boolean))]
  const retryLabel = check.baseline ? t('重新确认需求') : check.rebuild ? t('重新交付并验证') : t('重新运行验证')
  const input = restricted ? t('退回理由') : manual ? t('人工核验依据') : t('修复说明')
  const showInput = !restricted || (!!target && !check.returnCode.error)
  const send = async (action: 'manualEvidence' | 'returnCode') => {
    try {
      const fallback = check.baseline ? t('重新确认需求') : restricted ? t('请处理独立验证失败项') :
        manual ? t('验收依据已变化，请重新测试')
        : target?.slot === 'coder' ? '请修复独立验证失败项' : t('请处理独立验证失败项')
      await view.send(draft.trim() || fallback, action)
      update('')
    } catch { /* The session retains the error and the draft. */ }
  }
  return <div className="grid min-w-0 gap-2">
    {report && <Button className="justify-self-start" variant="secondary" size="sm" onClick={() => view.openDoc(report)}>
      {t('查看核验报告')} v{report.version}
    </Button>}
    <div className="flex flex-wrap justify-between gap-1 text-xs">
      {showInput && <strong>{input}</strong>}
      {target && view.session.workflowSnapshot && !check.baseline && <span className="text-muted">{t('已退回 {0} / 3 次', returns)}</span>}
    </div>
    {manual && !restricted && view.branches.length > 1 && <div className="text-xs text-muted">
      <p>{t('每仓一项，按以下编号分行填写')}</p>
      {view.branches.map((branch, i) => <p key={i} className="wrap-anywhere">[{i + 1}] {branch}</p>)}
    </div>}
    {showInput && <Textarea rows={3} readOnly={disabled} aria-label={input} value={draft}
      placeholder={restricted ? t('填写退回理由') : manual ? t('填写各仓库的核验环境、步骤、结果与证据') : t('补充修复说明（可选）')}
      onChange={event => update(event.target.value)} />}
    {reasons.map(reason => <p key={reason} className="text-xs text-muted wrap-anywhere">{displayError(reason!)}</p>)}
    <div className="flex flex-wrap gap-2">
      {manual && !restricted && <Button size="xs" disabled={disabled || !!check.manualEvidence.error}
        onClick={() => send('manualEvidence')}>{t('提交依据并送验')}</Button>}
      {target && <Button variant={manual ? "outline" : "default"} size="sm" disabled={disabled || !!check.returnCode.error || (manual && !stale && !draft.trim())}
        onClick={() => send('returnCode')}>{t('退回{0}', target.title)}</Button>}
      <Button variant={restricted ? "default" : "secondary"} size="sm" disabled={disabled || !!check.retry.error}
        onClick={() => view.send(retryLabel, 'retry').catch(() => {})}>{retryLabel}</Button>
    </div>
  </div>
}
