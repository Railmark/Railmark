import { ArrowUp } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { t } from '@/lib/i18n'
import type { ComposerFiles } from './use-composer-files'
import styles from './composer.module.scss'

export function AttachmentSend({ files, text, discussion, disabled, onSend }: {
  files: ComposerFiles, text: string, discussion?: boolean, disabled: boolean, onSend: () => void
}) {
  const action = discussion ? t('发送附件和群消息') : t('发送附件到群聊')
  const hint = discussion ? t('先发送附件，再发送群消息')
    : text.trim() ? t('仅发送附件，保留草稿。附件不会自动发送给 Bot') : ''
  return <>
    {hint && <span role="status" className={styles.fileHint}>{hint}</span>}
    <Button size="xs" className="ms-auto h-auto min-h-7 max-w-full whitespace-normal" aria-label={action} onClick={() => onSend()}
      disabled={!files.ready || disabled} isPending={files.busy}>
      <ArrowUp />{action}
    </Button>
  </>
}
