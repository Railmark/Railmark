# G0 技术选型与基线

独立分支 codex/git-delivery-foundation。核对主线 d42ffa5，比审查基线 53e1977 多两次提交，已有 ProjectGit 与 GitWorkspace，复用同一个 GitPanelContent。主目录没有跟踪文件差异，未跟踪附件保留。origin 仍使用 Wipclub/Railmark 的 SSH 地址，远端默认分支和本地 main 的提交一致。PR 使用 Railmark/Railmark 的只读 GitHub 接口核对。

| 能力 | 版本与来源 | 取舍和适配 |
|---|---|---|
| 原生 Git | [Git](https://github.com/git/git) 2.50.1 Apple Git-155，[Windows](https://github.com/git-for-windows/git)，GPLv2 | 两个仓库均活跃。沿用 internal/gitops.Command 及平台环境清理，exec 参数数组和超时。复用 [porcelain v2](https://git-scm.com/docs/git-status)、[add](https://git-scm.com/docs/git-add)、[restore](https://git-scm.com/docs/git-restore)、[rm](https://git-scm.com/docs/git-rm)、[diff](https://git-scm.com/docs/git-diff)、[commit](https://git-scm.com/docs/git-commit)、[push](https://git-scm.com/docs/git-push)、[check-ref-format](https://git-scm.com/docs/git-check-ref-format)、[hooks](https://git-scm.com/docs/githooks)。机器输出与 NUL 参数，底层索引和对象由 Git 负责。业务只核对身份、目标、变更集合与授权 |
| Go | Go 1.27.3，[MyGo](https://github.com/egoist/mygo) 0.9.1 MIT | 保留现有进程适配与生成工具。评估 [gg-git](https://github.com/gg-scm/gg-git) Apache-2.0，通用封装重复进程与环境管理。[go-git](https://github.com/go-git/go-git) Apache-2.0 另有兼容范围，避免两个实现操作同一索引。均未引入 |
| 远端 | [URL](https://developer.mozilla.org/en-US/docs/Web/API/URL/URL)、[net/url](https://pkg.go.dev/net/url)、git remote get-url | [git-urls](https://github.com/chainguard-dev/git-urls) v1.0.2 MIT，模块缓存 52 KiB，隔离模块中实测两条 SCP 中文地址均丢掉末段，且盘符被看作 SSH。前端沿用标准 URL 和项目已有限定 SCP 入口，区分字面路径和 URI；无需在静态端引入进程 |
| 界面 | [react-diff-view](https://github.com/otakustay/react-diff-view) 3.3.3 MIT，[HeroUI](https://github.com/heroui-inc/heroui) 3.2.7 Apache-2.0 | 前者更新较慢但已有 parseDiff、Diff、Hunk 和样式回归，后者持续维护。只扩展现有组件，不增加渲染器 |
| 后续托管 | [go-github](https://github.com/google/go-github)、[GitLab 官方 SDK](https://gitlab.com/gitlab-org/api/client-go) | 本轮不装 SDK。后续按供应商与授权作用域分别接 PR、CI、部署证据。Bot 只读结果不继承人类写票据 |

已查锁文件、安装版本、Git 官方命令文档与各 GitHub 仓库维护信息。未新增依赖，Windows 边界测试和交叉编译不替代实机。基线 Git 单元 31、Windows 边界 4、浏览器 4、Go 顶层 15 通过。查阅当前 Next 16.4.6 客户端组件与 CSS 指南。三个关闭的 PR 均不重开不合并，仅采纳 [#1 失败去重](https://github.com/Railmark/Railmark/pull/1)、[#2 未提交项目](https://github.com/Railmark/Railmark/pull/2)、[#3 未合入项目](https://github.com/Railmark/Railmark/pull/3) 的业务案例。
