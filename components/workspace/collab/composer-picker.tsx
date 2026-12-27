import { useLayoutEffect, useRef } from 'react'
import { BotMessageSquare, FileText } from 'lucide-react'
import { ScrollArea } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { MemberAvatar } from './group-avatar'
import type { Mention } from './mentions'
import type { composerChoices } from './composer-choices'
import styles from './composer.module.scss'

export function ComposerPicker({ id, groups, choices, detail, selected, all, insert }: ReturnType<typeof composerChoices> & {
  id: string, selected?: Mention, all: Mention,
  insert: (value: string) => void
}) {
  const viewport = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const root = viewport.current
    const row = root?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (!root || !row) return
    const box = root.getBoundingClientRect()
    const active = row.getBoundingClientRect()
    if (active.top < box.top) root.scrollTop += active.top - box.top
    else if (active.bottom > box.bottom) root.scrollTop += active.bottom - box.bottom
  }, [selected])
  return <div className={styles.choices} id={id} role="listbox" aria-label={t('提及角色或条目')}>
      <ScrollArea viewportProps={{ ref: viewport }}>
        {groups.map(({ label, rows }) => (
          <div key={label} role="group" aria-label={label}>
            <div className={styles.label}>{label}</div>
            {rows.map(item => <button type="button" key={choices.indexOf(item)} role="option" tabIndex={-1}
              id={id + '-' + choices.indexOf(item)} aria-selected={selected === item} className={styles.choice}
              onMouseDown={event => event.preventDefault()} onClick={() => insert(item.token)}>
              {item === all || !item.token ? <BotMessageSquare size={20} /> : !item.actor && <FileText size={16} />}
              {item.actor && <MemberAvatar actor={item.actor} size={24} />}
              <span className="max-w-[65%] truncate">{item.label}</span>
              <span className="ml-auto truncate text-xs text-muted">{detail(item)}</span>
            </button>)}
          </div>
        ))}
        {!choices.length && <div className={styles.label}>{t('未找到匹配项')}</div>}
      </ScrollArea>
    </div>
}
