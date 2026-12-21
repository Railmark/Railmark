import { ScrollViewport } from '@/components/ui/scroll-area'
import { t as translate } from '@/lib/i18n'
import { useRef, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { Checkbox } from '@heroui/react/checkbox'
import { useTeamStore } from '@/lib/cloud/team-store'
import { commentKey, type Comment } from '@/lib/discussion/types'
import { goToSource } from '@/lib/discussion/inbox'
import type { Requirement } from '@/lib/mygo'
import { activeRound, latestHandoff } from '@/lib/planning/handoff'
import type { Question } from '@/lib/planning/types'
import { useWorkspace } from '@/lib/workspace-store'
import { readableError } from '@/lib/utils'
import { HumanField } from '@/components/editors/requirement-people'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Clause } from './sources'
import styles from './discussion.module.scss'

interface Draft {
  question: string
  suggestion: string
  impact: string
  clause?: string
  selected: string[]
  id: string
  product: number
  engineer: number
  base: number
}

export function QuoteDialog({
  root,
  source,
  rows,
  onClose,
  open,
}: {
  root: Requirement
  source: Comment
  rows: Comment[]
  onClose: () => void
  open: (item: Requirement) => void
}) {
  const planning = useWorkspace((s) => s.data!.planning!)
  const { actors, teams, user, activeTeamId: t } = useTeamStore()
  const cloud = teams.some((a) => a.id === t && a.source === 'cloud')
  const key = commentKey(source.requirementId) + ':quote:' + source.id
  const valid = (id?: number) =>
    actors.find((a) => a.id === id && a.teamId === t && a.enabled && a.kind === 'human' && (!cloud || a.userId))
  const [draft, setDraft] = useState<Draft>(() => {
    const saved = sessionStorage.getItem(key)
    return saved
      ? JSON.parse(saved)
      : {
          selected: [source.id],
          id: crypto.randomUUID(),
          question: '',
          suggestion: '',
          impact: '',
          product: valid(root.productActorId)?.id || 0,
          engineer: valid(root.engineerId)?.id || valid(root.assigneeActorId)?.id || 0,
          base: planning.revision,
        }
  })
  const [visible, setVisible] = useState(true)
  const destination = useRef<() => void>(() => {})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const current = activeRound(planning, root.id)
  const prior = latestHandoff(planning.handoffs, root.id)
  const changed = planning.revision !== draft.base
  const blocked =
    !!current ||
    changed ||
    !draft.impact.trim() ||
    !draft.question.trim() ||
    !valid(draft.product) ||
    !valid(draft.engineer) ||
    (cloud && valid(draft.engineer)?.userId !== user?.id) ||
    (draft.clause && !root.acceptance.split('\n').some((l) => l.trim() === draft.clause))
  function update(patch: Partial<Draft>) {
    const next = { ...draft, ...patch, id: crypto.randomUUID() }
    setDraft(next)
    sessionStorage.setItem(key, JSON.stringify(next))
    setError('')
  }
  function close() {
    if (busy) return
    setVisible(false)
  }
  async function submit() {
    if (blocked || busy) return
    const { id, question, suggestion, impact, clause } = draft
    const entry: Question = {
      id,
      question,
      impact,
      suggestion,
      clause: clause || undefined,
      revision: 0,
      required: true,
      answer: '',
      sources: draft.selected.map((commentId) => ({ commentId, requirementId: source.requirementId })),
    }
    setBusy(true)
    try {
      await useWorkspace
        .getState()
        .plan(
          {
            kind: 'handoff',
            action: 'submit',
            requirementId: root.id,
            productActorId: draft.product,
            engineerId: draft.engineer,
            expectedRound: prior?.revision ?? 0,
            summary: root.implementation.trim() || question,
            questions: [entry],
          },
          draft.base,
          id,
        )
      sessionStorage.removeItem(key)
      destination.current = () => {
        goToSource({ requirementId: root.id, revision: (prior?.revision ?? 0) + 1, questionId: id })
        open(root)
      }
      setVisible(false)
    } catch (e) {
      setError(readableError(e))
      setBusy(false)
    }
  }
  return (
    <Dialog
      open={visible}
      onOpenChange={(show) => {
        if (!show) close()
      }}
    >
      <DialogContent
        onCloseAutoFocus={() => {
          if (!visible) {
            onClose()
            destination.current()
          }
        }}
        size="lg"
        scroll="inside"
        className={styles.sheet}
        showCloseButton={!busy}
      >
        <DialogHeader>
          <DialogTitle>{translate('转为待确认事项')}</DialogTitle>
        </DialogHeader>
        <DialogBody className="gap-3">
          <p className="mb-3 text-sm text-muted">
            {root.key}　{root.title}
            {source.requirementId !== root.id && translate(' · 来自子任务')}
          </p>
          <fieldset className="min-w-0 space-y-3 text-sm" disabled={busy}>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <HumanField
                id="quote-dev"
                label={translate('研发接收人')}
                value={draft.engineer}
                claimed={cloud}
                versionId={root.versionId}
                disabled={cloud}
                onChange={(engineer) => update({ engineer })}
              />
              <HumanField
                id="quote-product"
                label={translate('产品确认人')}
                value={draft.product}
                claimed={cloud}
                versionId={root.versionId}
                onChange={(product) => update({ product })}
              />
            </div>
            {(!valid(draft.engineer)||!valid(draft.product)) && <p className="text-xs text-muted">{translate('请选择有效的研发接收人和产品确认人。')}</p>}
            <p className="text-xs text-muted">{translate('引用的评论')} {draft.selected.length} {translate('条')}</p>
            <ScrollViewport className={styles.selection}>
              {[source, ...rows.filter((row) => row.id !== source.id)].map((row, i) => (
                <Checkbox
                  key={row.id}
                  aria-label={translate('引用第 ') + (i + 1) + translate(' 条评论')}
                  isSelected={draft.selected.includes(row.id)}
                  isReadOnly={i === 0}
                  onChange={(checked) =>
                    i!==0 && update({ selected: checked ? [...draft.selected, row.id] : draft.selected.filter((s) => s !== row.id) })
                  }
                >
                  <Checkbox.Content className="gap-2">
                    <Checkbox.Control>
                      <Checkbox.Indicator />
                    </Checkbox.Control>
                    <span>
                      <b>
                        {row.authorName}
                        {row.authorId ? ' #' + row.authorId : ''}
                      </b>
                      　{row.body}
                    </span>
                  </Checkbox.Content>
                </Checkbox>
              ))}
            </ScrollViewport>
            <label className="block">
              {translate('待确认问题')} <span className="text-xs text-muted">{translate('必填')}</span>
              <Textarea
                aria-label={translate('待确认问题')} required
                rows={2}
                value={draft.question}
                onChange={(e) => update({ question: e.target.value })}
              />
            </label>
            <label className="block">
              {translate('适用范围')} <span className="text-xs text-muted">{translate('必填')}</span>
              <Input aria-label={translate('适用范围')} required placeholder={translate('写明适用对象和例外情况')} value={draft.impact} onChange={(e) => update({ impact: e.target.value })} />
            </label>
            <label className="block">
              {translate('研发建议')} <span className="text-xs text-muted">{translate('选填')}</span>
              <Textarea
                aria-label={translate('研发建议')}
                rows={2}
                value={draft.suggestion}
                onChange={(e) => update({ suggestion: e.target.value })}
              />
            </label>
            {(root.acceptance || draft.clause) && (
              <Clause text={root.acceptance} value={draft.clause} onChange={(clause) => update({ clause })} />
            )}
            <p className="text-xs text-muted">
              {cloud ? translate('提交后由指定的产品确认人答复。') : translate('本地记录，不会向其他人发送提醒。')}
            </p>
            {current ? (
              <p className="text-xs text-muted">
                {translate('已有进行中的确认。草稿保留在本页，完成当前交接后可再提交。')}
                <Button
                  size="xs"
                  onClick={() => {
                    destination.current = () => {
                      goToSource({ requirementId: root.id, revision: current.revision })
                      open(root)
                    }
                    close()
                  }}
                >
                  {translate('查看当前交接')}
                </Button>
              </p>
            ) : (
              changed && (
                <Button size="sm" variant="outline" onClick={() => update({ base: planning.revision })}>
                  {translate('工作区已更新，已核对并保留草稿')}
                </Button>
              )
            )}
            {error && (
              <p role="alert" className="text-xs text-danger">
                {error}
              </p>
            )}
          </fieldset>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={close}>
            {translate('取消')}
          </Button>
          <Button disabled={busy || !!blocked} isPending={busy} onClick={() => void submit()}>
            {translate('提交给产品确认')}
            <ArrowRight />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
