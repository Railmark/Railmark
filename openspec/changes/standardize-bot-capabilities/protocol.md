# 调用协议 v1

[JSON Schema](contracts/v1.schema.json) · [正反例](contracts/cases.json) · [校验脚本](contracts/check.mjs)

## 1. 模型请求、宿主结果和验收回执分别校验

| 入口 | Schema 定义 | 来源 | 接收规则 |
| --- | --- | --- | --- |
| 一次能力调用 | `#/definitions/request` | 模型输出或已冻结的工具步骤 | 只收能力、版本、目标与输入，不收权限、身份、实现、连接、可执行命令 |
| 本机执行结果 | `#/definitions/result` | Go 宿主依据真实执行生成 | 仅作为本机记录。投影后才给模型、其他步骤或团队 |
| 验证器回执 | `#/definitions/receipt` | 独立验证服务 | 先核验调用方和交付身份，再校验内容。模型没有此写入入口 |

顶层 `oneOf` 只用于文档工具。每个入口固定一个定义。Schema 校验结构，另须拒绝重复 JSON 键、无效编码、超长载荷、过深嵌套和多余尾部内容。时间按真实 UTC 日期解析。参数由所选模板二次校验，绝不将结构合法视为已授权。范围外请求不下发。

## 2. 任务示例

同一个查询的定义、实现、本机绑定和使用权限分别管理。下表是一份可供接入者复用的登记样例，实际项目按自己的字段和业务范围配置。

| 登记项 | 本例 | 由谁维护 |
| --- | --- | --- |
| 能力定义 | `db.read@1`，只读，来源必须是 `database` | 宿主目录 |
| 实现声明 | `sqlite` 或 `mysql`，声明支持版本、参数绑定、取消与只读验证方式 | 受信适配器 |
| 逻辑目标 | `orders-test`，测试环境。查询 `order-status` 版本 2 | 工作区负责人 |
| 本机绑定 | 目标修订 3，指定已验证的数据源和查询模板，只保存密钥引用 | 当前设备用户 |
| 查询契约 | 只收一个 `orderId` 字符串，在当前授权业务范围内读取。只返回匹配记录的状态，超过一条视为歧义 | 管理查询模板的人员 |
| Bot 上限 | 测试 Bot 可申请订单测试库的该项查询 | 有配置权限的成员 |
| 节点声明 | 本次核对必需，最多读取一条有效记录，只准在本机比较 | 流程配置者 |
| 运行许可 | 只核对 O-42，授权本轮使用。只向选定模型发比较结论 | 当前设备用户 |

增加另一个数据库驱动时，只新增实现与经过审核的模板映射。换实现需要重新验证本机绑定。执行前的等价候选只能来自同一修订内已验证、已批准且指向同一数据源的集合。由用户将目标从 SQLite 文件改绑为 MySQL 实例属于重新绑定，不能自动切换。

### 同一任务的两步请求

两次请求由同一任务发起，分别审核。订单号来自用户本次输入。网页结果不必先发给模型再转交数据库。

```json
{"version":1,"capability":"web.read","target":"orders-web-test","input":{"view":"order-status","params":{"orderId":"O-42"}}}
```

```json
{"version":1,"capability":"db.read","target":"orders-test","input":{"query":"order-status","params":{"orderId":"O-42"}}}
```

本机成功记录如下。`dataRef` 指向本轮内存中的已裁剪结果，并不授予持有者读取权限。宿主检查调用方、数据用途、目标修订和期限，禁止从其他运行引用。

```json
{"version":1,"callId":"step-2","capability":"db.read","target":"orders-test","status":"ok","source":{"kind":"database","provider":"sqlite","bindingRevision":3,"observedAt":"2026-12-30T10:00:00Z"},"dataRef":"local-2","truncated":false}
```

如果用户只想查看数据库客户端里已显示的结果，则单独请求以下能力。

```json
{"version":1,"capability":"desktop.observe","target":"orders-result-window","input":{"region":"status-cell"}}
```

此时来源为 `window`，不生成 `database` 来源记录。该窗口不能成为查询失败后的自动替代路径。若任务要求实时直查，仍显示“缺少直接查询依据”。

