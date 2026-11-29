# Tasks

## 1. Git-only 范围收敛

- [x] 1.1 客户端重写为只含 Git 按钮 / 菜单 / 分支面板 / 提交弹窗 / toast；删除消息操作条、就地编辑重发、划词工具条、侧边栏提问 tab、会话行右键菜单与删除菜单项，以及对应 CSS 与状态
- [x] 1.2 客户端注册 `shell.overlay` 与 `conversation.session.header.utilities`；connection 晚到时重新采样；`package.json#dsh.client.inject` 收窄到 slots + connection + ui-conversation
- [x] 1.3 Host 只保留 `ping` 与 `gitState` / `gitCommit` / `gitPush` / `gitBranchSwitch` / `gitBranchCreate` / `gitInit`；删除 `forkAt`、`promptSession`、`readTail`、trash 四路由、`gitDiff` 及其辅助代码
- [x] 1.4 测试同步：`host.test.mjs`、`host-integration.test.mjs`、`client-contract.test.mjs`、`package.test.mjs` 全部改为 Git-only 断言

## 2. Git 菜单行为

- [x] 2.1 入口按钮锚定工作区 pill 左侧、独立成组、与右侧按钮保持间距
- [x] 2.2 菜单只显示汇总行 `分支 +N -M` 与 提交 / 推送 / 切换分支 / 初始化 Git；移除文件列表与 diff
- [x] 2.3 初始化 Git 在最后且已是仓库时真 `disabled`；非仓库时其余三项置灰
- [x] 2.4 切换分支只列本地分支（`refs/heads`），当前分支显示未提交文件数
- [x] 2.5 分支面板提供「创建并切换」，点击弹出分支名输入框，以当前分支为基点创建并切换

## 3. 打包与收尾

- [x] 3.1 `node scripts/pack.mjs` 重新打包，`tests/package.test.mjs` 确认 files 一致性
- [x] 3.2 清理调试输出与临时文件，`npm test` 全量跑通
- [x] 3.3 同步已安装副本（desktop profile 与隔离测试 home），确认旧功能引用归零
- [x] 3.4 文档与 OpenSpec 同步为 Git-only
