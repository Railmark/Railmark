'use client'
import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react'
import { editorDraft, mergeEditor, type EditorInput } from '@/lib/kickoff/editor'
import type { Draft } from '@/lib/kickoff/draft'

export type Props = EditorInput & {
  onOpen?: (id: number, versionId: number) => void
  embedded?: boolean
  draftId?: string
  onDraftId?: (id: string) => void
  onDraft?: (fields: { title: string; acceptance: string; original: string }) => void
  onBusy?: (busy: boolean) => void
}

export function useEditorSync(
  props: Props,
  d: Draft,
  set: Dispatch<SetStateAction<Draft>>,
  busy: boolean,
  crewOpen: boolean,
  pending: { current: boolean },
) {
  const lastSeed = useRef('')
  const inputKey = props.embedded ? JSON.stringify([props.seed, props.links]) : ''
  useEffect(() => {
    if (!inputKey || busy || pending.current || crewOpen || lastSeed.current === inputKey) return
    lastSeed.current = inputKey
    const fresh = editorDraft(props)
    set((current) => mergeEditor(current, fresh))
  }, [inputKey, busy, crewOpen])
  useEffect(() => {
    props.onBusy?.(busy)
  }, [busy])
  useEffect(() => {
    if (d.version && props.draftId !== d.id) props.onDraftId?.(d.id)
  }, [d.id, d.version])
}
