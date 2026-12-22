# Railmark 需求详情设计规范

2026-12-17 · D 稿 · 适用于需求详情及产品与研发的人工交接

## 样图

[桌面深色](docs/review/requirement-detail-d/desktop.webp) · [桌面浅色](docs/review/requirement-detail-d/light-1440.png) · [手机](docs/review/requirement-detail-d/mobile.webp) · [退回历史](docs/review/requirement-detail-d/history-390.png)

样图使用演示数据。页面结构以 D 稿为准，成员、交接轮次、时间和可执行操作取自当前工作区。

## 方向与品牌资产

- **用户确认**　保留 B 稿的需求队列、中央详情、右侧属性与交接记录。切换需求时，选中行和详情指向同一需求。
- **用户确认**　保留 C 稿的横向交接时间线。选中轮次下方展示该轮内容，当前位置和已确认状态分别标示。
- **用户确认**　沿用 A 稿的结论优先原则。先读有效答案，再按需查看旧意见、差异和逐条操作记录。
- **用户确认**　视觉沿用 Railmark 现有 HeroUI 体系。保留产品字标、工作区字体与深浅主题，图标与文字共同传达状态。

## 交接与回看

- **用户确认**　产品确认人、研发接收人和操作人分别标明角色与身份。查看历史版时只读，可直接回到当前版。只有具有权限且结论有效时才显示「继续研发」。
- **用户确认**　暂存、正式确认和已失效的结论分开显示。退回后按独立问题 ID 与修订号对应问题和答案，保留未变问题的答案来源。修改过的问题展示差异和旧答案，重新确认前不算作有效结论。
- **用户确认**　手机优先展示需求标题、交接时间线、当前结论和主操作。队列和属性按需展开，收起属性后仍能看清确认人角色。

## 工程对照

以下为现有代码与 D 稿的对应关系，供实现和验收时核对。样图中的三个版本和两条问题只是示例。

| D 稿元素 | 项目来源 | 使用方式 |
| --- | --- | --- |
| 主题与排版 | `app/globals.css`、`styles/_tokens.scss`、`styles/_theme.scss` | 复用语义色、字号、圆角、间距、阴影与动效变量，跟随当前主题 |
| 按钮、卡片、输入框、弹窗 | `components/ui/button.tsx`、`components/ui/card.tsx`、`components/ui/textarea.tsx`、`components/ui/dialog.tsx` | 复用 HeroUI 封装、焦点与禁用态，每个操作区只突出一个主动作 |
| 需求选择与属性 | `components/workspace/requirement/requirement-detail.tsx`、`components/workspace/requirement/requirement-properties.tsx` | 沿用现有导航、未保存保护、发布只读与人员选择 |
| 时间线与记录 | `lib/planning/handoff.ts`、`components/workspace/requirement/handoff-history.tsx` | 按需求和交接版次归组，保留每次暂存、退回、转交、确认和继续的记录 |
| 结论与变更 | `lib/planning/questions.ts`、`components/workspace/requirement/handoff-result.tsx`、`components/workspace/requirement/handoff-diff.tsx` | 区分交接版次与问题修订，按问题 ID 对比，检验历史、当前与过期状态 |

## 验收要点

- **用户确认**　同一份交接数据在本地、桌面和云端保持一致，提交时校验问题 ID 与预期修订。调序、部分退回、并发修改和过期页面均须覆盖。
- **用户确认**　所有确认、转交和继续操作由人发起。预览中的模拟接收人、重置演示和固定时间不得进入业务流程。

## 正式样板

[需求详情实拍](docs/review/requirement-detail-d/app-desktop.webp) · [手机回看实拍](docs/review/requirement-detail-d/app-history.webp) · [实施验收](docs/review/2026-12-17-requirement-detail.md)

- **工程实现（Agent 推断）**　`components/workspace/requirement/detail-layout.tsx` 按可用宽度放置队列和属性栏，在窄屏切换为 HeroUI 抽屉。保留现有工作区外壳与可编辑属性。
- **工程实现（Agent 推断）**　`components/workspace/requirement/requirement-queue.tsx` 按同一版本、同一父级组织需求。每页最多 50 项，搜索覆盖整个队列。
- **工程实现（Agent 推断）**　`components/workspace/requirement/handoff-timeline.tsx` 按版次定位快照。交接记录逐条保留，旧版只读，回看期间保留当前版未提交的输入。

