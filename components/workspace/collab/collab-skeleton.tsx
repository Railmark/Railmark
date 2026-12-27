'use client'

import { Skeleton } from '@heroui/react/skeleton'
import { usePageArchetype } from '@/lib/page-archetype'
import { ListDetailSplit, useListPane } from '../shared/list-detail-split'
import layout from './layout.module.scss'
import queue from './queue.module.scss'
import chat from './conversation.module.scss'
import composer from './composer.module.scss'

function Block({ width, height, radius = 999 }: { width: number | string, height: number, radius?: number }) {
  return <Skeleton animationType="none" className={layout.loadingBlock} style={{ width, height, borderRadius: radius }} />
}

function Directory() {
  return <div className={queue.queue}>
    <div className={queue.top}>
      <div className={queue.search}><Block width="55%" height={10} /></div>
      <Block width={24} height={24} />
    </div>
    {[2, 4].map(count => <div key={count} className="mx-[9px] mb-2 flex h-[29px] shrink-0 items-center justify-around rounded-full bg-default">
      {Array.from({ length: count }, (_, i) => <Block key={i} width={54 / count + '%'} height={10} />)}
    </div>)}
    <div className={queue.listBody}>
      {[56, 70, 45, 58, 64, 52].map((width, i) =>
        <div key={i} className={queue.item} data-selected={i === 0}>
          <div className={queue.link}>
            <Block width={36} height={36} />
            <div className={queue.copy}>
              <div className="flex h-[19px] items-center justify-between">
                <Block width={width + '%'} height={12} /><Block width={28} height={9} />
              </div>
              <div className="flex h-[17px] items-center"><Block width="82%" height={10} /></div>
            </div>
          </div>
        </div>)}
    </div>
  </div>
}

export function CollabSkeleton() {
  const island = usePageArchetype('collab') === 'island'
  const pane = useListPane('collab', true)
  return <div className={layout.workspace} data-island={island} data-skeleton-view="collab" aria-hidden inert>
    <ListDetailSplit pane={pane} seamless mobileDetail list={<Directory />}>
      <div className={layout.main}>
        <div className={layout.surface}>
          <div className={chat.chat} style={{ display: 'grid', gridTemplateRows: 'minmax(0, 1fr) auto' }}>
            <div className={chat.head}>
              <div className={chat.title}><Block width={24} height={24} /><Block width={92} height={12} /></div>
            </div>
            <div className={chat.flow} style={{ minHeight: 0, overflow: 'clip', justifyContent: 'end' }}>
              {[51, 32, 64, 36, 62, 37, 72, 42, 58].map((width, i) => <div key={i} className={chat.row} data-human={i % 2 === 1}
                style={{ width: width + '%' }}>
                {i % 2 === 0 && <Block width={32} height={32} />}
                <Block width={i % 2 ? '100%' : 'calc(100% - 41px)'} height={i % 2 ? 42 : 68} radius={16} />
              </div>)}
            </div>
            <div className={chat.footer} style={{ position: 'relative' }}>
              <div className={composer.composer}>
                <div className={composer.well}>
                  <div className="flex h-[22px] items-center"><Block width="32%" height={12} /></div>
                  <div className={composer.toolbar} style={{ minHeight: 32 }}>
                    <Block width={28} height={28} /><Block width={28} height={28} />
                    <div className={composer.owner}><Block width={76} height={10} /></div>
                    <div className={composer.send}><Block width={30} height={30} /></div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </ListDetailSplit>
  </div>
}
