# Railmark 项目工程与视觉规范

## 硬性工程约束

1. **单文件行数上限（`<= 300` 行）**：`npm run check:source` 会检查所有 `.go`、`.ts`、`.tsx`、`.jsx`、`.mjs`、`.css`、`.scss`、`.sql` 文件，新增或修改文件必须控制在 300 行以内，推荐按职责拆小到 220 行以内。
2. **目录模块化拆分**：`components/workspace/` 必须按业务模块归入子目录（`shell/`、`sidebar/`、`dashboard/`、`version/`、`requirement/`、`delivery/`、`git/`、`project/`、`shared/`），禁止在 `components/workspace/` 根目录平铺堆放文件。
3. **SCSS 样式架构与 HeroUI v3**：
   - 全局样式代币、基础覆盖与动效规律沉淀在 `styles/_tokens.scss`、`_base.scss`、`_motion.scss` 并由 `styles/workspace.scss` 统一导出，局部样式使用模块级 `*.module.scss`（Dart Sass `@use` 语法，不在 `.scss` 中写 `@apply`）。
   - 保持 HeroUI v3 默认主题与语义 token（`--background`、`--surface`、`--default`、`--border`、`--muted`、`--danger`、`--focus` 等）；**优先使用 HeroUI v3 原生组件（`Card`、`Tabs`、`Chip`、`Checkbox`、`Button`、`ListBox`、`Table` 等）及其默认圆角，不手写自定义容器或控件替代。**
4. **验证底线**：修改前后端代码或样式后，需通过 `npm run generate`、`npm run ci` 与 `npm run build:web`（若 `next build` 改动了 `next-env.d.ts` 需还原）。

## UI 与动效改动原则

凡是修改样式、布局、空状态、内容呈现或交互动效，必须先读取并严格遵循以下三个 `oil*` 技能：
- `~/.agents/skills/oil-ui-pro/SKILL.md`
- `~/.agents/skills/oil-motion-effect/SKILL.md`
- `~/.agents/skills/oil-art-landing/SKILL.md`

### 设计与交互最优解标准

在遵循上述 `oil*` 技能与既有 HeroUI v3 约束的前提下，所有 UI、布局、组件与动效实现必须额外满足以下高标准：

1. **默认深度打磨，不交初稿**：默认按最终交付标准完成一轮完整自查、状态补全与细节精修，不把肉眼可见的对齐、层级或交互瑕疵留到后续回合。遇到方案有明显高下之分时，按**最少操作步数、最低认知负荷、最强空间连贯性、可逆性**选择最优解，并在必要时用 2–3 句说明取舍。
2. **逐 Section 独立最优，严禁虎头蛇尾**：每一个 section、侧栏、底栏、工具条、弹窗与空状态都必须独立达标——主次层级清晰（≤ 3 级）、对齐精准、留白有呼吸感、视觉重心明确；拒绝满屏同质化“卡片套卡片”堆砌，保证同一页面不同区块既有节奏变化又共用同一套间距、圆角、字号与分割线标尺。
3. **交互最优解优先于组件堆砌**：能原地完成（inline edit / popover / 原位展开）的，不无故弹大 Modal 打断上下文；选项 ≤ 4 个优先直接可见（Tabs / Segmented / Toggle），不藏进下拉菜单；单区块最多 1 个 Primary CTA；高频路径支持键盘操作与焦点闭环；破坏性操作优先可撤销或就地确认。
4. **视觉和谐与全状态闭环**：不强套固定外部模板，以当前页面场景下的**和谐、克制、比例均衡与整体统一**为最高审美准则；每个交互件与区块必须落地完整状态（`default / hover / active / focus-visible / selected / disabled / loading / empty / error`）并兼容极值文本（超长截断/换行、0 条、大数据量）；动效服务于空间因果与手感反馈，零硬切、零挤压、零无意义装饰动画。
5. **实机眼见为实**：涉及样式或动效的改动不得仅凭编译通过宣告完成；必须逐个 section 实机截屏检查桌面与窄屏下的对齐、对比度、溢出及关键交互态/动效帧，发现问题当轮修净再交付。
