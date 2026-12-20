'use client'

import { t } from '../../lib/i18n'
import { RotateCw, Settings2 } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog'
import { EgoStatus, egoState } from './ego-status'

// 非钉钉链接：先 Ego Lite，读不到再交给 CLI。详细状态和安装说明在「网页读取」设置页。
export function DocumentLinkHint({ ego, detecting, providerLabel, onDetect, onOpenSettings }: {
  ego?: boolean
  detecting: boolean
  providerLabel?: string
  onDetect: () => void
  onOpenSettings?: () => void
}) {
  const [confirming, setConfirming] = useState(false)
  const state = egoState({ ego, detecting })
  const cli = providerLabel || t('所选 CLI')

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
      <EgoStatus state={state} prefix="Ego Lite " />
      <p className="min-w-0 text-xs text-muted-foreground [text-wrap:pretty]">
        {state === 'missing' ? t('会直接交给 {0}，只能读公开网页。', cli) : t('读不到时再交给 {0}（仅公开网页）。', cli)}
      </p>
      <div className="ms-auto flex items-center gap-1">
        {state === 'missing' && (
          <Button type="button" size="xs" variant="outline" isPending={detecting} disabled={detecting} onClick={onDetect}>
            {detecting ? t('正在检测…') : <><RotateCw aria-hidden="true" />{t('重新检测')}</>}
          </Button>
        )}
        {onOpenSettings && (
          <Button type="button" size="xs" variant="ghost" onClick={() => setConfirming(true)}>
            <Settings2 aria-hidden="true" />{t('网页读取设置')}
          </Button>
        )}
      </div>
      {confirming && onOpenSettings && (
        <Dialog open onOpenChange={open => { if (!open) setConfirming(false) }}>
          <DialogContent size="sm" showCloseButton={false}>
            <DialogHeader>
              <DialogTitle>{t('打开网页读取设置')}</DialogTitle>
              <DialogDescription className="[text-wrap:pretty]">{t('打开设置后，需求编辑窗口会关闭。已填写但未保存的内容不会保留。')}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setConfirming(false)} autoFocus>{t('取消')}</Button>
              <Button type="button" variant="secondary" onClick={() => { setConfirming(false); onOpenSettings() }}>{t('关闭并打开设置')}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
