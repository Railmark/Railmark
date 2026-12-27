import { useState, type ReactNode } from 'react'
import { BotMessageSquare, Check, CircleAlert, Copy, Lightbulb } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { copyToClipboard, useIsDesktopRuntime } from '@/lib/cloud/runtime'
import type { CollabMessage } from '@/lib/collab/types'
import type { MessagePart } from '@/lib/collab/message-part'
import { t } from '@/lib/i18n'
import { useSession } from './context'
import { consultSuggestion } from '@/lib/collab/consult-suggestion'
import { consultTargets, type ConsultDraft } from '@/lib/collab/guest-consult'
import { forwardingStage } from '@/lib/collab/consultation'

export function CopyMessage({ text, scope }: { text: string, scope?: string }) {
  const [copied, setCopied] = useState<boolean>()
  const label = copied === false ? t('复制失败') : copied ? t('消息已复制') : t('复制消息')
  const tip = scope ? t('{0} · {1}', label, scope) : label

  async function copy() {
    try {
      await copyToClipboard(text)
      setCopied(true)
    } catch { setCopied(false) }
  }

  return <>
    <Button size="icon-xs" variant="ghost" title={tip} aria-label={tip} data-copy onClick={copy} onBlur={() => setCopied(undefined)}>
      {copied === false ? <CircleAlert className="text-danger" /> : copied ? <Check /> : <Copy />}
    </Button>
    {copied === false && <span role="alert">{t('复制失败')}</span>}
  </>
}

export function ConsultButton({ draft, scope }: { draft: ConsultDraft, scope?: string }) {
  const { openConsult } = useSession()
  const label = scope ? t('{0} · {1}', t('引用咨询'), scope) : t('引用咨询')
  return <Button size="icon-xs" variant="ghost" title={label} aria-label={label} onClick={() => openConsult(draft)}>
    <BotMessageSquare />
  </Button>
}

export function MessageTools({ message, suggestions, part, quote, scope, reply }: {
  message: CollabMessage, suggestions?: boolean, part?: MessagePart, quote?: string, scope?: string, reply?: ReactNode
}) {
  const view = useSession()
  const { session, actors, myActorId, openConsult } = view
  const desktop = useIsDesktopRuntime()
  if (message.type !== 'summary') return <CopyMessage text={message.text} />
  const { nodes, bots } = consultTargets(view, desktop)
  const recipient = session.stages[forwardingStage(session, message, nodes)]
  const suggestion = !part && suggestions && !!nodes.length && consultSuggestion(session, message, actors, myActorId)

  return <>
    <CopyMessage text={quote ?? message.text} scope={scope} />
    {reply}
    {!!bots.length && !view.readOnly && <ConsultButton scope={scope} draft={{
      referenceId: message.id, actorId: recipient?.actorId, stageId: recipient?.id,
      ...(part && { part, quote }),
    }} />}
    {suggestion && <Button size="icon-xs" variant="ghost" title={t('审阅咨询建议')}
      aria-label={t('审阅咨询建议')} onClick={() => openConsult(suggestion)}>
      <Lightbulb />
    </Button>}
  </>
}
