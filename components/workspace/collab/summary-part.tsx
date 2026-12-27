import { useState, type ReactNode } from 'react'
import { Ellipsis } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { partText, type MessagePart } from '@/lib/collab/message-part'
import type { CollabMessage } from '@/lib/collab/types'
import { t } from '@/lib/i18n'
import { useSession } from './context'
import { MessageTools } from './message-tools'
import { ReplyButton } from './room-messages'
import styles from './summary-part.module.scss'

export function SummaryPart({ message, part, scope, suggestions, children }: {
  message: CollabMessage, part?: MessagePart, scope?: string, suggestions?: boolean, children: ReactNode
}) {
  const { session } = useSession()
  const [open, setOpen] = useState(false)
  const quote = part && partText(session, message, part)
  if (part && !quote) return children

  const label = scope ? t('{0} · {1}', t('更多操作'), scope) : t('更多操作')
  const tools = <MessageTools message={message} suggestions={suggestions} part={part} quote={quote} scope={scope}
    reply={<ReplyButton id={message.id} part={part} scope={scope} />} />
  return <div className={styles.part} data-part={part?.kind ?? 'summary'}>
    <div className={styles.content}>{children}</div>
    <div className={styles.actions}>
      <div className={styles.inline}>{tools}</div>
      <div className={styles.compact}>
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger>
            <Button size="icon-sm" variant="ghost" title={label} aria-label={label}><Ellipsis /></Button>
          </PopoverTrigger>
          <PopoverContent align="end" collisionPadding={8} className="p-1 [&_[data-slot=popover-dialog]]:p-0">
            <PopoverTitle className="sr-only">{label}</PopoverTitle>
            <div className={styles.menu} onClick={event => {
              if (event.target instanceof Element && event.target.closest('button:not([data-copy])')) setOpen(false)
            }}>{tools}</div>
          </PopoverContent>
        </Popover>
      </div>
    </div>
  </div>
}
