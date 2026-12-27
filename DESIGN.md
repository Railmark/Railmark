# Railmark 设计规范

更新：2026-12-24 · 全局双母版体系、6 主题表格标尺与已确认模块规范

## 方向

以克制、无硬网格线的桌面工程工作台为核心：通过统一的「同底工作台 / 全景浮动岛」双母版、HeroUI v3 语义代币与极简胶囊控件，支撑跨模块一致的浏览、深度编辑与批量巡检体验。

## 品牌资产（不动）

- **用户确认**　沿用 Railmark 现有 HeroUI v3 组件体系、产品字标、工作区字体与深浅主题，图标与文字共同传达状态。
- **用户确认**　基础主题保留六套配色：`github-light`、`mist-light`、`paper-light`、`linear-dark`、`mist-dark`、`ink-dark`（定义于 `styles/themes/`），搭配暮紫、绯霞、青柠、枫红、海湾、松石六套预设主色与自定义 HEX 主色（`styles/themes/_accents.scss`、`lib/appearance-options.ts`）。
- **用户确认**　侧栏支持「研发动态」「进度速览」「项目层级」三种布局；切换布局不改变主色，切换主色不改变布局。

## 全局双母版体系（`同底工作台 studio` ⇄ `全景浮动岛 island`）

- **用户确认**　全站视图母版统一收口在「偏好设置 → 外观与主题」（`lib/page-archetype.ts`、`components/workspace/shell/archetype-settings.tsx`、`components/workspace/shell/appearance-settings-panel.tsx`），支持全局默认切换与按模块例外微调（`pool`、`workflows`、`projects`、`squads`、`members`、`staffing`、`bots`）。
- **用户确认**　禁止在各业务菜单顶栏散落单独的布局模式下拉框（原 `小团队` 目录/分组切换与编排流布局切换已移除）。
- **工程实现（Agent 推断）**　全局母版键为 "railmark.page-archetype.v1"（默认 `studio`），模块例外键为 "railmark.page-archetype-overrides.v1"，通过 `railmark:appearance-options` 与 `storage` 事件实时同步至所有页面。

## 语义角色、形状与动效

变量集中定义于 `styles/_tokens.scss`、`styles/_table-island.scss`、`styles/_base.scss`、`styles/_motion.scss` 并由 `styles/workspace.scss` 统一导出。

- **用户确认**　全景浮动岛与 HeroUI `<Table variant="primary">` 统一使用 6 主题校准标尺：外托盘 `20px` 圆角、`4px` 内边距、底色固定采用较 `--surface-canvas` 与 `--surface` 下沉一阶的 `--table-tray-bg` 与发丝边框 `--table-tray-border`（严禁暗色主题下使用亮于表体的 `--surface-secondary` 造成亮外圈反差）；内表体 `16px` 圆角裁切 `--surface`；单元格分隔使用 `--table-cell-divider`；悬停 `--table-row-hover` 与选中 `--table-row-selected`、`--table-row-selected-hover` 均采用不透明混合色且**不加左侧 `3px` 竖条**。
- **用户确认**　右侧配套检视面板统一使用同材质 `20px` 托盘容器 `components/workspace/shared/floating-island-tray.tsx`（`FloatingIslandSplit`、`FloatingInspectorTray`）。
- **用户确认**　圆角与控件：按钮、页签、搜索框、筛选器、状态与分支胶囊统一使用 `9999px` 全胶囊圆角；面板、伴随岛、编辑凹槽与画布节点统一使用 `--rm-radius-xl` / `18px–20px` 圆角。
- **用户确认**　`open-bot-avatar` 3D 机器人头像**禁止在外侧套边框环**；全局采用极细无轨道悬浮滚动条（`--scrollbar-thumb`、`--scrollbar-thumb-hover`、`--scrollbar-thumb-active`、`--scrollbar-track`）。
- **用户确认**　面板、选中、悬停与 Diff 语义变量（`--board-accent`、`--board-link`、`--board-panel`、`--board-hover`、`--board-selected`、`--diff-insert-bg`、`--diff-delete-bg`、`--diff-insert-gutter`、`--diff-delete-gutter`）由 `styles/_tokens.scss` 全局提供，业务模块不重复分叉定义。
- **用户确认**　行内高危操作常驻 `--muted` 低对比显示，悬停、键盘聚焦或处理中转为 `--danger-soft-foreground` 与 `--danger-soft`；低频辅助编辑图标维持悬停与聚焦显隐。
- **工程实现（Agent 推断）**　共享 Sass Mixin（`focus-ring`、`field-focus`、`surface-lift`、`cjk-text`）位于 `styles/_mixins.scss`。键盘焦点环统一锚定 `--focus`，可比较数字与计数列统一启用 `tabular-nums`，中文说明启用 `cjk-text`。
- **工程实现（Agent 推断）**　动效统一使用 `--ease-workspace`、`--ease-exit` 及 `--dur-press`、`--dur-micro`、`--dur-panel`、`--dur-exit`、`--dur-reduced`。`@media (prefers-reduced-motion: reduce)` 剥离位移、缩放、旋转与循环动画，保留 `--dur-reduced` 原位透明度与色彩过渡。

