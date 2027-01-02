import { useMemo } from 'react'
import { Tip } from '@/components/ui/tip'
import { versionedReferences } from '@/lib/collab/references'
import { references, type Mention } from './mentions'
import { useSession } from './context'
import styles from './conversation.module.scss'

export function MessageReferences({ text, items }: { text: string, items?: Mention[] }) {
  const view = useSession()
  const index = useMemo(() => items ?? versionedReferences(view.session), [items, view.session])
  return references(text, index).map((item, i) => typeof item === 'string' ? item :
    <Reference item={item} key={i} />)
}

function Reference({ item }: { item: Mention }) {
  const view = useSession()
  if (item.actor) return <span className={styles.reference}>@{item.token}</span>
  return <Tip content={item.label + ' · ' + item.detail}><button type="button" className={styles.reference} onClick={() => {
    if (item.doc) view.openDoc(item.doc, undefined, item.anchor)
    else if (item.messageId) view.select(view.session.id, undefined, item.messageId)
    else view.openRequirement(view.session.requirementId)
  }}>@{item.token}</button></Tip>
}
