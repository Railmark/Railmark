import { t } from '@/lib/i18n'
import { Disclosure } from '@heroui/react/disclosure'
import { FieldError } from '@heroui/react/field-error'
import { Input } from '@heroui/react/input'
import { Label } from '@heroui/react/label'
import { TextArea } from '@heroui/react/textarea'
import { TextField } from '@heroui/react/textfield'
import type { SaveRequirementInput } from '@/lib/mygo'
import { Button } from '../ui/button'
import { FieldGroup } from '../ui/field'

type ExtraDetails = Pick<SaveRequirementInput, 'scope' | 'acceptance' | 'sourceUrl'>

interface DetailsFieldsProps<Details> {
  draft: Details
  onChange: (changes: Partial<Details>) => void
}

export function RequirementExtraFields({ draft, onChange }: DetailsFieldsProps<ExtraDetails>) {
  const hasDetails = Boolean(draft.scope || draft.acceptance || draft.sourceUrl)

  return (
    <Disclosure defaultExpanded={hasDetails} className="border-t pt-2">
      <Button slot="trigger" type="button" variant="ghost" size="sm" className="-ms-2.5">
        <Disclosure.Indicator aria-hidden="true" />
        {t('更多需求详情')}<span className="font-normal text-muted-foreground">{t('选填')}</span>
      </Button>
      <Disclosure.Content className="-mx-1">
        <div className="px-1 pt-2 pb-1">
          <ExtraFields draft={draft} onChange={onChange} />
        </div>
      </Disclosure.Content>
    </Disclosure>
  )
}

export function RequirementBackgroundField({ value, onChange, compact = false, required = false }: {
  value: string
  onChange: (value: string) => void
  compact?: boolean
  required?: boolean
}) {
  return (
    <TextField id="request-background" variant="secondary" fullWidth value={value} onChange={onChange}>
      <div className="flex items-baseline justify-between gap-2">
        <Label>{t('需求背景')}</Label>
        {compact && <span className="text-[11px] font-normal text-muted">{required ? t('需求描述至少填写一项') : t('选填')}</span>}
      </div>
      <TextArea rows={compact ? 2 : undefined} className="resize-none" placeholder={compact ? t('这条需求要解决什么问题？') : undefined} />
    </TextField>
  )
}

export function RequirementImplementationField({ value, onChange }: {
  value: string
  onChange: (value: string) => void
}) {
  return (
    <TextField id="request-implementation" variant="secondary" fullWidth value={value} onChange={onChange}>
      <div className="flex items-baseline justify-between gap-2">
        <Label>{t('实现逻辑')}</Label>
        <span className="text-[11px] font-normal text-muted">{t('选填')}</span>
      </div>
      <TextArea className="resize-none" placeholder={t('简述主要处理流程、关键判断或涉及的模块')} />
    </TextField>
  )
}

function ExtraFields({ draft, onChange }: DetailsFieldsProps<ExtraDetails>) {
  return (
    <FieldGroup>
      <div className="grid gap-4 @min-[24rem]:grid-cols-2">
        <TextField id="request-scope" variant="secondary" fullWidth value={draft.scope} onChange={scope => onChange({ scope })}>
          <Label>{t('交付范围')}</Label>
          <TextArea />
        </TextField>
        <TextField id="request-acceptance" variant="secondary" fullWidth value={draft.acceptance} onChange={acceptance => onChange({ acceptance })}>
          <Label>{t('验收条件')}</Label>
          <TextArea />
        </TextField>
      </div>
      <RequirementSourceField value={draft.sourceUrl} onChange={sourceUrl => onChange({ sourceUrl })} />
    </FieldGroup>
  )
}

export function RequirementSourceField({ value, onChange }: { value: string, onChange: (value: string) => void }) {
  return (
    <TextField id="request-source" type="url" variant="secondary" fullWidth value={value} onChange={onChange}>
      <Label>{t('原始需求链接')}</Label>
      <Input placeholder="https://" />
      <FieldError>{t('请输入有效的链接。')}</FieldError>
    </TextField>
  )
}
