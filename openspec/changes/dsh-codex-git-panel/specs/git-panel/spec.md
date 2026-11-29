# Spec Delta

## Purpose

为 DeepSeek Harness 会话提供 Codex 风格的 Git 菜单，且**只做 Git**：入口按钮固定在工作区 pill 左侧，菜单提供提交、推送、切换分支、创建并切换与初始化仓库。插件不再包含编辑重发、会话删除、划词引用或侧边栏提问。

## ADDED Requirements

### Requirement: 插件只包含 Git 功能
客户端 SHALL 只注册 `shell.overlay`（操作 toast）与 `conversation.session.header.utilities`（Git 入口按钮）两个槽位，SHALL NOT 注册会话菜单项、右侧栏 tab 或设置页；Host SHALL 只注册 `ping` 与 `git*` 路由，SHALL NOT 提供 `forkAt`、`promptSession`、`trashSession`、`listTrash`、`restoreTrash`、`purgeTrash`、`gitDiff`。

#### Scenario: 加载后的注册面
- **WHEN** 插件完成加载
- **THEN** 客户端注册 toast overlay 与 Git 入口按钮槽位，Host 只暴露 Git 相关路由

#### Scenario: 会话行菜单
- **WHEN** 用户右键会话行或打开会话行 `⋯` 菜单
- **THEN** 插件不注入任何条目

### Requirement: Git 入口按钮锚定在工作区 pill 左侧
系统 SHALL 在会话头部工作区 pill（文件夹图标 + 下拉箭头）左侧渲染一个独立的 Git 按钮（图标 + 「Git」文字），点击切换菜单显示，且与右侧按钮组保持间距。

#### Scenario: 按钮位置
- **WHEN** 会话头部渲染完成
- **THEN** Git 按钮紧邻工作区 pill 左侧且独立成组，可点击打开菜单

### Requirement: 菜单为白色黑字并显示汇总
菜单 SHALL 使用与宿主主题一致的浮层背景和文字颜色，顶部汇总行 SHALL 显示当前分支名与总增减计数（`分支 +N -M`）。

#### Scenario: 打开菜单
- **WHEN** 用户点击 Git 按钮
- **THEN** 菜单显示当前分支与总 +/- 计数，下方为四个操作项

### Requirement: 菜单不展示文件级明细
菜单 SHALL NOT 展示未提交文件列表或逐行 diff。

#### Scenario: 菜单内容
- **WHEN** 菜单打开
- **THEN** 只出现汇总行与 提交 / 推送 / 切换分支 / 初始化 Git 四项，没有文件列表与 diff 区域

### Requirement: 提交操作
系统 SHALL 提供「提交」，弹出 message 输入框；message 非空后执行 `git add -A` + `git commit -m <message>`，完成后刷新汇总。message 为空时 SHALL 拒绝提交。

#### Scenario: 提交成功
- **WHEN** 用户填写 message 并确认
- **THEN** 执行 add + commit，汇总计数刷新，显示成功提示

#### Scenario: message 为空
- **WHEN** 用户未填写 message
- **THEN** 提交按钮禁用，不执行 git 命令

### Requirement: 推送操作
系统 SHALL 提供「推送」，对当前分支执行 `git push`。当前分支无 upstream 时 SHALL 返回明确错误，不自动 set-upstream。

#### Scenario: 无 upstream
- **WHEN** 当前分支没有远程跟踪分支
- **THEN** 显示错误提示，引导用户手动 `git push -u`

### Requirement: 分支切换只列本地分支
系统 SHALL 提供「切换分支」，展示带搜索的本地分支列表，当前分支打勾；分支列表 SHALL NOT 包含远端仓库别名（如 `origin/main`）。当前分支有未提交文件时 SHALL 在该行显示文件数。被其他 worktree 检出的分支 SHALL 禁止切换并标注原因。

#### Scenario: 分支列表
- **WHEN** 仓库存在远端跟踪分支
- **THEN** 列表只出现本地分支，远端别名不出现

#### Scenario: 切换分支
- **WHEN** 用户选择一个未被占用的本地分支
- **THEN** 执行 checkout 并刷新汇总

### Requirement: 创建并切换分支
系统 SHALL 在分支面板提供「创建并切换」，点击后弹出分支名输入框；确认后以当前分支为基点执行 `git switch -c <name> <base>` 并立即切换。

#### Scenario: 创建分支
- **WHEN** 用户填写合法分支名并确认
- **THEN** 新分支被创建并检出，汇总刷新

### Requirement: 初始化 Git
系统 SHALL 在菜单最下方提供「初始化 Git」。非仓库目录该按钮可用；已是 Git 仓库时按钮 SHALL 置灰不可点击。

#### Scenario: 非仓库目录
- **WHEN** 会话目录不是 Git 仓库
- **THEN** 提交 / 推送 / 切换分支置灰，初始化可用

#### Scenario: 已是仓库
- **WHEN** 会话目录已是 Git 仓库
- **THEN** 初始化按钮置灰不可点击

### Requirement: 数据刷新时机
菜单 SHALL 在打开时拉取一次 `gitState`；打开期间每 10 秒刷新一次，页面隐藏或操作进行中暂停；commit / push / 切分支 / 建分支 / init 成功后刷新。

#### Scenario: 操作后刷新
- **WHEN** 用户完成任一 Git 操作
- **THEN** 重新拉取 `gitState` 并重渲染汇总
