import { useEffect, useRef } from 'react';
import { events } from '../../../lib/mygo';
import { useWorkspace } from '../../../lib/workspace-store';

// 与 tray.go 里的 trayOpenCurrentVersion / trayNewRequirement 一致。
const openCurrentVersion = 'open-current-version';
const newRequirement = 'new-requirement';

interface TrayActions {
  /** 版本、需求或项目的编辑面板是否打开。 */
  editorOpen: boolean;
  showWorkspace: (action: () => void) => void;
  showVersion: (id: number) => void;
  openNewRequirement: () => void;
}

// 与 store 的 reload 一致：当前版本仍存在就用它，否则用上次打开的版本，再否则用列表第一个。
function currentVersionId(): number {
  const { data, versionId } = useWorkspace.getState();
  if (!data) return 0;
  if (data.versions.some((item) => item.id === versionId)) return versionId;
  if (data.versions.some((item) => item.id === data.lastVersionId)) return data.lastVersionId;
  return data.versions[0]?.id ?? 0;
}

function runTrayAction(action: string, handlers: TrayActions): void {
  const id = currentVersionId();
  // 空工作区也可新建待排期需求。
  if ((!id && action === openCurrentVersion) || handlers.editorOpen || document.querySelector('[role=dialog], [role=alertdialog]')) return;
  if (action !== openCurrentVersion && action !== newRequirement) return;
  handlers.showWorkspace(() => {
    if (action === openCurrentVersion) {
      handlers.showVersion(id);
      return;
    }
    if (useWorkspace.getState().versionId !== id) handlers.showVersion(id);
    handlers.openNewRequirement();
  });
}

/** 响应菜单栏菜单项：打开当前版本、新建需求。 */
export function useTrayActions(actions: TrayActions): void {
  const latest = useRef(actions);
  latest.current = actions;
  const pending = useRef('');
  const loaded = useWorkspace((state) => !!state.data);

  useEffect(() => {
    try {
      return events.trayAction.on((action) => {
        if (!useWorkspace.getState().data) {
          pending.current = action;
          return;
        }
        runTrayAction(action, latest.current);
      });
    } catch {
      return;
    }
  }, []);

  useEffect(() => {
    if (!loaded || !pending.current) return;
    const action = pending.current;
    pending.current = '';
    runTrayAction(action, latest.current);
  }, [loaded]);
}