## 可用组件与同底工作台规范

- `components/workspace/shell/workspace-header-layout.tsx`：单行 `44px–46px` 复合顶栏（`WorkspaceHeaderSlot`），统一承载面包屑、全胶囊页签与主操作。
- `components/workspace/shared/list-detail-split.tsx`：左右分栏统一使用 `seamless` 模式——目录顶栏右侧常驻 `«`/`»` 按钮（`SeamlessPaneToggle`），中间拖拽区仅保留居中 `3.5×26px` 短胶囊抓手（`.handlePill`），**禁止绘制贯穿高度的分割竖线**；按页面分别记住宽度与开合状态（`pool`、`squads`、`projects`、`members`、`staffing`、`bots`）。
- `components/ui/table.tsx`：HeroUI v3 `Table` 封装与 `SortableColumnHeader` 排序列头，配合 `styles/_table-island.scss` 自动应用 `20px` 凹槽托盘样式。
- `components/workspace/shared/floating-island-tray.tsx`：`FloatingIslandSplit`（容器窄于 `52rem` 自动堆叠）与 `FloatingInspectorTray`（`20px` 托盘 + `16px` 内胆卡）。
- `components/ui/button.tsx`、`components/ui/card.tsx`、`components/ui/textarea.tsx`、`components/ui/dialog.tsx`、`components/ui/calendar.tsx`、`components/editors/version-date-picker.tsx`：通用 HeroUI v3 封装与日期选择器。

## 分模块已确认形态

### 需求池（`components/workspace/pool/`）

- **用户确认**　需求正文描述优先于宽表列表；`studio` 母版（`P1`）采用无界同底分栏、中央阅读/新建流与右侧 `296px` 排期伴随岛（`components/workspace/pool/pool-reader.tsx`、`components/workspace/pool/pool-planner.tsx`）。
- **用户确认**　`island` 母版默认采用 `R3` 宽幅内联双栏文档阅读大岛：左侧可折叠 `240px` 轻量队列（`components/workspace/pool/pool-r3-queue.tsx`）+ 右侧 `20px` 托盘内 `72%` 纯净正文流与 `28%` 属性/入版排期栏（`components/workspace/pool/pool-r3-reader.tsx`）；仅在点击「批量调整」时原地切换为 HeroUI `<Table selectionMode="multiple">` 多选排序表（`components/workspace/pool/pool-batch-table.tsx`）。
- **用户确认**　「状态看板」与「日历」共享筛选且跨母版切换保留当前状态；相邻版本排期行选中与悬停底色相隔 `4px`；千条需求首批渲染控制在 `50` 行以内。

### 编排流（`components/workspace/team/team-workflow-canvas.tsx`）

- **用户确认**　始终挂载全宽全高 `20px` 点阵 ReactFlow 画布（`components/workspace/shell/workspace-content.tsx` 与 `components/workspace/shell/workspace-app.tsx` 全高链路），配合无外圈 3D Bot 阶段卡（`components/workspace/team/workflow-node.tsx`）、左下可折叠悬浮工具坞（`components/workspace/team/workflow-toolbar.tsx`）与右侧全胶囊可折叠属性面板（`components/workspace/team/workflow-inspector.tsx`）。
- **用户确认**　`studio` 对应 `W3-1` 左上可折叠悬浮流目录岛，`island` 对应 `W3-2` 顶部可折叠 3D Bot 横向胶片画廊（`components/workspace/team/workflow-switcher.tsx`），初始视口自动避让已展开的抽屉与检查器。

