# Proposal

## Why

DSH 把一轮里的每一段推理都当成独立的 Think 行渲染进正文流，正文又用 `compact` 次级灰字排版，块间距则由四套互不相干的规则决定。对一份真实会话（`session-9559c564`，148 个推理块）的取证显示：单轮最多出现 102 个 Think 行，单块段落数中位 17、最多 97，段落间距在 4 / 6 / 12 / 16px 之间跳。结果是重点读不出来、段落间距不稳定。

Codex 处理同一份推理的方式不同：推理只占用状态行上的一行摘要，正文默认不进入滚动区，展开时才以统一的次级灰字与固定缩进呈现。本 change 把这套呈现规则复刻为 DSH 插件能力，不改 DSH 本体。

## What Changes

- 新增「Codex 风格会话排版」，作用于推理行、过程行与回复正文三处，共用一套层级与间距刻度。
- 推理正文恢复标题层级：`h1`-`h6` 不再被压成同一字号与同一灰色。
- 推理正文改用次级灰阶加统一缩进，替代当前把整块降为三级灰的做法。
- 会话流的块间距收敛为单一刻度，取消 6 / 12 / 16px 与段落 margin 叠加造成的不一致。
- 以插件形式交付：扩展 `dsh-codex-parity` 客户端半段，装卸不修改 DSH 源码，也不改会话数据。
- 提供设置开关，可整体关闭、回到 DSH 原生排版。

无破坏性变更：本 change 只影响呈现层，不改会话日志、RPC 契约或数据结构。

## Capabilities

### New Capabilities

- `transcript-presentation`: DSH 会话正文的呈现规则——推理行的层级、间距刻度、折叠与摘要行为，以及过程行和回复正文共用的视觉节奏。

### Modified Capabilities

无。`openspec/specs/` 当前为空，本 change 引入第一个 capability。

## Impact

- 主要改动落在 `DSH-插件工作台/01-插件-dsh-codex-parity/`：客户端半段 `dist/formal-client.cjs`（CSS 注入 + DOM 层）与设置页。
- 主机半段 `dist/formal-host.mjs` 与全部 RPC 不变。
- 不触碰 `session.vN.jsonl.zstd`、`$DSH_HOME/attachments`、`$DSH_HOME/cache`。
- 绑定的外部契约：DSH 的 DOM 数据属性（`data-variant="think"`、`data-state`、`data-preview`、`data-chat-flow-kind`、`data-chat-turn`）与 CSS 变量（`--dsh-chat-flow-gap`、`--dsh-content-font-size-secondary`）。这些不是 DSH 的公开 API，升级 DSH 时可能失效。
- 不新增运行时依赖：客户端半段继续只用宿主提供的 `react` / `react-dom`。
