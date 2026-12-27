import { useEffect, useState, type RefObject } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { progress } from '@/lib/collab/questions'
import type { CollabMessage } from '@/lib/collab/types'
import { t } from '@/lib/i18n'
import { useSession } from './context'
import { decisionState } from './decision-state'
import styles from './conversation.module.scss'

export function ConversationLocation({ gate, viewport, footer, away, bottom }: {
  gate?: CollabMessage, viewport: RefObject<HTMLDivElement | null>, footer: RefObject<HTMLDivElement | null>,
  away: boolean, bottom: () => void
}) {
  const view = useSession()
  const { session, readOnly } = view
  const { responsible, staleQuestions } = decisionState(view, gate)
  const count = gate?.questions && responsible && !readOnly && !staleQuestions
    ? progress(session, gate).visible.length : 0
  const [direction, setDirection] = useState<'up' | 'down'>()
  // The parent footer's ref is attached after its children's layout effects.
  useEffect(() => {
    const el = viewport.current
    const dock = footer.current
    if (!gate || !el || !count || !dock) return
    const target = Array.from(el.querySelectorAll<HTMLElement>('[data-message]'))
      .find(item => item.dataset.message === gate.id)?.querySelector<HTMLElement>('[data-question-field]')
    if (!target) {
      setDirection(undefined)
      return
    }
    function update() {
      if (!el || !dock || !target) return
      const bounds = el.getBoundingClientRect()
      const field = target.getBoundingClientRect()
      const padding = getComputedStyle(el)
      const top = bounds.top + (parseFloat(padding.scrollPaddingTop) || 0)
      const bottom = dock.getBoundingClientRect().top - 14
      setDirection(field.bottom <= top ? 'up' : field.top >= bottom ? 'down' : undefined)
    }
    const resize = new ResizeObserver(update)
    resize.observe(el)
    resize.observe(dock)
    if (el.firstElementChild) resize.observe(el.firstElementChild)
    el.addEventListener('scroll', update)
    update()
    return () => {
      el.removeEventListener('scroll', update)
      resize.disconnect()
    }
  }, [gate, count, footer, viewport, session.messages, view.busy])
  const locate = count > 0 && gate && direction
  if (!away && !locate) return null
  return <div className={styles.latest} data-following={!away}>
    {locate && <Button size="sm" variant="secondary" onClick={() => view.select(session.id, undefined, gate.id)}>
      {direction === 'up' ? <ArrowUp /> : <ArrowDown />}
      {t('{0} 项待回答 · 定位题单', count)}
    </Button>}
    {away && <Button size="sm" variant="secondary" onClick={bottom}>
      {t('回到最新消息')}<ArrowDown />
    </Button>}
  </div>
}
