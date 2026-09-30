# dsh-codex-parity

把 Codex 桌面版的四项对话能力复刻进 DeepSeek Harness（DSH）：

| # | 能力 | DSH 落点 | 实现方式 |
|---|---|---|---|
| ① | **添加到新对话** | 用户消息 hover 操作条 | `session/fork` 精确切到该消息所在 Turn 的结尾，子会话继承工作区与模型 |
| ② | **在侧边栏提问** | 用户消息 hover 操作条 → 右侧栏 panel tab | 注册 `sidebarRightTabs` 类型 `codex-parity-ask`，读取该会话近况并可就地追问 |
| ③ | **编辑并重发** | 用户消息 hover 操作条（仅最新一条） | 在该 Turn **之前**分叉，再把修改后的文本送进子会话 |
| ④ | **删除会话** | 左侧会话行 `⋯` 菜单 + **行上右键菜单** | 归档 + 目录移入回收站，支持撤销 / 还原 / 永久删除 |

> 所有会话改动都走 DSH 公开接口。插件**从不**解析或改写 `session.vN.jsonl.zstd`，
> 也**从不**触碰 `$DSH_HOME/attachments` 与 `$DSH_HOME/cache`（它们是多会话共享的内容寻址数据）。

## 安装

```powershell
dsh plugin --profile desktop add .\release\dsh-codex-parity-0.1.0.tgz
```

重启 DSH（或重载窗口）后生效。卸载：

```powershell
dsh plugin --profile desktop remove dsh-codex-parity
```

## 使用

### ① 添加到新对话
把鼠标移到任意**用户消息**上，点击 ⑂ 图标。插件会：
1. 在该消息所在 Turn 的**结尾**处分叉（历史含这条消息及其回复）；
2. 给子会话加上「原标题 · 新对话」；
3. 直接打开子会话。

原会话完全不变，随时可以切回去对比。

### ② 在侧边栏提问
点击消息操作条上的 ▯ 图标，右侧栏会打开「侧边提问」面板：
- 顶部固定展示被引用的那条消息；
- 中间是该会话的实时对话（助手回答中会自动轮询）；
- 底部输入框直接追问，Enter 发送、Shift+Enter 换行。

> 面板通过 Host RPC 读取会话，不依赖 `dsh-side-chat` 等第三方插件，也不会被它们顶掉。

### ③ 编辑并重发
**只有最新一条用户消息**提供铅笔图标——这与 DSH 自身「仅可从已完成轮次的最后一条消息分支」的
约束一致；历史消息请用「添加到新对话」。

点击后弹出编辑框，确认后会：
1. 在该 Turn **之前**分叉（父会话历史原样保留）；
2. 把修改后的文本作为子会话的第一个提示词提交；
3. 打开子会话。

这是**分叉式编辑**，不是原地回退。原地改写历史需要重写 `session.v4.jsonl.zstd` 并破坏 `seq`
单调性，会让 trajectory 投影、`parentSessionId` 谱系和缓存一并失效——因此本插件不做这件事。

### ④ 删除会话
两个入口：

- **左侧会话行右键** → 菜单含「重命名 / 复制为新对话 / 删除会话」；
- **会话行 `⋯` 菜单** → 「删除会话」（排在官方 置顶/重命名/分叉/归档 之后）。

删除流水线：

```
确认 → 归档（让行从列表消失且 Host 认可）→ 目录 rename 到 <$DSH_HOME>/codex-parity-trash/<时间戳>-<id>/data
     → 写入 meta.json + audit.log → 顺手清掉空的 project 目录
```

- 底部 Toast 提供 **15 秒「撤销」**；
- 设置页 → 「Codex 功能复刻」→ **回收站**：可逐条还原或永久删除，也可清空；
- 若会话**仍在运行**，先弹二次确认再 `stopActivity` 后删除；
- 删除前会校验目录确实位于 `$DSH_HOME/sessions` 之内且目录名与 id 相符。

> 运行状态判定依据"是否真的有活在跑"，而不是"内存里是否注册了 Agent"——DSH 的 Agent
> 注册表会持有到进程退出，用它当拒绝条件会导致永远删不掉。

## 设置

设置页新增 **「Codex 功能复刻」** 一节：

| 开关 | 默认 | 说明 |
|---|---|---|
| 在消息上显示操作条 | 开 | 关闭后消息不再注入任何按钮 |
| 启用侧边栏提问 | 开 | 单独收起「在侧边栏提问」入口 |
| 删除前二次确认 | 开 | 关闭后直接移入回收站（仍可撤销） |
| 回收站 | — | 查看 / 还原 / 永久删除 / 清空 |

