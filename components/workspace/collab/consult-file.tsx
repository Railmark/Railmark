import { Paperclip, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { acceptedTextFiles, readConsultText } from '@/lib/collab/attachment'
import { t } from '@/lib/i18n'

export function ConsultFile({ onAdd }: { onAdd: (text: string) => void }) {
  const [preview, setPreview] = useState<{ name: string, text: string, language?: string }>()
  const request = useRef(0)
  const fileInput = useRef<HTMLInputElement>(null)
  const source = useRef<HTMLPreElement>(null)
  const [error, setError] = useState(false)
  const [selected, setSelected] = useState('')
  useEffect(() => {
    if (!preview) return
    function select() {
      const selection = window.getSelection()
      const element = source.current
      setSelected(selection && element?.contains(selection.anchorNode) && element.contains(selection.focusNode)
        ? selection.toString() : '')
    }
    document.addEventListener('selectionchange', select)
    return () => document.removeEventListener('selectionchange', select)
  }, [preview])
  async function read(file: File) {
    const current = ++request.current
    setPreview(undefined)
    setSelected('')
    setError(false)
    try {
      const result = await readConsultText(file)
      if (current === request.current) setPreview({ name: file.name, ...result })
    } catch {
      if (current === request.current) setError(true)
    }
  }
  return <>
    <input type="file" ref={fileInput} hidden accept={acceptedTextFiles} onChange={event => {
      const file = event.target.files?.[0]
      if (file) void read(file)
      event.target.value = ''
    }} />
    <Button size="icon-sm" variant="ghost" title={t('选择本机文本资料')} onClick={() => fileInput.current?.click()}>
      <Paperclip />
    </Button>
    {(error || preview) && <div className="order-last grid w-full min-w-0 gap-1 text-xs">
      <div className="flex min-w-0 items-center gap-1">
        {error && <p role="alert" className="text-danger">{t('请选择不超过 1 MB 的 UTF-8 文本文件')}</p>}
        {preview && <span className="truncate">{preview.name} · {preview.language && `${preview.language} · `}{t('在预览中选中文字后加入咨询内容')}</span>}
        <Button size="icon-xs" className="ms-auto" variant="ghost" title={t('关闭')}
          onClick={() => { setPreview(undefined); setError(false) }}><X /></Button>
      </div>
      {preview && <>
        <ScrollArea className="max-h-[15cqh]" viewportProps={{ className: 'max-h-[15cqh]' }}>
          <pre ref={source} className="whitespace-pre-wrap wrap-anywhere" tabIndex={0} data-consult-preview
            onKeyDown={event => {
              if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'a') return
              event.preventDefault()
              window.getSelection()?.selectAllChildren(event.currentTarget)
            }}>{preview.text}</pre>
        </ScrollArea>
        <Button size="xs" className="justify-self-start" variant="secondary" disabled={!selected.trim()}
          onMouseDown={event => event.preventDefault()} onClick={() => {
            if (!selected.trim()) return
            onAdd(selected)
            setSelected('')
            setPreview(undefined)
          }}>{t('加入所选文字')}</Button>
      </>}
    </div>}
  </>
}