### 可选的单字段传递

当第二步需要用第一步查到的编号时，给一个网页视图和一个数据库查询配置相同的 `lookup-` 前缀标识，例如 `lookup-order`。只在非生产的同一环境启用。两项目标都必须列入同一节点和本机许可。

- 网页返回的是临时 `lookupRef`。模型只能把它放入已绑定的数据库查询参数，不能用猜测的编号替代来源。此类网页结果即便勾选原值共享也不会同时回传原值。
- 本机核对来源、目标修订、最近一次观察及 30 秒期限。只允许单个短标识符。下发查询前单独展示来源、目标和参数，请用户确认。确认后再次核验。缺失、过期、跨环境、撤权或拒绝都不下发。
- 只有受控的网页到本机只读查询方向。窗口、任意外部地址、表单写入及其他 Bot 不能接收该引用。普通 `order-status` 的同单核对沿用用户提供的订单号。

### 单步输入限制

| 动作 | 宿主二次校验 |
| --- | --- |
| `web.read` | 视图绑定站点、路径模板、参数和字段。只用固定代码，禁用通用脚本。只允许经验证的导航、跳转和网络范围 |
| `db.read` | 绑定查询 ID 与版本，要求参数名、类型、对象范围完全对应。例如本例只允许订单号。模板固定表、列及谓词，值参数化，禁止拼接标识符和调用有副作用的函数 |
| `desktop.observe` | 区域属于本机选定进程与窗口。优先使用局部控件树，禁止先取完整桌面再在模型侧裁剪 |
| `web.interact` / `desktop.interact` | `snapshot + ref` 绑定当前目标与版本。`click`、`scroll`、`fill` 分开校验。填写只接收审批范围内的 `valueRef`，解析不到时停止 |
| `repo.read` | 目标由已有项目、分组及分支解析。`read/find` 的相对路径经原受控根目录检查，禁止跨仓、绝对路径和目录逃逸，保留旧 Code Mode 程序 |
| `repo.edit` | 调度目录中的宿主专用能力。没有模型请求分支。只允许服务端以已冻结工作单进入 `EditWorkflow`，模型在该流程内部仍使用既有受限文件工具 |

`web.interact` 和 `desktop.interact` 分别要求同目标的读取或观察权限，不能单独授予盲操作。观察投影仅提供获准控件的临时引用、角色、标签和状态，不交给模型真实浏览器句柄、窗口坐标或全局控制接口。动作后宿主重新观察，原引用失效。图像采集、本机保留及发给图像模型分别检查，无法限制区域就转人工。

### 结果和错误码

| `status` | 含义 | `code` 或数据 |
| --- | --- | --- |
| `ok` | 操作按预期完成 | 来源、时间、`dataRef` 和截断标志。截断值不可当作完整结果 |
| `empty` | 成功读取但没有匹配数据 | 来源与时间，不带伪造值 |
| `denied` | 不允许或输入无效 | `SCOPE_DENIED / INVALID_INPUT / STALE_REF / BUDGET_EXCEEDED` |
| `unavailable` | 不具备执行条件 | `NOT_BOUND / UNAVAILABLE / UNSUPPORTED / LOGIN_REQUIRED / BUSY / NEEDS_REVIEW` |
| `failed` | 已确认失败或无副作用的读取失败 | `TIMEOUT / PROVIDER_ERROR` |
| `canceled` | 已取消且能确认没有未决影响 | `CANCELED` |
| `unknown` | 可能已经生效，尚不能确认 | `EFFECT_UNKNOWN` |

`observedAt` 是采集时间，`businessAt` 是可验证的业务更新时间，未知时省略。错误只显示安全文案。成功记录由宿主按真实绑定写入 `source.kind`、`provider` 和 `bindingRevision`，不采用模型或外部工具自报的来源。

## 3. 从预检到恢复