## 首页版本工作台 · F 稿

- **用户确认**　保留工作区导航，工作台在同一行提供版本列表、发布排期和业务看板。默认进入发布排期，页面采用比 F 稿原型更紧凑的字号和间距。
- **用户确认**　三个视图共享可折叠风险区。风险卡列出版本负责人、需求经办人、未完成项与进度。定位到相应版本后，可切换视图继续核对同一范围。
- **工程实现（Agent 推断）**　仅对工作台采用 12px 正文、11px 辅助信息、13–15px 标题和 40–44px 排期行。手机固定版本列，风险区默认收起。面板和控件跟随当前 HeroUI 主题。
- **工程实现（Agent 推断）**　按本机账号和空间记住视图偏好。筛选、月份、版本选择和风险区开合保留在当前工作区会话。完整需求详情沿用工作区的返回与焦点恢复逻辑。
- **工程实现（Agent 推断）**　完成数与总数按所选业务的主需求计算。未完成清单排除已完成与已取消项。只有标记为有风险或延期的进行中版本进入风险区。缺少一端日期时仅绘制已知节点，两端缺失时保留未排期行。

对应组件位于 `components/workspace/dashboard/`。日期区间、跨月裁剪和业务范围计算见 `components/workspace/dashboard/dashboard-data.ts`，行为测试见 `tests/browser/dashboard.browser.test.tsx` 与 `tests/unit/dashboard.unit.test.ts`。

## 需求池 · 融合稿

- **用户确认**　沿用 B 的评审队列与右侧审阅区。C 的版本时间轴同时用于单条安排、批量调整和新建。D 的状态看板与 E 的双周日历共享当前筛选。
- **用户确认**　新建需求复用审阅区域，保留队列上下文。相邻版本选中和悬停时底色相隔 4px，行内文字、刻度和连续点击范围保持不变。
- **工程实现（Agent 推断）**　需求池与版本工作台同级。默认查看未完成需求，按待排期、已入版分组。所属版本取自版本关联，日历取自需求计划日，版本发布日期只作为里程碑。
- **工程实现（Agent 推断）**　窄屏在队列和审阅之间切换，底部的「查看越界选项」定位到处理区。保存前确认越界日期的处理方式。只有在修订未变化且能一次恢复原值时提供调整撤销。

实现见 `components/workspace/pool/`。交互回归见 `tests/browser/pool-fusion.browser.test.tsx` 与 `tests/browser/requirement-pool.browser.test.tsx`。

## 本地项目与工作区外观

- **用户确认**　「本地项目」采用 B 的目录与详情、C 的版本矩阵、D 的 Git 工作区。一个项目可关联多个进行中版本。同一视图范围内切换时要能核对同一个项目。
- **用户确认**　工作区设置提供研发动态、进度速览、项目层级三种侧栏布局。暮紫、绯霞、青柠、枫红、海湾、松石和自定义主色对每种布局都可用。切换布局不改变主色，切换主色不改变布局。
- **用户确认**　基础主题增加纸白和墨黑。主色可用色盘或六位 HEX 设置，亮暗模式分别调整明度，六款主题预览跟随主色变化。
- **工程实现（Agent 推断）**　未选择时显示项目层级，主色沿用原基础主题。布局与主色各自保存在本机，支持恢复主题默认色。亮暗模式按可读性调整强调色明度，成功、警告和错误继续用语义色。
- **工程实现（Agent 推断）**　研发动态按本地时间统计七天内主需求最后一次更新的分布。进度速览按置顶和版本排序展示进行中版本。项目层级使用实际父目录、项目和工作区成员，保留空间切换器。
- **工程实现（Agent 推断）**　项目目录可搜索、按状态筛选、按父目录分组和组内排序。矩阵只计主需求，同一项目的多个交付目录不重复计数。横线代表未关联，零分子代表尚未完成。窄屏下仓库列固定，横向滚动限定在矩阵内。
- **工程实现（Agent 推断）**　Git 工作区仅在本机目录可用时读取提交和文件。浏览分支和实际检出分开，沿用既有 Git 操作审核和冲突确认。分支图只标记可从提交与引用数据核实的关系。

