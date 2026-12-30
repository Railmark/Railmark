'use client'

import { t } from '@/lib/i18n'
import { useIsDesktopRuntime } from '@/lib/cloud/runtime'
import { Alert } from '@heroui/react/alert'
import { ArrowLeft, Globe, RefreshCw } from 'lucide-react'
import { SectionHeader } from '../workspace/shared/section-header'
import { browserSettingsHeadingId } from '../workspace/shell/use-ai-settings-route'
import { Button } from '../ui/button'
import { Card } from '../ui/card'
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '../ui/item'
import { useAutomationConfiguration } from './automation-settings-state'
import { EgoStatus, egoState } from './ego-status'

const installSteps = [
  '在这台 Mac 上安装 Ego Lite 应用。',
  '打开 Ego Lite 并完成首次引导，它会安装 ego-browser 命令。',
  '在 Ego Lite 里登录需要读取的网站，例如云效。',
  '回到这里点「重新检测」。',
] as const

export function BrowserSettingsPage({ onBack, embedded = false }: { onBack: () => void, embedded?: boolean }) {
  const desktop = useIsDesktopRuntime()
  const { capabilities, detecting, detectionError, detect, providerLabel } = useAutomationConfiguration()
  const state = egoState({ ego: capabilities?.ego, detecting, error: detectionError })
  const cli = providerLabel || t('默认 CLI')

  return (
    <section
      aria-labelledby={embedded ? undefined : browserSettingsHeadingId}
      aria-label={embedded ? t('网页读取设置') : undefined}
      className={embedded
        ? 'rm-enter w-full space-y-3 rounded-[18px] border border-[var(--wb-border,var(--border-subtle))] bg-[var(--wb-shell,var(--surface))] p-4 sm:p-5'
        : 'rm-enter max-w-4xl space-y-5'}
    >
      {!embedded && (
        <header className="space-y-1.5 border-b border-separator pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 id={browserSettingsHeadingId} tabIndex={-1} className="text-[length:var(--text-heading-page)] font-semibold tracking-tight outline-none">
              {t('网页读取')}
            </h1>
            <Button type="button" variant="ghost" size="xs" onClick={onBack} className="text-muted hover:text-foreground">
              <ArrowLeft aria-hidden="true" />{t('返回工作区')}
            </Button>
          </div>
          <p className="text-xs text-muted [text-wrap:pretty]">{t('导入钉钉以外的链接时，用这里的浏览器读取页面正文。')}</p>
        </header>
      )}
      <section aria-labelledby="browser-tools-heading" className="space-y-2.5">
        <SectionHeader
          id="browser-tools-heading"
          title={embedded ? t('文档网页读取（Ego Lite）') : t('浏览器')}
          actions={
            <Button type="button" variant="ghost" size="sm" className="text-muted hover:text-foreground"
              isPending={detecting} disabled={detecting || !desktop} onClick={() => { if (desktop && !detecting) void detect() }}>
              {detecting ? t('正在检测…') : <><RefreshCw aria-hidden="true" />{t('重新检测')}</>}
            </Button>
          }
        />
        {!desktop ? <p className="text-xs text-muted">{t('请在桌面端检测和管理本机工具。')}</p> : embedded && (
          <p className="text-xs text-muted [text-wrap:pretty]">
            {t('导入需登录的外部链接时优先复用 Ego Lite 登录态，不可用时回退公开 CLI 或手动粘贴正文。')}
          </p>
        )}
        <Card variant="default" className="gap-0 overflow-hidden border border-[var(--wb-border,var(--border))] bg-[var(--wb-card,var(--surface))] p-0 shadow-none">
          <ItemGroup className="gap-0">
            <Item role="listitem" size="sm" className="gap-3 rounded-none border-0 px-3.5 py-3">
              <ItemMedia className="self-start pt-0.5 text-muted"><Globe aria-hidden="true" className="size-4" /></ItemMedia>
              <ItemContent className="min-w-36 gap-1">
                <ItemTitle>Ego Lite</ItemTitle>
                <ItemDescription className="line-clamp-none text-muted [text-wrap:pretty]">
                  {state === 'ready'
                    ? <>{t('使用 Ego Lite 里的登录状态读取页面。每次读取新开一个临时任务空间，读完')}<span className="whitespace-nowrap">{t('自动关闭')}</span>{t('，不影响你正在用的窗口。')}</>
                    : t('用来读取需要登录的页面，比如云效需求。Railmark 不保存任何网站令牌。')}
                </ItemDescription>
              </ItemContent>
              <ItemActions className="ms-auto self-start">
                <EgoStatus state={state} />
              </ItemActions>
            </Item>
          </ItemGroup>
        </Card>
        {state === 'error' && (
          <Alert status="danger">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>{t('无法检测 Ego Lite')}</Alert.Title>
              <Alert.Description className="wrap-anywhere">{detectionError}</Alert.Description>
            </Alert.Content>
          </Alert>
        )}
        {state === 'missing' && (
          <Alert status="warning">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>{t('未检测到 Ego Lite，需要登录的页面会读不到')}</Alert.Title>
              <Alert.Description>
                <ol className="mt-1 list-decimal space-y-0.5 ps-5">
                  {installSteps.map(step => <li key={step}>{t(step)}</li>)}
                </ol>
              </Alert.Description>
            </Alert.Content>
          </Alert>
        )}
      </section>
      {!embedded && (
        <section aria-labelledby="browser-order-heading" className="space-y-2">
          <SectionHeader id="browser-order-heading" title={t('读取顺序')} />
          <ol className="list-decimal space-y-1 ps-5 text-sm text-muted">
            <li>{t('Ego Lite 打开链接读取正文；页面要求登录或显示为错误页时直接提示，不再往下尝试。')}</li>
            <li>{t('Ego Lite 不可用或没读到时，交给')} {cli}{t('，只能读公开网页。')}</li>
            <li>{t('都读不到时，复制正文改用「粘贴正文」。')}</li>
          </ol>
        </section>
      )}
      <p role="status" className="sr-only">{state === 'ready' ? t('Ego Lite 已就绪') : state === 'missing' ? t('未检测到 Ego Lite') : ''}</p>
    </section>
  )
}
