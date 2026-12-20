'use client'

import { t } from '../../../lib/i18n'
import { useEffect, useState } from 'react'
import { gitScope } from '../../../lib/cloud/local-git-bridge'
import { compareBranch, mergeBaseName } from '../../../lib/git-push'
import { buildCompareUrl } from '../../../lib/git-remote-links'
import { Desk } from '../../../lib/mygo'
import { GitOps, type DeliveryContext } from '../../../lib/mygo-git'
import { isLocalGitAvailable } from '../../../lib/workspace-adapter'
import { localBranchName } from '../../../lib/workspace-data'

interface Candidate {
  projectId?: number
  directoryId: number
  path: string
  name: string
  base: string
  expectedHead?: string
  expectedRemote?: string
  delivery?: DeliveryContext
}

async function resolve(input: Candidate, scope: string) {
  if (!isLocalGitAvailable() || !input.projectId || !input.directoryId || !input.base || scope !== gitScope()) return
  const context = input.delivery ?? { requirementId: 0, branch: '', group: '', target: '' }
  if (input.delivery && (!context.requirementId || !context.branch)) return
  const proof = await GitOps.comparison(scope, input.projectId, input.directoryId, input.path, context)
  if (scope !== gitScope() || !proof?.head || !proof.target || !proof.source) return
  if (input.expectedHead && proof.head !== input.expectedHead) return
  if (input.expectedRemote && proof.remote !== input.expectedRemote) return
  if (input.delivery && (localBranchName(context.branch) !== proof.source ||
    !proof.base || mergeBaseName(proof.base) !== mergeBaseName(input.base))) return
  const target = compareBranch(proof.source, context.target, proof.refs)
  if (target !== proof.target || proof.refs.some(row => row.oid !== proof.head)) return
  const link = buildCompareUrl(proof.remote, input.base, target)
  if (link) return { ...link, name: input.name, head: proof.head, input }
}

type Link = NonNullable<Awaited<ReturnType<typeof resolve>>>

// Both entry points use scoped local evidence. Never fetch or contact a forge here.
export function useGitComparisons(inputs: Candidate[], revision: string | number) {
  const scope = gitScope()
  const key = JSON.stringify([scope, revision, inputs])
  const [result, setResult] = useState<{ key: string; links: Link[] }>()
  useEffect(() => {
    let active = true
    const unique = new Map<string, Link>()
    void Promise.all(inputs.map(input => resolve(input, scope).catch(() => undefined))).then(items => {
      if (!active || scope !== gitScope()) return
      for (const item of items) if (item) unique.set(item.url, item)
      setResult({ key, links: [...unique.values()] })
    })
    return () => { active = false }
  }, [key])
  async function open(link: Link) {
    const fresh = await resolve(link.input, scope).catch(() => undefined)
    if (!fresh || fresh.url !== link.url || fresh.head !== link.head || scope !== gitScope()) {
      setResult(current => current?.key === key ? undefined : current)
      throw new Error(t('本机跟踪记录或交付已变化，请重新核对'))
    }
    await Desk.openLink(fresh.url)
  }
  return { links: result?.key === key ? result.links : [], open }
}
