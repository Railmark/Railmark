import { ArrowLeft, FileInput, Trash2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ErrorLine } from '@/components/ui/form-parts'
import { t } from '@/lib/i18n'
import { readableError } from '@/lib/utils'
import { isLocalGitAvailable } from '@/lib/workspace-adapter'
import styles from './pool-compose.module.scss'

interface HeaderProps {
  paneToggle?: ReactNode
  pending: boolean
  locked: boolean
  assistant: boolean
  conflict: boolean
  edited: boolean
  persisted: boolean
  importing: boolean
  attributes: boolean
  setImporting: (value: boolean) => void
  setAttributes: (value: boolean) => void
  onStash: () => void
  onDiscard: () => Promise<void>
}

export function PoolComposeHeader({ paneToggle, pending, locked, assistant, conflict, edited, persisted, importing,
  attributes, setImporting, setAttributes, onStash, onDiscard }: HeaderProps) {
  const [discarding, setDiscarding] = useState(false)
  const [discardingNow, setDiscardingNow] = useState(false)
  const [error, setError] = useState('')
  async function discard() {
    setDiscardingNow(true)
    try {
      await onDiscard()
    } catch (err) {
      setError(readableError(err))
      setDiscarding(true)
    } finally {
      setDiscardingNow(false)
    }
  }
  return <>
    <header className={styles.header}>
      {paneToggle}
      <Button type="button" variant="ghost" size="xs" disabled={pending} onClick={importing ? () => setImporting(false) : onStash}>
        <ArrowLeft aria-hidden />{importing ? t('返回表单') : t('收起草稿')}
      </Button>
      <h2>{importing ? t('解析文档') : t('新建需求')}</h2>
      <span className={styles.saved} role="status" data-error={edited && !persisted}>
        {edited && (persisted ? t('已保留在本次会话') : t('仅保留到刷新前'))}
      </span>
      {!importing && <>
        {!assistant && isLocalGitAvailable() && <Button type="button" variant="ghost" size="icon-xs" disabled={pending || conflict}
          title={t('AI 解析文档')} onClick={() => setImporting(true)}><FileInput aria-hidden /></Button>}
        <Button type="button" variant="ghost" size="icon-xs" disabled={pending || locked} title={t('放弃草稿')}
          onClick={() => edited ? setDiscarding(true) : discard()}><Trash2 aria-hidden /></Button>
        {!assistant && <Button type="button" className={styles.toggle} disabled={conflict} variant="secondary" size="xs" onClick={() => setAttributes(!attributes)}>
          {attributes ? t('返回正文') : t('属性与创建')}
        </Button>}
      </>}
    </header>
    <Dialog open={discarding} onOpenChange={open => { setDiscarding(open); setError('') }}>
      <DialogContent size="sm">
        <DialogHeader><DialogTitle>{t('放弃草稿')}</DialogTitle></DialogHeader>
        <DialogBody>{t('放弃后无法恢复此草稿。')}{error && <ErrorLine message={error} />}</DialogBody>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => setDiscarding(false)}>{t('继续编辑')}</Button>
          <Button type="button" variant="destructive" isPending={discardingNow} onClick={discard}>{t('放弃草稿')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>
}
