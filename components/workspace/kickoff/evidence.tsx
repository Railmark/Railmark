import { useEffect, useEffectEvent, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { type Draft, type Target } from '@/lib/kickoff/draft'
import { lookup, targetKey, type Proof } from '@/lib/kickoff/requirement'
import { useWorkspace } from '@/lib/workspace-store'
import { readableError } from '@/lib/utils'
import { SimpleDisclosure } from './criteria-disclosure'
import { t } from '@/lib/i18n'

export function Evidence({ draft: d, update, disabled, managed }: {
  draft: Draft; update: (next: Draft) => void; disabled: boolean; managed?: boolean
}) {
  const data = useWorkspace((s) => s.data)
  const [term, setTerm] = useState(d.lookup || '')
  const [facts, setFacts] = useState<{ key: string; proof?: Proof; reason?: string }[]>([])
  const key = JSON.stringify([d.targets, d.references, d.lookup])
  const [revision, setRevision] = useState(0)
  const pin = useEffectEvent((rows: { key: string; proof?: Proof }[]) => {
    if (disabled || !d.references) return
    const references = d.references.map((r) => {
      const proof = rows.find((row) => row.key === r.key)?.proof
      return !r.commit && proof && proof.term === r.term ? { ...r, commit: proof.commit } : r
    })
    if (references.some((r, i) => r !== d.references![i])) update({ ...d, references })
  })
  useEffect(() => {
    let active = true
    setFacts([])
    if (!data) return
    const tasks = d.targets.map(async (target) => {
      const id = targetKey(target)
      const prior = d.references?.find((r) => r.key === id)
      if (!prior) return { key: id }
      try {
        return { key: id, proof: await lookup(d, target, prior.term, prior.commit) }
      } catch (e) {
        return { key: id, reason: readableError(e) }
      }
    })
    void Promise.all(tasks).then((rows) => {
      if (active) {
        setFacts(rows)
        pin(rows)
      }
    })
    return () => {
      active = false
    }
  }, [data, key, revision])
  useEffect(() => {
    setTerm(d.lookup || '')
  }, [d.lookup])
  function change(targets: Target[]) {
    update({ ...d, targets, references: [], confirmed: false })
  }
  const choices =
    data?.projects.flatMap((p) =>
      p.directories.map((dir) => ({
        directoryId: dir.id,
        projectId: p.id,
        group: p.defaultGroup || 'frontend',
        name: p.name,
        branch: p.defaultBaseBranch.replace(/^origin\//, ''),
      })),
    ) ?? []
  return (
    <section className="space-y-2 text-xs">
      {managed && <p>{t('项目和分支由需求属性管理。')}</p>}
      {!d.issueId && !managed && (
        <select
          aria-label={t('绑定项目')}
          disabled={disabled}
          value=""
          className="w-full rounded-lg border bg-surface p-2"
          onChange={(e) => {
            const choice = choices[Number(e.target.value)]
            if (choice) change([...d.targets, choice])
          }}
        >
          <option value="">{t('关联本机项目（可选）')}</option>
          {choices.map((p, i) => (
            <option
              key={i}
              value={i}
              disabled={d.targets.some((v) => v.directoryId === p.directoryId && v.projectId === p.projectId)}
            >
              {p.name} · #{p.directoryId}
            </option>
          ))}
        </select>
      )}
      {d.targets.map((target, i) => {
        const item = facts.find((row) => row.key === targetKey(target))
        const proof = item?.proof
        return (
          <div key={i} className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <strong>
                {target.name} · {target.group}
              </strong>
              {d.issueId || managed ? (
                target.branch
              ) : (
                <>
                  <Input
                    aria-label={t('开发分支')}
                    value={target.branch}
                    disabled={disabled}
                    onChange={(e) => change(d.targets.map((t, j) => (i === j ? { ...t, branch: e.target.value } : t)))}
                  />
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    disabled={disabled}
                    onClick={() => change(d.targets.filter((_, j) => j !== i))}
                  >
                    {t('移除')}
                  </Button>
                </>
              )}
            </div>
            {proof && (
              <SimpleDisclosure
                className="wrap-anywhere"
                summary={`${t('代码中找到相关实现线索，未在线上实测')} · ${proof.term}`}
              >
                <code>
                  {target.name} · {proof.commit}
                </code>
                {proof.files.map((f) => (
                  <div key={f}>
                    <code>{f}</code>
                  </div>
                ))}
              </SimpleDisclosure>
            )}
            {item?.reason && <p>{item.reason}</p>}
          </div>
        )
      })}
      {!!d.targets.length && (
        <div className="flex items-center gap-2">
          <Input
            aria-label={t('查证关键词')}
            placeholder={t('仅在已授权的提交中定位')}
            value={term}
            disabled={disabled}
            onChange={(e) => setTerm(e.target.value)}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled || !term.trim()}
            onClick={() => {
              update({
                ...d,
                lookup: term.trim(),
                references: d.targets.map((target) => ({ key: targetKey(target), term: term.trim(), commit: '' })),
              })
              setRevision((v) => v + 1)
            }}
          >
            {t('只读查证')}
          </Button>
        </div>
      )}
      {d.lookup && !d.targets.length && (
        <p>{t('尚未关联项目，现状待核实。可继续澄清。')}</p>
      )}
    </section>
  )
}
