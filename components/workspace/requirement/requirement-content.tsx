import { t } from '@/lib/i18n'
import { EditorContent, useEditor } from '@tiptap/react'
import { ExternalLink, FileText } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { openExternalUrl } from '@/lib/cloud/runtime'
import type { Requirement } from '@/lib/mygo'
import { documentExtensions, readingDocument, validLink, type RequirementBody } from '@/lib/requirement-document'
import styles from './requirement-document.module.scss'
import emptyStyles from './requirement-detail-empty.module.scss'
import { readableError } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { goToSource } from '@/lib/discussion/inbox'
import { useWorkspace } from '@/lib/workspace-store'
import { QuoteSelection } from '../discussion/selection'
import type { Thread } from '../discussion/use-discussion'
import { EmptyPanel } from '../shared/empty-panel'
import { RequirementAttributionBar, RequirementInlineDoc } from './requirement-inline-doc'

type DiscussionView = { thread?: Thread, openDiscussion?: () => void }

export function RequirementDocumentView({ item, thread, openDiscussion }: { item: RequirementBody } & DiscussionView) {
  const [error, setError] = useState('')
  const content = useMemo(() => readingDocument(item),
    [item.background, item.implementation, item.scope, item.acceptance, item.bodyDocument])
  const source = content.content?.[0]?.content?.find(n => n.type === 'reference' && n.attrs?.kind === 'requirement' && n.attrs.commentId)?.attrs
  const linked = useWorkspace(s => source && s.data?.requirements.find(r => r.id === source.id))
  const editor = useEditor({
    content, editable: false, extensions: documentExtensions, injectCSS: false, immediatelyRender: false,
    editorProps: {
      handleDOMEvents: { mousedown: (_, e) => e.target instanceof Element && !!e.target.closest('td, th') },
      handleClick: (_, __, event) => {
        if (!(event.target instanceof Element)) return false
        const link = event.target.closest('a')
        if (!link || link.dataset.download) return false
        event.preventDefault()
        setError('')
        if (validLink(link.href)) void openExternalUrl(link.href).catch(problem => setError(readableError(problem)))
        return true
      },
    },
  }, [content])
  const checks = content.content?.filter(node => node.type === 'acceptance' && node.content?.length) ?? []
  const done = checks.filter(node => node.attrs?.done).length
  return <>
    {linked && source && <Button size="xs" variant="ghost" className="mb-1" onClick={() => {
      goToSource({ requirementId: linked.id, commentId: source.commentId })
      useWorkspace.getState().openRequirement(linked.id, linked.versionId)
    }}>{t('查看来源讨论')} · {linked.key}</Button>}
    <EditorContent editor={editor} className={styles.page} />
    {thread && editor && <QuoteSelection editor={editor} thread={thread} open={openDiscussion} />}
    {!!checks.length && <div className={styles.checkProgress}>
      <span>{t('验收清单')} {done} / {checks.length}</span>
      <progress aria-label={t('验收清单')} max={checks.length} value={done} />
    </div>}
    <ErrorLine message={error} />
  </>
}

export function RequirementContent({ requirement, editable, onDirtyChange, onEdit, metaLead, afterAttribution, ...discussion }: {
  requirement: Requirement
  editable?: boolean
  onDirtyChange?: (dirty: boolean) => void
  onEdit?: () => void
  metaLead?: ReactNode
  afterAttribution?: ReactNode
} & DiscussionView) {
  const [error, setError] = useState('')
  const hasContent = requirement.bodyDocument || [requirement.background, requirement.implementation, requirement.scope, requirement.acceptance].some(value => value.trim())
  return (
    <>
      {editable ? (
        <RequirementInlineDoc
          requirement={requirement}
          onDirtyChange={onDirtyChange}
          metaLead={metaLead}
          afterAttribution={afterAttribution}
          {...discussion}
        />
      ) : (
        <>
          <RequirementAttributionBar requirement={requirement} metaLead={metaLead} />
          {afterAttribution && <div className={emptyStyles.afterAttribution}>{afterAttribution}</div>}
          {hasContent ? (
            <RequirementDocumentView item={requirement} {...discussion} />
          ) : (
            <EmptyPanel
              variant="inline"
              icon={<FileText aria-hidden="true" className="size-4" />}
              title={t('暂无需求说明')}
              body={t('可补充需求背景、实现逻辑、交付范围与验收条件。')}
              action={onEdit && (
                <Button type="button" size="sm" variant="outline" onClick={onEdit}>{t('补充需求内容')}</Button>
              )}
            />
          )}
        </>
      )}
      {requirement.sourceUrl && (
        <div className="pt-2">
          <Button type="button" variant="outline" size="sm" onClick={() => {
            setError('')
            void openExternalUrl(requirement.sourceUrl).catch(problem => setError(readableError(problem)))
          }}>
            <ExternalLink />{t('打开原始需求')}
          </Button>
        </div>
      )}
      <ErrorLine message={error} />
    </>
  )
}
