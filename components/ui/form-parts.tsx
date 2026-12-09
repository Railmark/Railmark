import type { ReactNode } from 'react'
import { AlertCircle } from 'lucide-react'
import { STATES } from '../../lib/constants'
import { Alert, AlertDescription } from './alert'
import { Badge } from './badge'
import { Field as FormField, FieldLabel } from './field'
import { OptionSelect } from './option-select'

export function Field({ id, label, required, children }: { id: string, label: string, required?: boolean, children: ReactNode }) {
  return (
    <FormField className="min-w-0">
      <FieldLabel id={`${id}-label`} htmlFor={id} className="items-center">
        {label}
        {required && <Badge variant="secondary" aria-hidden="true">必填</Badge>}
      </FieldLabel>
      {children}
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

export function ErrorLine({ message }: { message: string }) {
  if (!message) return null
  return (
    <Alert variant="destructive">
      <AlertCircle />
      <AlertDescription className="wrap-anywhere">{message}</AlertDescription>
    </Alert>
  )
}
