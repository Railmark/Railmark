import { t } from '@/lib/i18n'
import { EditorContent, useEditor } from '@tiptap/react'
import { ExternalLink, FileText } from 'lucide-react'
import { useState } from 'react'
import { openExternalUrl } from '@/lib/cloud/runtime'
import type { Requirement } from '@/lib/mygo'
import { documentExtensions, requirementDocument, validLink } from '@/lib/requirement-document'
import styles from './requirement-document.module.scss'
import { readableError } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { EmptyPanel } from '../shared/empty-panel'

export function RequirementContent({ requirement, onEdit }: { requirement: Requirement, onEdit?: () => void }) {
  const [error, setError] = useState('')
  const hasContent = [requirement.background, requirement.implementation, requirement.scope, requirement.acceptance].some(value => value.trim())

  function open(url: string) {
    setError('')
    void openExternalUrl(url).catch(problem => setError(readableError(problem)))
  }

  const editor = useEditor({
    content: requirementDocument(requirement),
    editable: false,
    extensions: documentExtensions,
    injectCSS: false,
    immediatelyRender: false,
    editorProps: {
      handleClick: (_, __, event) => {
        if (!(event.target instanceof Element)) return false
        const link = event.target.closest('a')
        if (!link) return false
        event.preventDefault()
        if (validLink(link.href)) open(link.href)
        return true
      },
    },
  }, [requirement.background, requirement.implementation, requirement.scope, requirement.acceptance, requirement.bodyDocument])

  return (
    <>
      {hasContent ? (
        <EditorContent editor={editor} className={styles.page} />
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
      {requirement.sourceUrl && (
        <div className="pt-2">
          <Button type="button" variant="outline" size="sm"
            onClick={() => open(requirement.sourceUrl)}>
            <ExternalLink />{t('打开原始需求')}
          </Button>
        </div>
      )}
      <ErrorLine message={error} />
    </>
  )
}