```mermaid
stateDiagram-v2
    [*] --> Preflight
    Preflight --> Blocked: 范围不符或目标缺失
    Preflight --> Waiting: 等待本机许可或动作确认
    Waiting --> Preflight: 重新核验
    Waiting --> Stopped: 拒绝或撤销
    Preflight --> Reserved: 获得目标使用权和额度
    Reserved --> Dispatched: 记录意图并消费一次性批准
    Dispatched --> Observed: 有可核实结果
    Dispatched --> Unknown: 可能已生效
    Dispatched --> Stopped: 确认未生效并取消
    Unknown --> Observed: 独立查证
    Observed --> [*]
    Stopped --> [*]
    Blocked --> [*]
```

1. Go 从受信会话取主体、设备、空间、任务、流程修订、节点、轮次、Bot 和授权来源。按运行快照限范围，再检查最新收紧规则。缺失配置或未获批准不得创建业务请求。
2. 宿主为声明的业务步骤分配持久 `stepKey`，每次尝试有独立 `callId`。副作用去重依据为作用域、运行、节点轮次、已批准步骤、目标修订和规范化意图。随机模型调用号、控件编号和网络重连不改变业务身份。确需重复同一业务操作要走新的显式计划与确认。
3. 等待人工时释放输入锁与运行槽，按现有规则续租或重新申请。恢复后核验目标、租约、预算和快照。一次性批准绑定操作者、步骤、动作类别、参数内容、目标、快照、修订与过期时间，变化即作废。
4. 互斥范围覆盖同一物理窗口、浏览器上下文或交付副本，不以逻辑别名绕开。多个进程共享设备锁。等待期间不能把未决动作交给第二个 Bot。预算按运行累计，恢复时继承。
5. 下发前原子记录意图、去重键及批准消费。若进程在写记录后退出，恢复时按可能已下发处理。外部系统与本机日志无法共同提交，不能承诺所有操作恰好一次。遇到未知先查实际状态，确认未发生后由用户决定是否发起新尝试。
6. 本机读取结果经独立投影供模型、下游步骤、团队使用。切换账号、撤权或停止后不得产生新的数据外发。已下发的操作只能记录实际结果、待核实或已确定取消，不能用停止覆盖已发生的事实。

## 4. 实现约束

**数据库。** 只读依赖数据源与宿主共同约束。SQLite 用[只读打开](https://www.sqlite.org/uri.html)和固定查询，不允许外部附加库或任意扩展。MySQL 和 PostgreSQL 使用专用最小授权、受限视图、只读事务及查询模板。[MySQL 事务](https://dev.mysql.com/doc/refman/8.4/en/commit.html)与 [PostgreSQL 事务](https://www.postgresql.org/docs/current/sql-set-transaction.html)均有只读限制的例外。不能仅按 SQL 前缀或事务标志放行。每个实现验证权限、取消、行列限制和资源上限。

**网页和桌面。** 在 Ego 阅读路径与隔离交互会话之间显式选择。登录、越界、系统提示停止，不经桌面改控浏览器。测试浏览器要限制真实网络出口、跳转、弹窗、下载与跨框架访问。CUA 采用[实际运行时的受限清单](https://cua.ai/docs/cua-driver/guides/permissions)，按驱动支持情况固定应用与窗口。后台投递失败不自动转前台。不能核实约束时关闭此路径。

**本机 MCP。** 只接已审核的本机 stdio 服务。展示真实启动文件、参数、版本和权限，不允许从共享配置自动安装或执行。采用专用最小环境和隔离目录，不继承宿主凭据或全局插件。按实际支持的[协议版本](https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning)处理发现与兼容，不假设所有版本有同一握手。核对完整分页工具清单、参数、输出和效果约束，缓存与服务版本及授权范围绑定。清单变化立即冻结受影响映射。只读注解不足以授权，工具名和描述不能直通模型。拒绝未授权反向调用与额外输入请求。参阅 [MCP 工具规范](https://modelcontextprotocol.io/specification/2026-07-28/server/tools)与[本地服务安全建议](https://modelcontextprotocol.io/docs/2026-07-28/tutorials/security/security_best_practices)。

**初始限制建议。** 每步读取 10 秒，单次查询最多 100 行且投影不超过 64 KiB，每个节点最多 20 次工具动作、3 分钟活跃时间。等待确认不计活跃时间，授权仍有绝对期限。现有更短上限优先。以上为待真机校准的默认值，不能由模型提高。
