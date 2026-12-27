import { useLayoutEffect, useSyncExternalStore } from 'react'
import { useIsDesktopRuntime } from '@/lib/cloud/runtime'
import { acceptedTextFiles, excerpt, maxExcerpt, metadata } from '@/lib/collab/attachment'
import { consultationText } from '@/lib/collab/consultation-reference'
import { consultTargets } from '@/lib/collab/guest-consult'
import { pendingRequest } from '@/lib/collab/interventions'
import { pendingInstructions } from '@/lib/collab/turn-queue'
import { t } from '@/lib/i18n'
import { readableError } from '@/lib/utils'
import type { useSession } from './context'
import type { ComposerFiles } from './use-composer-files'

type View = ReturnType<typeof useSession>
type Item = ComposerFiles['items'][number]
type Target = { actorId: number, name: string, stageId?: string, key: string }
type Selection = {
  mode: 'excerpt' | 'full'
  target: Target
  content: string
  question: string
  openingId?: string
  failed?: boolean
}

// A pending file can survive a session switch. Keep its scope with the same
// in-memory queue item, including while an earlier submission is settling.
type Draft = Selection | { mode: 'room', question: string }
const drafts = new WeakMap<Item, Draft>()
const listeners = new Set<() => void>()
function subscribe(notify: () => void) {
  listeners.add(notify)
  return () => { listeners.delete(notify) }
}
function change(item: Item, draft: Draft) {
  drafts.set(item, draft)
  listeners.forEach(notify => notify())
}

export function fileConsultTarget(view: View, files: ComposerFiles, desktop: boolean) {
  const { session, busy, offline, replyTo } = view
  const { items } = files
  if (items.length !== 1) return { reason: t('每次仅可用一个文本文件咨询') }
  const { file, preview } = items[0]
  if (!preview) return { reason: t('当前无法使用附件咨询') }
  if (!preview.text || !acceptedTextFiles.split(',').includes('.' + metadata(file).format))
    return { reason: t('仅支持纯文本文件咨询') }
  const latest = session.messages.at(-1)
  if (!files.ready || busy || offline || replyTo || session.gate?.approval || pendingRequest(session) ||
    (latest?.type === 'plan' && !latest.consultationId) ||
    pendingInstructions(session) || session.messages.some(message => message.id === session.gate?.id && message.advice?.kind === 'ask') ||
    !desktop || !view.consult)
    return { reason: t('当前无法使用附件咨询') }
  const stage = session.stages[session.stageIndex]
  const actor = consultTargets(view, desktop).nodes.find(item => item.id === stage?.actorId)
  if (!actor || (stage.id && session.stages.findIndex(item => item.id === stage.id) !== session.stageIndex))
    return { reason: t('当前节点没有可咨询的 Bot') }
  const key = JSON.stringify([session.id, session.stageIndex, stage.id, session.gate?.id, actor.id, actor.displayName])
  return { target: { actorId: actor.id, name: actor.displayName, stageId: stage.id, key } }
}

export function attachmentContent(value: string) {
  if (value.length > maxExcerpt) return { reason: t('请输入 1 至 8000 字的消息') }
  try {
    excerpt(value)
    return { content: value }
  } catch (error) {
    return { reason: readableError(error) }
  }
}

export function fileConsultMessage(target: Target, content: string, question: string) {
  if (!content) return {}
  const checked = attachmentContent(content)
  if (!checked.content) return { reason: checked.reason }
  const body = [question.trim(), checked.content].filter(Boolean).join('\n\n')
  const combined = attachmentContent(body)
  if (!combined.content) return { reason: combined.reason }
  const message = consultationText(target.name, body)
  return message.length > maxExcerpt ? { reason: t('请输入 1 至 8000 字的消息') } : { message }
}

export function useFileScope(view: View, files: ComposerFiles, disabled: boolean) {
  const desktop = useIsDesktopRuntime()
  const item = files.items.find(file => drafts.get(file)?.mode !== 'room' && drafts.has(file)) ?? files.items[0]
  const draft = useSyncExternalStore(subscribe, () => item && drafts.get(item), () => undefined)
  const selection = draft?.mode === 'room' ? undefined : draft
  const options = item && !disabled ? fileConsultTarget(view, files, desktop) : undefined
  const target = options?.target
  const unavailable = options?.reason ?? (!target ? t('当前无法使用附件咨询') : '')
  const changed = !!selection && !!target && target.key !== selection.target.key
  const locked = !!selection?.openingId
  const full = target && item.preview?.text ? fileConsultMessage(target, item.preview.text, '') : undefined
  const result = selection && fileConsultMessage(selection.target, selection.content, selection.question)
  const reason = selection?.failed ? t('发送结果待确认，请查看咨询记录') : locked ? ''
    : unavailable || (changed ? t('咨询对象已变更，请重新选择附件范围') : result?.reason)
  const ready = !!selection && !!result?.message && !locked && !reason

  useLayoutEffect(() => {
    if (selection?.failed && view.session.messages.some(message => message.id === selection.openingId))
      files.remove(item.id)
  }, [selection, item, view.session.messages, files.remove])

  function choose(mode: 'room' | 'full' | 'excerpt') {
    if (!item || locked || files.busy || drafts.get(item) !== draft) return
    const question = draft?.question ?? ''
    if (mode === 'room') return change(item, { mode, question })
    if (!target || (mode === 'full' && !full?.message)) return
    change(item, { mode, target, content: mode === 'full' ? item.preview!.text! : '', question })
  }
  function update(value: Partial<Pick<Selection, 'content' | 'question'>>) {
    if (selection && !locked && drafts.get(item) === selection) change(item, { ...selection, ...value })
  }
  async function send() {
    if (!ready || !selection || !target || !result?.message || drafts.get(item) !== selection) return
    const openingId = crypto.randomUUID()
    const submitted = { ...selection, openingId }
    change(item, submitted)
    try {
      await view.consult!(view.session.id, result.message, undefined, undefined, target.stageId, {
        openingId, actorId: target.actorId,
      })
      files.remove(item.id)
    } catch {
      // The opening may already have been committed. Never submit it again.
      if (drafts.get(item) === submitted) change(item, { ...submitted, failed: true })
    }
  }
  return {
    selection, target, unavailable, fullReason: full?.reason, reason, locked, ready, choose, update, send,
    message: result?.message, sending: locked && !selection?.failed,
  }
}

export type FileScope = ReturnType<typeof useFileScope>
