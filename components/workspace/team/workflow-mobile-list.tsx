'use client'

import { t } from '@/lib/i18n'
import { Avatar } from '@heroui/react/avatar'
import { Chip } from '@heroui/react/chip'
import { ArrowDown, ChevronRight, CornerDownLeft, Play, ShieldCheck, Trash2 } from 'lucide-react'
import { BOT_ENGINE_LABELS } from '@/lib/cloud/workflow-templates'
import { requirementStateLabel } from '@/lib/constants'
import type { TeamActor, WorkflowEdge, WorkflowNode } from '@/lib/cloud/types'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ScrollArea } from '@/components/ui/scroll-area'
import { BotCharacterAvatar } from './bot-character-avatar'
import { BotEngineIcon } from './bot-engine-avatar'
import { WorkflowInspectorBody } from './workflow-inspector-body'

export function WorkflowMobileList({
  nodes,
  edges,
  selectedNode,
  bots,
  isAdmin,
  onSelectNode,
  onPatchNode,
  onRemoveNode,
  onCloseDialog,
}: {
  nodes: WorkflowNode[]
  edges: WorkflowEdge[]
  selectedNode?: WorkflowNode
  bots: TeamActor[]
  isAdmin: boolean
  onSelectNode: (id: string) => void
  onPatchNode: (id: string, patch: Partial<WorkflowNode['data']>) => void
  onRemoveNode: (id: string) => void
  onCloseDialog: () => void
}) {
  const ordered = [...nodes].sort((a, b) => a.position.x - b.position.x)
  const nodeById = new Map(ordered.map(n => [n.id, n]))

  return (
    <ScrollArea className="min-h-0 flex-1 md:hidden" scrollbarSize="thin" viewportProps={{ size: 0, className: 'space-y-2 pb-4' }}>
      {ordered.map((node, index) => {
        const isTrigger = node.data.kind === 'trigger'
        const isReview = node.data.kind === 'review'
        const isBot = node.data.kind === 'bot'
        const Icon = isTrigger ? Play : ShieldCheck
        const nextNode = ordered[index + 1]
        const forwardEdge = nextNode
          ? edges.find(e => e.source === node.id && e.target === nextNode.id)
          : undefined
        const loopBack = edges.find(e => {
          if (e.source !== node.id) return false
          const tgt = nodeById.get(e.target)
          return !!tgt && tgt.position.x < node.position.x
        })
        const loopTarget = loopBack ? nodeById.get(loopBack.target) : undefined

        return (
          <div key={node.id} className="space-y-2">
            <Card
              variant="default"
              className="gap-2.5 border border-border/80 p-3.5 shadow-none"
            >
              <button
                type="button"
                id={`workflow-mobile-node-${node.id}`}
                className="flex w-full items-start gap-2.5 text-start"
                onClick={() => onSelectNode(node.id)}
              >
                {isBot ? (
                  <BotCharacterAvatar
                    avatar={bots.find(b => b.id === node.data.botActorId)?.botConfig?.avatar}
                    seed={{ id: node.data.botActorId, name: node.data.title, role: node.data.botRole }}
                    mode="static"
                    size={28}
                  />
                ) : (
                  <Avatar size="sm" variant="soft" color={isReview ? 'success' : 'default'}>
                    <Avatar.Fallback><Icon aria-hidden="true" className="size-3.5" /></Avatar.Fallback>
                  </Avatar>
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-foreground">
                      {index + 1}. {node.data.title}
                    </span>
                    <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
                  </div>
                  {node.data.subtitle && (
                    <p className="text-xs leading-snug text-muted">{node.data.subtitle}</p>
                  )}
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {node.data.botEngine && (
                      <Chip size="sm" variant="secondary">
                        <BotEngineIcon engine={node.data.botEngine} className="size-3 shrink-0" />
                        <Chip.Label className="font-mono text-[11px]">{BOT_ENGINE_LABELS[node.data.botEngine]}</Chip.Label>
                      </Chip>
                    )}
                    {node.data.triggerState && (
                      <Chip size="sm" variant="secondary">
                        <Chip.Label className="text-[11px] font-medium">{t('入口 ·')} {requirementStateLabel(node.data.triggerState)}</Chip.Label>
                      </Chip>
                    )}
                    {node.data.onPassState && (
                      <Chip size="sm" variant="soft" color="accent">
                        <Chip.Label className="text-[11px] font-medium">{t('通过 →')} {requirementStateLabel(node.data.onPassState)}</Chip.Label>
                      </Chip>
                    )}
                    {loopTarget && (
                      <Chip size="sm" variant="soft" color="warning">
                        <CornerDownLeft aria-hidden="true" className="size-3 shrink-0" />
                        <Chip.Label className="text-[11px]">{t('打回 →')} {loopTarget.data.title}</Chip.Label>
                      </Chip>
                    )}
                  </div>
                </div>
              </button>
            </Card>

            {nextNode && (
              <div aria-hidden="true" className="flex items-center justify-center gap-1.5 text-[11px] text-muted">
                <ArrowDown className="size-3" />
                <span>{forwardEdge?.label ? String(forwardEdge.label) : t('进入下一阶段')}</span>
              </div>
            )}
          </div>
        )
      })}

      <Dialog open={!!selectedNode} onOpenChange={open => { if (!open) onCloseDialog() }}>
        <DialogContent scroll="inside" className="sm:max-w-md md:hidden">
          <DialogHeader>
            <DialogTitle>{selectedNode?.data.title ?? t('节点属性')}</DialogTitle>
          </DialogHeader>
          {selectedNode && (
            <>
              <DialogBody className="p-0">
                <WorkflowInspectorBody
                  node={selectedNode}
                  nodes={nodes}
                  edges={edges}
                  bots={bots}
                  isAdmin={isAdmin}
                  onPatch={onPatchNode}
                  onSelectNode={onSelectNode}
                />
              </DialogBody>
              {isAdmin && selectedNode.data.kind !== 'trigger' && (
                <DialogFooter className="flex-row justify-end">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="text-danger hover:bg-danger/10"
                    onClick={() => onRemoveNode(selectedNode.id)}
                  >
                    <Trash2 aria-hidden="true" className="size-3.5" />{t('删除节点')}
                  </Button>
                </DialogFooter>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </ScrollArea>
  )
}
