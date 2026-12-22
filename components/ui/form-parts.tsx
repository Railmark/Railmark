import type { ReactNode } from 'react'
import { AlertCircle } from 'lucide-react'
import { STATES } from '@/lib/constants'
import { Alert, AlertContent, AlertDescription, AlertIndicator } from './alert'
import { Field as FormField, FieldDescription, FieldLabel } from './field'
import { OptionSelect } from './option-select'
import { cn } from '@/lib/utils'

export function Field({ id, label, hint, description, required, children }: {
  id: string
  label: string
  hint?: string
  description?: ReactNode
  required?: boolean
  children: ReactNode
}) {
  const labelNode = (
    <FieldLabel id={`${id}-label`} htmlFor={id} className="items-center">
      {label}
      {required && <span aria-hidden="true" className="ms-0.5 text-danger">*</span>}
    </FieldLabel>
  )
  return (
    <FormField className="min-w-0">
      {hint ? (
        <div className="flex items-baseline justify-between gap-2">
          {labelNode}
          <span className="text-[11px] font-normal text-muted">{hint}</span>
        </div>
      ) : labelNode}
      {children}
      {description && (
        <FieldDescription id={`${id}-description`} className="text-xs leading-relaxed">
          {description}
        </FieldDescription>
      )}
    </FormField>
  )
}

export function StateSelect({ id, value, onChange, states = STATES }: {
  id: string
  value: string
  onChange: (value: string) => void
  states?: readonly { id: string, label: string }[]
}) {
  return (
    <OptionSelect id={id} className="w-full" value={value} onChange={onChange}
      options={states.map(state => ({ value: state.id, label: state.label }))} />
  )
}

export function ErrorLine({ message, action, className }: { message: string; action?: ReactNode; className?: string }) {
  if (!message) return null
  return (
    <Alert variant="destructive" className={cn('items-center', className)}>
      <AlertIndicator className="p-0 text-danger-soft-foreground">
        <AlertCircle aria-hidden="true" className="size-3.5 shrink-0" />
      </AlertIndicator>
      <AlertContent className="min-w-0 flex-1">
        <AlertDescription className="wrap-anywhere text-xs leading-snug text-danger-soft-foreground">
          {message}
        </AlertDescription>
      </AlertContent>
      {action && <div className="ms-auto shrink-0">{action}</div>}
    </Alert>
  )
}
