# dsh-codex-typography

让 DeepSeek Harness 的**推理正文与会话流排版**读起来像 Codex。只做这一件事。

## 它解决什么

DSH 原生的推理正文是「次级灰字 + 紧凑排版」：

- `h1`-`h6` 被压成与正文同字号、同字重，标题层级消失；
- 整块取界面里**最低对比度**的一档（`label-tertiary`），和工具行一个颜色；
- 块间距按节点类型在 6 / 12 / 16px 之间切换，段落边距又是另一套 4 / 8px，
  同一个会话里节奏忽大忽小。

对一份真实会话（148 个推理块、单轮最多 102 个 Think 行）取证时，这些叠加起来的结果是
"读不出重点、段落间距飘"。

本插件在**推理作用域内**恢复标题层级、把正文提到次级强调，并把会话流的块间距收敛成
同一个刻度。它不改 DSH 本体，也不碰任何会话数据。

## 生效范围

| 改动 | 作用范围 |
|---|---|
| 字号 / 字重 / 颜色 | 只在推理行内部（`[data-variant="think"]` 下的 Markdown） |
| 垂直间距刻度 | 推理行、过程行与回复正文之间 |
| 回复正文自身的字号与段落排版 | **不动**，保持 DSH 原生 |

具体规则：

- 标题按 `h1`-`h6` 分级（1.45em → 1em），并回到主文字色；
- 推理正文由 `label-tertiary` 提到 `label-secondary`；
- 围栏代码块从宿主的 `inherit!important` 里拉回主文字色，与正文可区分；
- 段落 / 列表 / 引用 / 代码块的块边距统一为 8px（列表项取半档 4px），末元素不留外边距；
- 会话流的 `--dsh-chat-flow-gap` 统一为 8px。

## 安装

```powershell
dsh plugin --profile <profile> add .\release\dsh-codex-typography-0.1.0.tgz
```

安装后在**插件**面板里启用，重启（或重载窗口）生效。

> 重新打包后要重新安装时，**先 `remove` 再 `add`**：包版本号没变时 pnpm 会直接复用缓存里的
> 旧副本，只重跑 `add` 看起来成功、实际装的还是上一份包。

## 设置

设置页新增 **「Codex 排版」** 一节，只有一个开关（默认开）。关闭后样式表被清空，
界面立即回到 DSH 原生排版，不需要重载。

## 为什么是「空主机半段 + 真客户端半段」

本插件的工作全在浏览器里，但 DSH 的宿主 Loader 是按每个 bundle 的 `cordis.patch.yml`
组装插件树的，纯界面插件也必须有一个 node 入口才会被识别——官方客户端包
（如 `@deepseek-ai/dsh-client-ui-settings-shell`）用的就是这个形状：主机半段是一个空的
`apply()`。

主机半段的 `inject` 刻意留空：这里写上只有 web-app 层才提供的服务（例如 `connection`），
在只组合 `dsh-base` 的 profile 里会让 Loader 把插件标成
`pending (waiting for service: ...)`，`apply()` 永不执行，插件静默失效且不报错。

## 已知限制

- **依赖宿主的内部锚点**：规则锚在 `data-variant="think"`、`data-markdown-variant="compact"`、
  `data-chat-flow`、`data-step-process-body` 这些数据属性，以及 `--dsh-chat-flow-gap` 等 CSS 变量。
  它们不是 DSH 的公开 API。宿主升级后若锚点改名，排版会安静地退回原生样式（不报错），
  此时需要同步更新选择器。
- **同权重声明必须 `!important`**：宿主在 `.column` / `.step-process-body` 和
  `.markdown.compact .md-code-block` 上都写有同权重的规则，靠样式表顺序决定胜负不可靠。
  实测过程组 body 会被宿主抢回 6px，因此这几条显式用 `!important` 定死。
- **回复正文与推理行同处一个 assistant 块时**，两者之间的 flex 间距由宿主直接设置，插件在
  **不遮蔽** `conversation.chat.node`（keyed slot）的前提下改不到这一处。
- 无运行时依赖：客户端半段只用宿主提供的 `react`。

## 开发

```powershell
node tests/client-contract.test.mjs   # 14 项契约测试
node scripts/pack.mjs                 # 产出 release/*.tgz
```

`dist/formal-client.cjs` 和 `dist/formal-host.mjs` 是**手写源码**，没有构建步骤；
`scripts/pack.mjs` 只按 `package.json#files` 把文件打进 tgz。

## License

MIT
