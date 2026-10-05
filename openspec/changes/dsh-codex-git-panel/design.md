# Design

## Context

插件两半：`formal-client.cjs` 负责按钮、菜单与弹窗，`formal-host.mjs` 负责 Git RPC。旧版本还带着四项对话功能；这次把范围收敛到 Git，客户端只保留一个 slot 注册，Host 只保留 Git 路由。

## Goals / Non-Goals

**Goals:**
- 白色黑字的轻量菜单，入口在工作区 pill 左侧且独立成组。
- 菜单只显示汇总与操作项，不显示文件列表与 diff。
- commit / push / 分支 / init 全部走 Host RPC，client 不碰 fs。
- 彻底删除非 Git 功能：注册、样式、RPC、测试、文档。

**Non-Goals:**
- 暗色主题适配。
- 定时轮询。
- worktree 操作。
- 文件级暂存或 diff 查看。

## Decisions

| 决策 | 选择 | 理由 |
|------|------|------|
| 客户端注册面 | 只 `shell.overlay`（toast） | Git 按钮挂在会话头部 DOM 上，不占用 DSH 官方 keyed slot |
| Host 路由面 | 只 `ping` + 六个 `git*` | 其余功能已删除，保留路由会继续暴露能力 |
| commit staging | `git add -A` | 菜单定位是快速提交，不做逐文件暂存 |
| push upstream | 报错不 set-upstream | 第一次推送猜远程是坏默认 |
| 分支来源 | 只枚举 `refs/heads` | 用 `refname:short` 正则猜远端不可靠，会误伤带斜杠的本地分支 |
| 菜单定位 | 按钮下方、右对齐 | 与 HTML mock 一致，按钮在右上 |
| 初始化按钮 | 已是仓库时 `disabled` | 真禁用，hover 不变色 |

## Risks / Trade-offs

- [锚点随 DSH 升级失效] → `aria-label` 正则已覆盖多版本；失效时按钮不出现，不静默改行为。
- [`git add -A` 包含未预期文件] → 菜单不列文件是刻意的；提交弹窗明确提示将暂存全部未提交文件。
- [push 网络超时 8s] → 沿用 `GIT_TIMEOUT_MS`，错误码 `git-failed`，stderr 直接透传。
- [旧安装副本残留] → 部署后需同步 `~/.dsh/profiles/desktop` 与隔离 home 的已安装目录，否则旧 bundle 继续提供已删除功能。
