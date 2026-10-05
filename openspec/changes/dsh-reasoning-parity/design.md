# Design

## Context

动机见 `proposal.md`。以下是塑造方案的现状事实，全部来自只读取证：

- DSH 客户端按 block 渲染推理：`AssistantMarkdown` 为每个 `reasoning` block 渲染一个 `ReasoningRow`，`ReasoningRow` 把整段交给 `MarkdownText variant="compact"`。
- `compact` 把 `h1`-`h6` 压成 `font: inherit; font-weight: 600`，正文为次级字号加最低对比度的 `label-tertiary`。
- 垂直间距来自四套规则：`ChatView` 的 `--dsh-chat-flow-gap`（按节点类型取 6 / 12 / 16px）、`ChatGroupSeat` 的 6px、`AssistantMarkdown` 的 `gap: 16px`，以及 Markdown 内部的段落 4px、标题 8/4px、代码块 4px（另有同权重的 `margin-bottom: 11px` 竞争）。
- `presentation-policy` 四档（`compact` / `standard` / `detailed` / `verbose`），`foldCompletedTurns` 除 `verbose` 外为真。
- 现有插件 `dsh-codex-parity` 客户端半段是一个自包含 IIFE：自注入 `<style>`、注册 slot、按数据属性挂 DOM 层，零运行时依赖。
- 宿主的 `conversation.chat.node` 是 keyed slot，`ui-chat` 已占用 `assistant` key；同 key 同 priority 注册会抛错，只能换 priority 遮蔽。
- 本机没有 Bash，插件测试是手写断言的 Node 脚本，无测试框架。

## Goals / Non-Goals

**Goals:**

- 在插件层修好三类观感问题（层级、强调、间距），不改 DSH 本体。
- 失败可控：宿主锚点变化时完整回退原生，不抛异常。
- 可一键关闭。

**Non-Goals:**

- 不合并同一轮内的多个 reasoning block。那需要遮蔽 `assistant` key 并复刻整条渲染链。
- 不改会话日志、RPC 与主机半段。
- 不引入运行时依赖、构建步骤或新的打包方式。
- 不改 DSH 本体的 `presentation-policy` 默认档。

## Decisions

**D1：拆成独立插件 `dsh-codex-typography`（已取代原先的「扩展现有插件」）。**
最初的判断是扩展 `dsh-codex-parity` 以复用现成骨架。落地后用户明确要求：`dsh-codex-parity` 这个名字属于之前的聚合功能，
排版要是一个**全新的、只做这一件事**的插件。因此把排版代码整体移出到 `DSH-插件工作台/04-插件-dsh-codex-typography`，
并从原插件里删除对应样式、偏好项、设置行、测试与 README 章节。
代价：新插件复制了一份 `scripts/pack.mjs`（自写 ustar+gzip）。换来的是职责单一 —— 排版是这个包里唯一会因宿主内部选择器变化而失效的东西，
单独成包后可以单独卸载、单独回退。

**D1a：纯界面插件也必须带一个空的主机半段。**
宿主的 Loader 按每个 bundle 的 `cordis.patch.yml` 组装插件树，没有 node 入口就不会被发现。官方客户端包
（如 `@deepseek-ai/dsh-client-ui-settings-shell`）的做法就是主机半段只放一个空的 `apply()`，浏览器半段通过
`package.json` 的 `dsh.client` + `exports["./client"]` 被发现。新插件照抄了这个形状，并同样把主机半段的 `inject`
留空——写上只有 web-app 层提供的服务会让 `apply()` 永不执行。

**D2：只做 CSS 覆盖加少量 DOM 层，不遮蔽 keyed slot。**
`assistant` key 已被占用，遮蔽意味着复刻附件、Markdown 投影、复制按钮等整条链路，宿主升级即崩。改为锚定数据属性：`[data-variant="think"]`、`[data-state]`、`[data-preview]`、`[data-chat-flow-kind]`、`[data-chat-turn]`；确需额外钩子时由 `MutationObserver` 打自定义 class。
备选：`priority: -1` 遮蔽 `assistant`——被否，风险最高、收益最小。

**D3：间距收敛靠覆盖 CSS 变量，而不是改结构。**
在插件作用域内把 `--dsh-chat-flow-gap` 统一到单一刻度，并消除段落 margin 与容器 gap 的叠加。宿主布局结构不在插件权限内，CSS 变量是其公开的样式接口。

**D4：作用域按「块内」与「块间」划分。**
推理行内部：恢复标题层级、改用次级强调。推理行、过程行与回复正文之间：统一间距刻度。回复正文自身的字号与段落排版保持原生——本轮诉求是「三者都像 Codex」，不是「三者彼此一致」。
备选：连回复正文字号一起改——被否，超出 spec 的间距要求，且会放大回归面。

**D5：开关默认开启，可整体关闭。**
沿用现有插件的 localStorage 偏好键模式，在设置页增加一项；关闭即移除注入样式，恢复原生，无需重载。

**D6：锚点缺失时静默降级。**
样式规则对不存在的选择器天然无副作用；DOM 层逻辑查不到锚点时直接返回。用一份不含锚点的 DOM 断言不抛异常。

## Risks / Trade-offs

- [数据属性与 CSS 变量是宿主内部实现，升级会变] → 不锚哈希类名，只锚数据属性与变量；保留降级测试与设置开关作为逃生口。
- [同权重声明靠样式表顺序决定胜负] → **已在隔离实例上复现并修好**：宿主在 `[data-chat-flow]` / `[data-step-process-body]` 上也写 `--dsh-chat-flow-gap`，权重同为 (0,1,0)，实测过程组 body 会被宿主抢回 6px；现改为 `!important` 定死，并在契约测试中断言。代码块与末元素归零同理。剩余未观察到的一项：本次夹具的推理正文没有标题与代码块，`h1`-`h6` 与 `pre` 的实际计算值只在契约层验过，未在真机看到渲染结果。
- [样式可能外溢到回复正文] → 所有层级与强调规则限定在推理作用域内，只用块间规则覆盖间距。
- [改 `dist/` 等于改源码，没有构建管线] → 改完必须跑 `npm test` 并重新 `node scripts/pack.mjs`。
- [新规则与既有 git 面板等样式共用一个 `<style>`] → 新规则单独成段并加前缀注释，避免误伤既有类名。
- [症状究竟出现在折叠态还是展开态尚未在真机确认] → 本设计的范围同时覆盖两种状态，不阻塞实现。

## Migration Plan

- 纯新增规则加一个新设置项，默认开启，无数据迁移。
- 回滚：设置里关闭；或卸载插件。
- 发布：`npm test` → `node scripts/pack.mjs` → `dsh plugin --profile desktop add .\release\*.tgz` → 重启 DSH。

## Open Questions

无。（症状出现的具体视图状态不改变 spec、方案或任务拆分，真机确认后如有偏差再走 update。）
