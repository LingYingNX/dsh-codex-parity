# Proposal

## Why

插件最初复刻了 Codex 桌面的四项对话功能（编辑重发、会话删除、划词引用、侧边栏提问）。现在只保留 Git 能力：一个挂在会话头部工作区 pill 左侧的 Git 按钮，点开是 Codex 风格的轻量 Git 菜单。其余功能与它们的 slot 注册、Host RPC、样式、测试和文档都要剥离干净。

## What Changes

- 客户端只保留 Git 按钮、菜单、分支面板、提交弹窗与操作 toast；注册 `shell.overlay` 与 `conversation.session.header.utilities`。
- 删除客户端全部旧功能：消息操作条、就地编辑重发、划词工具条与引用胶囊、侧边栏提问 tab、会话行右键菜单与删除菜单项，以及对应 CSS 与状态。
- Host 只保留 `ping`、`gitState`、`gitCommit`、`gitPush`、`gitBranchSwitch`、`gitBranchCreate`、`gitInit`；删除 `forkAt`、`promptSession`、`readTail`、`trashSession`、`listTrash`、`restoreTrash`、`purgeTrash`、`gitDiff` 及其辅助代码。
- 菜单不展示文件列表与逐行 diff，只保留汇总行 `分支 +N -M` 与四个操作项；初始化 Git 在最后且已在仓库时置灰。
- 切换分支只列本地分支，不出现远端别名；当前分支显示未提交文件数；提供「创建并切换」弹窗。
- 测试与文档同步收敛到 Git-only：`host.test.mjs`、`host-integration.test.mjs`、`client-contract.test.mjs`、`package.test.mjs`、`README.md`，以及本 change 的 spec/design。

## Capabilities

### New Capabilities

- `git-panel`: 会话 Git 菜单的入口、视觉、数据与操作行为。

### Modified Capabilities

无。

## Impact

- 改动集中在 `DSH-插件工作台/01-插件-dsh-codex-parity/`：两个 dist 源文件、四个测试文件、README 与 package.json。
- `package.json#dsh.client.inject` 从八个服务收窄到 slots 与 connection 两个。
- 已安装副本（`~/.dsh/profiles/desktop` 与隔离测试 home）需要同步替换，避免旧 bundle 继续提供已删除的功能。
