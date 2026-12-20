'use client'

import { t } from '../../lib/i18n'
import { Check, FileText, Link2, RotateCw, Sparkles } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Automation } from '../../lib/mygo-automation'
import type { Document, Draft } from '../../lib/mygo-automation'
import { Button } from '../ui/button'
import { ErrorLine, Field } from '../ui/form-parts'
import { Input } from '../ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs'
import { Textarea } from '../ui/textarea'
import { useAutomationConfiguration } from './automation-settings-state'
import { DocumentDraftPreview, DocumentSourcePreview } from './document-import-preview'
import { DocumentLinkHint } from './document-link-hint'
import { ExecutionProvider } from './execution-provider'
import { useAutomationRun } from './use-automation'

type SourceKind = 'link' | 'text'
type ImportFields = Draft & { sourceUrl: string }
const importFields = ['title', 'background', 'scope', 'acceptance', 'sourceUrl'] as const

// 钉钉文档走 DWS；其他链接先用 Ego Lite 读取，读不到再交给所选 CLI。
function isDingTalkLink(value: string): boolean {
  try {
    return /(^|-)alidocs\.dingtalk\.com$/.test(new URL(value.trim()).hostname.toLowerCase())
  } catch {
    return false
  }
}

export function DocumentImport({ current, footer, onOpenSettings, onApply }: {
  current: ImportFields
  footer: HTMLElement | null
  onOpenSettings?: () => void
  onApply: (fields: Partial<ImportFields>) => void
}) {
  const task = useAutomationRun()
  const settings = useAutomationConfiguration()
  const { capabilities, detecting, detect, provider, providerLabel, available, detectionError, defaultDirect } = settings
  const [selectedKind, setSelectedKind] = useState<SourceKind>()
  const [url, setURL] = useState('')
  const [text, setText] = useState('')
  const [document, setDocument] = useState<Document>()
  // 草稿记住它来自哪种来源：只切换「链接/粘贴正文」不清草稿，改了来源内容才清。
  const [generated, setGenerated] = useState<{ kind: SourceKind, value: Draft }>()
  const [reviewing, setReviewing] = useState(false)
  const [action, setAction] = useState<'read' | 'generate'>()
  const sourceSection = useRef<HTMLDivElement>(null)
  const linkInput = useRef<HTMLInputElement>(null)
  const documentHeading = useRef<HTMLHeadingElement>(null)
  const focusLinkStage = useRef(false)
  const focusSource = useRef(false)
  const running = Boolean(task.status)
  const reading = running && action === 'read'
  const generating = running && action === 'generate'
  const dingTalk = isDingTalkLink(url)
  const otherLink = !dingTalk && !!url.trim()
  const dwsUnavailable = dingTalk && !detecting && (Boolean(detectionError) || capabilities?.dingTalk === false)
  const kind = selectedKind ?? 'link'
  const draft = generated?.kind === kind ? generated.value : undefined
  const checkingProvider = !draft && (detecting || settings.loading || !!settings.saving)
  const canDraft = Boolean(defaultDirect) || (available && !!provider)
  const draftProvider = defaultDirect ? `api:${defaultDirect.id}` : (provider ?? '')
  const canRead = !detecting && !!url.trim() && (dingTalk ? !!capabilities?.dingTalk : !!capabilities?.ego || available && !!provider)
  const source = kind === 'link' ? document
    : text.trim() ? { title: '', markdown: text, sourceUrl: '', via: '' } : undefined
  const changes: Partial<ImportFields> = {}
  if (reviewing && draft && source) {
    const suggested = { ...draft, sourceUrl: source.sourceUrl }
    for (const field of importFields) {
      if (!current[field].trim() && suggested[field].trim()) changes[field] = suggested[field]
    }
  }

  useLayoutEffect(() => {
    if (reviewing || !focusSource.current) return
    focusSource.current = false
    sourceSection.current?.focus()
  }, [reviewing])

  useLayoutEffect(() => {
    if (!focusLinkStage.current) return
    focusLinkStage.current = false
    const target = document ? documentHeading : linkInput
    target.current?.focus()
  }, [document])

  function resetDraft(): void {
    setGenerated(undefined)
    setReviewing(false)
    task.clearFeedback()
  }

  async function fetchDocument(): Promise<void> {
    if (!canRead || running) return
    setSelectedKind('link')
    resetDraft()
    setAction('read')
    const result = await task.run(channel => Automation.readRequirementDocument(provider ?? '', url, channel),
      dingTalk ? t('正在读取钉钉文档…') : capabilities?.ego ? t('正在用 Ego Lite 打开链接…') : t('正在让 CLI 读取公开网页…'))
    if (result) {
      focusLinkStage.current = true
      setDocument(result)
    }
  }

  async function generate(): Promise<void> {
    if (!source || !canDraft || !draftProvider || running) return
    setAction('generate')
    const result = await task.run(channel => Automation.generateRequirementDraft(draftProvider, source, channel), t('正在整理需求草稿…'))
    if (result) {
      setGenerated({ kind, value: result })
      setReviewing(true)
    }
  }

  return (
    <>
      <div ref={sourceSection} hidden={reviewing} tabIndex={-1} role="group" aria-label={t('文档来源')} className="outline-none">
        <div className="space-y-3">
          <fieldset disabled={generating} className="min-w-0 space-y-3">
            <Tabs value={kind} className="gap-3" onValueChange={value => {
              setSelectedKind(value === 'text' ? 'text' : 'link')
              setReviewing(false)
              task.clearFeedback()
            }}>
              <TabsList aria-label={t('文档来源')}>
                <TabsTrigger value="link" disabled={running}><Link2 aria-hidden="true" className="size-3.5" />{t('链接')}</TabsTrigger>
                <TabsTrigger value="text" disabled={running}><FileText aria-hidden="true" className="size-3.5" />{t('粘贴正文')}</TabsTrigger>
              </TabsList>
              <TabsContent value="link" className="space-y-3">
                {document ? (
                  <DocumentSourcePreview title={document.title || t('链接正文')} via={document.via} text={document.markdown} headingRef={documentHeading}
                    onChangeSource={() => { focusLinkStage.current = true; setDocument(undefined); resetDraft() }} />
                ) : (
                  <Field id="requirement-document-url" label={t('需求或文档链接')}>
                    <div className="flex min-w-0 w-full items-center gap-2">
                      <Input ref={linkInput} id="requirement-document-url" fullWidth className="min-w-0 flex-1" inputMode="url" placeholder={t('钉钉文档、云效需求等 https:// 链接')}
                        disabled={reading}
                        value={url} onChange={event => { setSelectedKind('link'); setURL(event.target.value); resetDraft() }}
                        onKeyDown={event => {
                          if (event.key !== 'Enter' || event.metaKey || event.ctrlKey || event.nativeEvent.isComposing) return
                          event.preventDefault()
                          void fetchDocument()
                        }} />
                      <Button type="button" className="max-w-56 shrink-0 truncate" isPending={reading}
                        aria-label={reading ? task.status : t('读取文档')}
                        disabled={!canRead || running && !reading} onClick={fetchDocument}>
                        {reading ? task.status : t('读取文档')}
                      </Button>
                      <Button type="button" variant="outline" className={`shrink-0 ${reading ? '' : 'invisible pointer-events-none'}`}
                        tabIndex={reading ? undefined : -1} disabled={!reading} onClick={task.cancel}>{t('停止')}</Button>
                    </div>
                    {dwsUnavailable && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-xs text-muted-foreground">{detectionError ? t('无法检测钉钉 DWS。') : t('未找到钉钉 DWS。')}{t('你也可以直接粘贴正文。')}</p>
                        <Button type="button" size="xs" variant="outline" isPending={detecting} disabled={detecting}
                          onClick={() => void detect()}>
                          {detecting ? t('正在检测…') : <><RotateCw aria-hidden="true" />{t('重新检测')}</>}
                        </Button>
                      </div>
                    )}
                    {!dingTalk && <DocumentLinkHint ego={capabilities?.ego} detecting={detecting} providerLabel={providerLabel}
                      onDetect={() => void detect()} onOpenSettings={onOpenSettings} />}
                  </Field>
                )}
              </TabsContent>
              <TabsContent value="text">
                <Field id="requirement-document-paste" label={t('文档正文')}>
                  <Textarea id="requirement-document-paste" fullWidth className="min-h-40 resize-y" value={text} placeholder={t('粘贴 Markdown 或纯文本')}
                    onChange={event => { setSelectedKind('text'); setText(event.target.value); resetDraft() }} />
                </Field>
              </TabsContent>
            </Tabs>
            {source && !checkingProvider && ((source.via !== 'ego' && source.via !== 'dws') || (!draft && !canDraft)) && (
              <ExecutionProvider settings={settings} />
            )}
          </fieldset>
          {task.error && <ErrorLine message={task.error} />}
          {task.notice && <p className="text-sm text-muted-foreground" role="status">{task.notice}</p>}
        </div>
      </div>
      {reviewing && draft && source && <DocumentDraftPreview draft={draft} changes={changes} />}
      {footer && createPortal(reviewing ? (
        <>
          <Button type="button" variant="outline" onClick={() => {
            focusSource.current = true
            setReviewing(false)
          }}>{t('调整来源')}</Button>
          <Button type="button" disabled={Object.keys(changes).length === 0} onClick={() => onApply(changes)}>
            <Check aria-hidden="true" />{t('填入空白字段')}
          </Button>
        </>
      ) : (
        <>
          {generating && <Button type="button" variant="outline" onClick={task.cancel}>{t('停止')}</Button>}
          <Button type="button"
            variant={!source || running || checkingProvider || (!draft && !canDraft) ? 'secondary' : 'default'}
            isPending={generating || Boolean(source && checkingProvider && !running)}
            disabled={!source || checkingProvider || (!draft && !canDraft) || running && !generating}
            onClick={draft ? () => setReviewing(true) : generate}>
            {generating ? task.status : source && checkingProvider ? t('正在检查执行工具…') : <><Sparkles aria-hidden="true" />{draft ? t('查看草稿') : t('生成需求草稿')}</>}
          </Button>
        </>
      ), footer)}
    </>
  )
}
