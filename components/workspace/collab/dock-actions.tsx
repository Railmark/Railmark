import { Button } from '@/components/ui/button'
import { t } from '@/lib/i18n'
import { actorName, useSession } from './context'
import { dockAction } from './decision-state'
import { WorkStatus } from './work-status'
import { ComposerFileTray } from './composer-files'
import { AttachmentSend } from './composer-send'
import type { ComposerFiles } from './use-composer-files'
import styles from './composer.module.scss'

export function DockActions({ files, text, sending }: { files: ComposerFiles, text: string, sending: boolean }) {
  return <div className={styles.composer} data-dock>
    <WorkStatus />
    <ReturnAction />
    <ComposerFileTray files={files} />
    {files.items.length > 0 && <AttachmentSend files={files} text={text} disabled={sending} onSend={() => files.send()} />}
  </div>
}

function ReturnAction() {
  const view = useSession()
  const action = dockAction(view)
  if (action.kind === 'questions') return <div className={styles.status}>
    <span>{t('请你回答')}</span>
    <Button size="sm" onClick={() => view.back(action.anchor)}>{t('查看题单')}</Button>
  </div>

  const status = action.owner != null ? t('待 {0} 确认', actorName(view, action.owner))
    : view.readOnly || view.room?.readOnly ? t('只读') : ''
  return <div className={styles.status}>
    <span>{status}</span>
    <Button size="sm" variant="secondary" onClick={event => {
      const surface = event.currentTarget.closest('[data-session-surface]')
      view.back()
      if (action.kind === 'discussion') requestAnimationFrame(() => {
        surface?.querySelector<HTMLElement>('[data-discussion-entry]')?.focus({ preventScroll: true })
      })
    }}>{action.kind === 'discussion' ? t('回到群讨论') : t('查看对话')}</Button>
  </div>
}
