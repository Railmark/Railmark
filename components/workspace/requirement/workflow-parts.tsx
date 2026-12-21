import { t } from '@/lib/i18n'
import { ChevronRight, Copy } from 'lucide-react'
import { useState, type ComponentProps, type ReactNode } from 'react'
import { copyToClipboard } from '@/lib/cloud/runtime'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { MarkdownView } from '@/components/ui/markdown-view'
import { ScrollViewport } from '@/components/ui/scroll-area'
import { Textarea } from '@/components/ui/textarea'
import styles from './workflow.module.scss'

export function WorkflowDetails({ title, meta, children, className, defaultOpen }: {
  title: ReactNode, meta?: ReactNode, children: ReactNode, className?: string, defaultOpen?: boolean,
}) {
  const [opened, markOpened] = useState(!!defaultOpen)
  return <details className={cn(styles.disclosure, className)} open={defaultOpen}
    onToggle={e => { if (e.currentTarget.open) markOpened(true) }}>
    <summary><ChevronRight aria-hidden="true" /><span>{title}</span>{meta && <small>{meta}</small>}</summary>
    {opened && <div className={styles.disclosureBody}>{children}</div>}
  </details>
}

export function WorkflowCopy({ text, label }: { text: string, label: string }) {
  const [result, setResult] = useState<{ text: string, copied: boolean }>()
  const message = result?.text === text ? result : undefined
  async function copy() {
    try {
      await copyToClipboard(text)
      setResult({ text, copied: true })
    } catch { setResult({ text, copied: false }) }
  }
  return <div className={styles.copy}>
    <Button type="button" size="xs" variant="ghost" onClick={copy} aria-label={label}>
      <Copy aria-hidden="true" />{message?.copied ? t('已复制') : t('复制')}
    </Button>
    <span role="status" className={message?.copied ? 'sr-only' : undefined}>
      {message && (message.copied ? t('已复制到剪贴板') : t('未能复制，可选择文本手动复制'))}
    </span>
  </div>
}

export function WorkflowRaw({ text, label }: { text: string, label: string }) {
  return <div className={styles.raw}>
    <WorkflowCopy text={text} label={label} />
    <ScrollViewport orientation="horizontal" tabIndex={0} className={styles.terminal} aria-label={label.replace(/^(复制|Copy\s+)/i, '')}>
      <pre>{text}</pre>
    </ScrollViewport>
  </div>
}

export function WorkflowText({ text, label, bounded = false }: { text: string, label?: string, bounded?: boolean }) {
  const rendered = <MarkdownView compact content={text} className={styles.markdown} />
  return bounded ? <ScrollViewport className={styles.readonly} tabIndex={0} aria-label={label}>{rendered}</ScrollViewport> : rendered
}

export function WorkflowEditor({ className, ...props }: ComponentProps<typeof Textarea>) {
  return <ScrollViewport className={styles.editorViewport}>
    <Textarea {...props} className={cn(styles.editor, className)} />
  </ScrollViewport>
}

export function WorkflowConfirm({ label, title, consequence, variant = 'ghost', disabled, onConfirm }: {
  label: string, title: string, consequence: string, variant?: 'ghost' | 'outline', disabled?: boolean, onConfirm: () => void,
}) {
  const [open, setOpen] = useState(false)
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger><Button type="button" variant={variant} size="sm" disabled={disabled}>{label}</Button></DialogTrigger>
    <DialogContent size="sm">
      <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
      <DialogBody><DialogDescription>{consequence}</DialogDescription></DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => setOpen(false)} autoFocus>{t('取消')}</Button>
        <Button type="button" variant="destructive" disabled={disabled} onClick={() => { setOpen(false); onConfirm() }}>{label}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}