### 本地项目、团队与 Bot 机器

- **用户确认**　`本地项目`（`components/workspace/project/`、`components/workspace/git/`）：单行 `46px` 复合顶栏切换「项目目录」「版本矩阵」「Git 工作区」。项目目录支持 `studio`（`P1`）⇄ `island`（`P3` HeroUI 排序 `<Table>` + `368px` 检视岛）；版本矩阵采用 `20px` 托盘表格 + `352px` 交叉明细岛；Git 工作区采用单行胶囊上下文条与三栏无框凹槽。
- **用户确认**　`小团队`、`成员名册`、`人员与版本`、`Bot 机器`（`components/workspace/team/`）均提供 `studio` ⇄ `island` HeroUI 排序 `<Table>` 双母版；Bot 编辑器底部执行器采用 `B1` 凹槽贴边底栏融入编辑井；`我的工作` 已从 `团队与成员` 独立为一级侧栏导航项（`components/workspace/sidebar/sidebar.tsx`）。

### 需求详情与人工交接（`components/workspace/requirement/`）

- **用户确认**　保留 B 稿队列/中央详情/右侧属性结构、C 稿横向交接时间线（`components/workspace/requirement/handoff-timeline.tsx`）与 A 稿结论优先原则；产品确认人、研发接收人与操作人明确区分，历史版只读，退回按独立问题 ID 与修订号追踪差异（`lib/planning/handoff.ts`、`lib/planning/questions.ts`）。
- **用户确认**　手机优先展示标题、交接时间线、当前结论与主操作，队列和属性按需展开为抽屉。

### 协作空间（`components/workspace/collab/`）

- **用户确认**　会话标题显示当前步骤与责任人。点击进度进入只读编排画布，可从节点定位原消息。文档批注贴近对应段落，题单定位只短暂强调卡片本身。
- **用户确认**　Bot 头像靠消息左下方，名称和时间在正文上方。群聊、流程回复和咨询共用输入区。发送前标明接收对象与附件范围，咨询进度跟随本轮消息，取消后保留已收到的回答。

## 样板页面

- `components/workspace/shell/archetype-settings.tsx`：全局双母版切换与按模块例外覆盖样板。
- `components/workspace/pool/requirement-pool.tsx`：`P1` 同底工作台与 `R3` 文档优先 + 按需批量 HeroUI `<Table>` 样板。
- `components/workspace/team/team-workflow-canvas.tsx`：`W3-1` / `W3-2` 全宽全高点阵画布样板。
- `components/workspace/project/project-library.tsx`：单行顶栏 + 项目目录双母版 + 版本矩阵 + Git 工作区样板。
- `components/workspace/team/team-bots-panel.tsx`：无边框 3D Bot 头像与 `B1` 贴边执行器底栏样板。

## 不要做

- **用户确认**　不要在各业务页面顶栏再添加独立的「布局切换 / 分组模式」下拉框。
- **用户确认**　不要在 `studio` `seamless` 分栏中绘制贯穿高度的 `1px` 竖分割线或整列焦点框。
- **用户确认**　不要在暗色主题的 `<Table variant="primary">` 外托盘上使用亮于表体的 `--surface-secondary`，也不要在选中行左侧绘制 `3px` 竖条。
- **用户确认**　不要在 `open-bot-avatar` 3D 机器人头像外侧套边框环。
- **用户确认**　不要在 `.scss` 中编写 `@apply` 或超出 300 行单文件上限（`npm run check:source`）。

## 待迁移

- `components/workspace/team/my-work-page.tsx`：`我的工作` 正在按双母版体系进行方案确认与迁移。
- `components/workspace/dashboard/dashboard.tsx`：`版本工作台` 正在按双母版体系进行方案确认与迁移（现有单行顶栏与风险区规范仍有效）。
