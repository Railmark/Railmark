import type { ReactNode } from 'react'
import { Field } from '../ui/form-parts'
import { Textarea } from '../ui/textarea'

export function BranchNameField({ id, label, description, value, onChange, placeholder, disabled }: {
  id: string
  label: string
  description?: ReactNode
  value: string
  onChange: (value: string) => void
  placeholder?: string
  disabled?: boolean
}) {
  return (
    <Field id={id} label={label} description={description}>
      <Textarea id={id} value={value} placeholder={placeholder} disabled={disabled} rows={2}
        aria-describedby={description ? `${id}-description` : undefined}
        className="min-w-0 resize-none font-mono wrap-anywhere"
        autoCapitalize="off" autoComplete="off" spellCheck={false}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.preventDefault()
        }}
        onChange={event => onChange(event.target.value.replace(/[\r\n]/g, ''))} />
    </Field>
  )
}