入口见 `components/workspace/project/project-library.tsx`、`components/workspace/sidebar/sidebar.tsx` 和 `components/workspace/shell/appearance-settings-panel.tsx`。主色定义在 `styles/themes/_accents.scss`，本机偏好见 `lib/appearance-options.ts`。

## 团队与成员 · 目录与折叠

- **用户确认**　「小团队」与「成员」共用「团队与成员」侧栏入口。小团队提供团队目录和分组折叠两种视图，在页签同一行切换。
- **工程实现（Agent 推断）**　默认使用团队目录，右侧展示该组的成员、Bot 与默认编排流。分组折叠允许同时展开多个团队，搜索时展开匹配组，清空后恢复原展开状态。布局偏好保存在本机，切换布局保留搜索和当前团队。
- **工程实现（Agent 推断）**　目录选中态使用工作区强调底色，悬停使用面块变化，键盘焦点单独描边。窄屏按团队列表、团队详情顺序查看，返回时回到原团队。没有团队、没有搜索结果、组内没有成员或 Bot 时分别展示相应状态。

实现见 `components/workspace/team/team-organization.tsx`、`components/workspace/team/team-squads-panel.tsx` 和 `components/workspace/team/squad-views.tsx`。

## 页内列表与详情

- **用户确认**　需求池的评审队列、团队目录和本地项目目录使用相同的分隔线与收起按钮。拖拽分隔线或用方向键调整左栏宽度，双击恢复默认宽度。需求池和本地项目的收起入口在页签旁，小团队入口在目录标题行，开合时保持原位。收起后当前详情铺满可用内容区。
- **工程实现（Agent 推断）**　三处分别在本机保存宽度和开合状态。窗口变窄时优先保证详情可读，恢复宽屏后使用原宽度。窄屏沿用列表与详情切换。筛选无可读详情时显示列表或空态。

## 样式底层、焦点与动效约定

- **用户确认**　所有样式优化保持既有视觉气质与三种侧栏布局不变，不跨页重做品牌资产或色板。
- **用户确认**　面板、选中与悬停语义变量（`--board-accent`、`--board-link`、`--board-panel`、`--board-hover`、`--board-selected`）以及 Diff 语义变量（`--diff-insert-bg`、`--diff-delete-bg`、`--diff-insert-gutter`、`--diff-delete-gutter`）在 `styles/_tokens.scss` 全局定义，业务模块不重复分叉定义。
- **用户确认**　行内高危操作（如成员移除、Bot 移除）常驻 `--muted` 低对比显示，悬停、键盘聚焦或处理中转为 `--danger-soft-foreground` 与 `--danger-soft`，不再以不一致透明度弱化；低频辅助编辑图标维持悬停与聚焦显隐。
- **工程实现（Agent 推断）**　共享 Sass Mixin（`focus-ring`、`field-focus`、`surface-lift`、`cjk-text`）沉淀在零 CSS 输出的 `styles/_mixins.scss` 并由 `styles/_tokens.scss` 转发。所有键盘焦点环统一锚定 `--focus`（外描边或列表内描边），输入凹槽与内嵌搜索框统一使用 `field-focus`，不用 `--board-accent` 替代 `--focus`。
- **工程实现（Agent 推断）**　全站过渡与入场统一使用 `--ease-workspace`、`--ease-exit` 及 `--dur-press`、`--dur-micro`、`--dur-panel`、`--dur-exit`、`--dur-reduced`。侧栏与折叠区收起时内容在 `--dur-press` 内先淡出，展开时微延迟淡入，不对 `[data-slot='sidebar-gap']` 注入过渡。`@media (prefers-reduced-motion: reduce)` 仅剥离位移、缩放、旋转与无限循环动画，保留 `--dur-reduced` 原位透明度与色彩过渡。
- **工程实现（Agent 推断）**　可比较数字与计数列统一启用 `tabular-nums`；中文说明与画布节点文本启用 `cjk-text` 防行尾悬空标点；需求池筛选胶囊、团队双列标题行、Bot 规则底块与需求详情启动配置面板均以对应模块 SCSS 保持对齐与可读性。
