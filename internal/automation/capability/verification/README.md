# 独立验证器接入

本包只处理已由设备宿主核准的独立验证。普通 Bot 的观察、截图、SQL 读取和自动总结只能用来复现问题。项目当前没有可证明运行构建来自指定交付副本的正式签发服务，因此默认不注册签发方，不向模型和 MyGo 暴露写入接口。

## 启用条件

1. 由可信构建服务实现 `Authority.Current`。每次读取都复核操作者、当前租约、签署摘要、执行节点、轮次、服务器确认的条款版本及完整产品集合。分支、团队和执行人根据受控交付记录确认。配置一条断言对应哪些目标时，必须提供它所需的完整集合。不可将用户填写的预览 URL 当作实际构建关联。
2. `Authority.Read` 只从对应构建的受控记录读取规范化值。按冻结规则对齐对象、来源种类、目标、修订和业务时间。返回的观察编号必须是本机生成的非敏感标识。无业务时间、结果被截断、构建不匹配或没有读取权限时，保持未核对。
3. 将宿主专用 SQLite 连接传给 `verification.Open`。签发方调用 `Check`，验收前重新调用 `Verdicts`。只有同一版本全部断言有效通过时才能显示实测通过。重启不会恢复权限。旧失败保留，内容未变化的重试不得消除失败。
4. 云端必须由可信部署方在冻结记录中预登记断言，并在核验租约有效期内独立核验签发者、实际构建、验证器身份和交付来源后，将结果写入私有表。无需向普通用户开放写入 RPC。数据库通过 `freeze_id` 与按 ID 排序的 `check_ids` 关联已记录的签署与逐仓交付。独立结果的来源真实性依赖部署方，不能仅凭回执 ID 或其 JSON 内容判定。
5. 客户端沿用 `workflow_current_receipts`，仅接收按条款归集的状态和已有验证记录 ID。新能力的协作测试节点在恢复时重新读取。独立断言不可用时禁止凭客户端消息推进。没有该类配置的原工作流保留旧 Go 和 Node 验证。

## 复核

在项目根目录运行下列测试。最后两条命令的第一个参数应指向已安装 `@electric-sql/pglite` 的测试工具目录。它们在内存中回放迁移，不需要生产凭据。

```sh
go test -count=1 ./internal/automation/capability/verification
npm run test:unit -- capability-verdicts collab-delivery-records collab-delivery-flow cloud-workflow-f4
node tests/postgres/cloud-workflow-records.mjs "$PGLITE_ROOT"
node tests/postgres/check.mjs "$PGLITE_ROOT"
```

内存数据库与可信来源替身覆盖运行逻辑，正式签发与真实构建归属仍需部署环境验证。
