'use client'

import { Pencil } from 'lucide-react'
import { useRef, useState, type ComponentProps } from 'react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { OverflowTip, Tip } from '@/components/ui/tip'
import type { BotRole } from '@/lib/cloud/types'
import { BOT_ROLE_PRESETS } from '@/lib/cloud/workflow-templates'
import { t } from '@/lib/i18n'
import styles from './bot-identity.module.scss'

const stageLabels = { planner: '需求分析', coder: '编码实现', verifier: '测试验收', custom: '自定义' } as const
const roles = Object.keys(stageLabels) as BotRole[]

export function BotIdentity({ nameInput, alwaysEditable, onRevertName, role, roleLabel, roleDisabled, onRoleChange }: {
  nameInput: Pick<ComponentProps<'input'>, 'aria-label' | 'placeholder' | 'readOnly' | 'ref' | 'onChange'> & { value: string }
  alwaysEditable?: boolean
  onRevertName?: (previous: string) => void
  role?: BotRole
  roleLabel?: string
  roleDisabled?: boolean
  onRoleChange?: (role: BotRole) => void
}) {
  const [editing, setEditing] = useState(false)
  const preEditRef = useRef(nameInput.value)
  const editBtnRef = useRef<HTMLButtonElement>(null)
  const inlineInputRef = useRef<HTMLInputElement>(null)
  const showRole = Boolean(role && onRoleChange)
  const resolvedLabel = roleLabel ?? (role ? BOT_ROLE_PRESETS[role].label : '')
  const visibleRole = role && resolvedLabel.trim() === nameInput.value.trim() ? t(stageLabels[role]) : resolvedLabel
  const showInput = Boolean(alwaysEditable || editing)

  function startEdit(): void {
    preEditRef.current = nameInput.value
    setEditing(true)
    requestAnimationFrame(() => { inlineInputRef.current?.focus(); inlineInputRef.current?.select() })
  }

  return (
    <div className={styles.identity} data-standalone={!showRole || undefined}>
      {showInput ? (
        <div className={styles.nameField}>
          <span aria-hidden="true">{nameInput.value || nameInput.placeholder}</span>
          <input
            {...nameInput}
            ref={alwaysEditable ? nameInput.ref : inlineInputRef}
            onBlur={alwaysEditable ? undefined : () => setEditing(false)}
            onKeyDown={alwaysEditable ? undefined : event => {
              if (event.key === 'Enter') {
                event.preventDefault()
                setEditing(false)
                requestAnimationFrame(() => editBtnRef.current?.focus())
              } else if (event.key === 'Escape') {
                event.preventDefault()
                event.stopPropagation()
                onRevertName?.(preEditRef.current)
                setEditing(false)
                requestAnimationFrame(() => editBtnRef.current?.focus())
              }
            }}
          />
        </div>
      ) : (
        <>
          <OverflowTip className={styles.titleText} text={nameInput.value || undefined}>
            {nameInput.value || nameInput.placeholder}
          </OverflowTip>
          {!nameInput.readOnly ? (
            <Tip content={t('编辑 Bot 名称')}><button
              ref={editBtnRef}
              type="button"
              className={styles.editTrigger}
              aria-label={t('编辑 Bot 名称')}
              onClick={startEdit}
            >
              <Pencil className="size-3" aria-hidden="true" />
            </button></Tip>
          ) : null}
        </>
      )}
      {role && onRoleChange ? (
        <Select aria-label={t('阶段角色')} value={role} disabled={roleDisabled} className={styles.roleSelect}
          onValueChange={value => onRoleChange(value as BotRole)}>
          <SelectTrigger className={styles.roleTrigger}>
            <SelectValue><OverflowTip className="truncate">{visibleRole}</OverflowTip></SelectValue>
          </SelectTrigger>
          <SelectContent>
            {roles.map(choice => <SelectItem key={choice} value={choice} textValue={BOT_ROLE_PRESETS[choice].label}>{BOT_ROLE_PRESETS[choice].label}</SelectItem>)}
          </SelectContent>
        </Select>
      ) : null}
    </div>
  )
}
