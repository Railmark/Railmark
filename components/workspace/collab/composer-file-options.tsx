import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { t } from '@/lib/i18n'
import { attachmentContent, type FileScope } from './composer-file-scope'
import { RoomFileText } from './room-file-text'

export function FileOptions({ scope, disabled, preview }: { scope: FileScope, disabled: boolean, preview: () => void }) {
  const { selection, unavailable, fullReason, locked } = scope
  const label = t('选择附件范围')
  return <Select value={selection?.mode ?? 'room'} disabled={disabled || locked} aria-label={label}
    className="max-w-[48%] min-w-0" onValueChange={value => {
      if (value !== 'room' && value !== 'full' && value !== 'excerpt') return
      scope.choose(value)
      if (value === 'excerpt') preview()
    }}>
    <SelectTrigger aria-label={label}><SelectValue /></SelectTrigger>
    <SelectContent>
      <SelectItem value="room">{t('发到群聊')}</SelectItem>
      <SelectItem value="excerpt" disabled={!!unavailable}>{t('仅用选段咨询')}</SelectItem>
      <SelectItem value="full" disabled={!!unavailable || !!fullReason}>{t('用全文咨询')}</SelectItem>
    </SelectContent>
  </Select>
}

export function FileConsultHint({ scope }: { scope: FileScope }) {
  const { selection, reason, target, unavailable, fullReason } = scope
  if (!selection) return <>
    {unavailable && <span className="block">{unavailable}</span>}
    {target && <span className="block">{t('可用文字咨询 {0} · 可能产生模型费用', target.name)}</span>}
    {fullReason && <span className="block">{t('用全文咨询')} · {fullReason}</span>}
  </>
  const { content, mode } = selection
  const count = mode === 'full' ? t('全文 · {0} 字', content.length)
    : content ? t('选段 · {0} 字', content.length) : t('仅用选段咨询')
  return <>
    <strong className="text-(--accent-soft-foreground)">{t('仅咨询 {0} · {1}', selection.target.name, count)}</strong>
    <span className="ms-2">{t('可能产生模型费用')}</span>
    <span className="block">{t('咨询内容会保存在会话记录中，原文件不会发到群聊。')}</span>
    {reason && <span role="alert" className="block text-danger">{reason}</span>}
  </>
}

export function FileExcerpt({ text, language, scope, close }: {
  text: string, language?: string, scope: FileScope, close: () => void
}) {
  const [value, setValue] = useState('')
  const selected = value ? attachmentContent(value) : undefined
  return <>
    <RoomFileText text={text} language={language} onSelect={setValue} />
    {/* Keep the centered dialog stationary as the user drags across lines. */}
    <ScrollArea className="h-16" viewportProps={{ tabIndex: 0, className: 'h-16' }}>
      {selected?.reason ? <p role="alert" className="text-danger">{selected.reason}</p> :
        selected?.content ? <>
          <p className="text-xs text-muted">{t('选段 · {0} 字', selected.content.length)}</p>
          <pre className="whitespace-pre-wrap wrap-anywhere text-sm">{selected.content}</pre>
        </> : <p className="text-xs text-muted">{scope.selection?.content
          ? t('重新选择文字可替换选段') : t('请在预览中选择文字')}</p>}
    </ScrollArea>
    <Button size="sm" className="justify-self-start" disabled={!selected?.content || scope.locked || !!scope.unavailable}
      onClick={() => {
        if (!selected?.content) return
        scope.update({ content: selected.content })
        close()
      }}>{t('使用所选文字')}</Button>
  </>
}