## 与其它插件共存

- **`dsh-side-chat`**：互不干扰。本插件的侧边提问走原生右侧栏 tab，不使用
  `conversation.content` Factory，因此不会和它争夺同一个单槽。
- **`DSH-better-sidebar`**：不冲突。本插件不注册 better-sidebar tab。
- **消息编辑类插件**（`dsh-message-edit` 等）：本插件占用 `conversation.chat.node` 的
  **任何** key 都不占用，而是在 DOM 层追加操作条，因此可以和它们同时安装。
  如果同时安装后发现操作条重叠，关闭本插件的「在消息上显示操作条」即可让位。

## 架构

```
主机半段  dist/formal-host.mjs   服务：sessionQuery / sessionPersistence / sessionController / workspaceRegistry
  ping          能力探测（home、回收站路径、可用特性）
  forkAt        按 atSeq 或 (turn, mode) 精确定位边界后 fork / create
  promptSession 向指定会话提交一条用户消息
  readTail      读取会话最近的 user/assistant 轮次
  trashSession  归档 + 移入回收站（含运行中二次确认）
  listTrash / restoreTrash / purgeTrash

客户端半段 dist/formal-client.cjs  服务：slots / sessions / uiWorkspace / sidebarRight / connection
  slot  sidebar.workspaces.session.menu.item  → 「删除会话」
  slot  sidebar.right.pane.tab[/.title]       → 「侧边提问」面板
  slot  shell.overlay                         → Toast + 编辑弹窗
  slot  settings.section                      → 「Codex 功能复刻」
  DOM   用户消息 hover 操作条（锚定 data-chat-flow-kind / data-chat-turn）
  DOM   会话行右键菜单（锚定 data-row-key="session:<id>"）
```

### 为什么消息操作条走 DOM 而不是 slot

`conversation.chat.node` 是 **keyed** slot，`dsh-client-ui-chat` 已经占用了 `user` 这个
cell。DSH 的 slot 注册表对同 key（同 priority）的第二次注册**直接抛错**，所以在同一 key 上
叠加是不可能的。

可选做法是在 `priority: -1` 处**遮蔽**整个用户气泡并重新渲染——但那就得复刻
`projectUserText`、`FileTypeIcon`、附件卡片和引用摘要，任何一处版本漂移都会让气泡渲染崩掉，
而且崩掉的正好是用户最常看的那一行。

DOM 层只锚定 DSH 明确输出的数据属性（`data-chat-flow-kind`、`data-chat-turn`、
`data-row-key`），不依赖任何哈希化 CSS-module 类名，原生气泡、Markdown 投影和复制按钮
全部保持原样。

## 已知限制

- **编辑仅限最新一条用户消息。** 与 DSH 原生 `message.branchUnavailable`（「仅可从已完成
  轮次的最后一条消息分支」）的约束一致。历史消息用「添加到新对话」。
- **侧边提问面板没有富文本渲染**：它把消息按纯文本展示（`<pre>`），不做 Markdown 高亮。
  要完整原生界面，请配合 `dsh-side-chat` 使用。
- **回收站按 `$DSH_HOME` 存放**，若会话目录与 `$DSH_HOME` 不在同一卷，`rename` 会因 `EXDEV`
  失败并明确报错，而不是退化成跨卷复制。
- **重命名使用浏览器原生 `prompt`**，样式不跟随主题。
- 附件与派生缓存**刻意不删**：它们是内容寻址的共享数据，删掉会破坏其它会话。

## 开发

```powershell
node tests/host.test.mjs               # 38 项：路径加固、边界解析、回收站流水线
node tests/host-integration.test.mjs   # 26 项：路由契约、延迟接线、真实文件系统回收站
node tests/client-contract.test.mjs    # 18 项：slot 契约、降级、样式锚点
node tests/package.test.mjs            # 22 项：manifest 与归档一致性
node scripts/pack.mjs                  # 产出 release/*.tgz

# 对运行中的主机做在线验证（需先 dsh --no-open --port NNNN 启动并取到 token）
node tests/live-verify.mjs http://127.0.0.1:NNNN <token>
```

`dist/` 下的两个产物是**手写的、零依赖的**可读源码，没有构建步骤——主机半段是纯 ESM，
客户端半段是自包含的 CJS factory，都不需要打包器。

验证状态：离线 104 项 + 在线 20 项全部通过；插件已安装到 `desktop` profile，
并已在真实主机上激活、通过信任围栏正常服务全部 8 条路由。

## License

MIT。
