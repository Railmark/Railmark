'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { useCommentOnly } from '@/lib/discussion/permission'
import { useIsDesktopRuntime } from '@/lib/cloud/runtime'
import { openSession } from '@/lib/collab/store'
import { label as l } from '@/lib/kickoff/draft'
import { useKickoffScope } from '@/lib/kickoff/storage'
import { publishCopy } from '@/lib/kickoff/arrangement'
import { useWizard, type Props } from './use-wizard'
import { KickoffSteps } from './steps'
import { AgentBinding } from './agent-binding'
export function KickoffEntry(props: Props) {
  const scope = useKickoffScope()
  const [open, setOpen] = useState(false)
  const desktop = useIsDesktopRuntime()
  const restricted = useCommentOnly()
  if (!desktop || restricted) return null
  return (
    <>
      <Button type="button" size="xs" variant="outline" onClick={() => setOpen(true)}>
        {l('一句话开工', 'Quick kickoff')}
      </Button>
      {open && <Wizard {...props} key={scope} scope={scope} close={() => setOpen(false)} />}
    </>
  )
}

function Wizard(props: Props & { scope: string; close: () => void }) {
  const wizard = useWizard(props)
  const { close, issue } = props
  if (!wizard) {
    return (
      <Dialog open onOpenChange={close}>
        <DialogContent>
          <DialogTitle>{l('团队或小队已变化，请重新核对', 'Team changed. Check your selection.')}</DialogTitle>
        </DialogContent>
      </Dialog>
    )
  }
  const {
    title,
    busy,
    error,
    result,
    agent,
    d,
    canRetry,
    reconcile,
    openIssue,
    review,
    team,
    advance,
    dismiss,
    setPlan,
    patch,
    reset,
  } = wizard
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) dismiss()
      }}
    >
      <DialogContent size="lg" scroll="inside" showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <DialogBody className="space-y-3 text-sm wrap-anywhere">
          <ErrorLine message={error} />
          {!!wizard.drafts.length && (
            <select
              aria-label={l('切换开工草稿', 'Switch kickoff draft')}
              className="w-full rounded-lg border bg-surface p-2"
              value=""
              disabled={busy}
              onChange={(e) => wizard.switchDraft(e.target.value)}
            >
              <option value="" disabled>
                {l('继续其他草稿', 'Resume another draft')}
              </option>
              {wizard.drafts.map((row) => (
                <option key={row.id} value={row.id}>
                  {(row.title || row.original).slice(0, 80)}
                </option>
              ))}
            </select>
          )}
          {result ? (
            <div role="status" className="space-y-2">
              <strong>
                {
                  {
                    manual: l('已交给负责人', 'Assigned for manual work'),
                    pending: l('启动待核实', 'Awaiting confirmation'),
                    started: l('Bot 已启动', 'Bot started'),
                    waiting: l('等待人工处理', 'Waiting for a person'),
                    failed: l('执行未启动或失败', 'Not started or failed'),
                  }[result.status]
                }
              </strong>
              <p>{result.reason}</p>
              {!!result.id && (issue || d.savedId) && (
                <Button type="button" size="sm" onClick={openIssue}>
                  {l('查看需求', 'Open issue')}
                </Button>
              )}
              {result.session && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    if (!issue && d.savedId && props.onOpen) openIssue()
                    else close()
                    openSession(result.session!)
                  }}
                >
                  {l('查看协作', 'Open session')}
                </Button>
              )}
              {d.intent && result.status === 'pending' && !result.session && (
                <Button type="button" size="sm" disabled={busy} onClick={reconcile}>
                  {l('核对原请求', 'Check original request')}
                </Button>
              )}
              {canRetry && (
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
              {d.savedId && result.session && d.arrangement && team.role !== 'member' && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy || d.published}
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
            </div>
          ) : !agent ? (
            <AgentBinding />
          ) : (
            <KickoffSteps {...wizard} />
          )}
        </DialogBody>
        <DialogFooter>
          {!result && !d.request && d.phase !== 'clarify' && (
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setPlan(undefined)
                patch({
                  phase: d.phase === 'preview' ? 'flows' : d.phase === 'flows' ? 'people' : 'clarify',
                  arrangement: undefined,
                  confirmed: d.phase !== 'people',
                  diff: undefined,
                })
              }}
            >
              {l('上一步', 'Back')}
            </Button>
          )}
          {!issue && d.version > 0 && !d.request && (
            <Button type="button" variant="ghost" disabled={busy} onClick={reset}>
              {l('另起草稿', 'New draft')}
            </Button>
          )}
          {error && !busy && (
            <Button type="button" variant="ghost" onClick={close}>
              {l('关闭并保留上次已保存版本', 'Close and keep last saved version')}
            </Button>
          )}
          <Button type="button" variant="outline" isPending={busy} onClick={dismiss}>
            {result ? l('关闭', 'Close') : l('保存退出', 'Save and close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
