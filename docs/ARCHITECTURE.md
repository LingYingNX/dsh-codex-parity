<!-- 由 agent-harness 引导生成；改动系统结构时同步更新 -->
<!-- Last updated: 2026-09-30 -->

# Architecture

## System Overview

本工作区**不是单一软件仓库**，而是围绕一个 DeepSeek Harness（DSH）插件 `dsh-codex-parity`
的工作台：插件本体、隔离测试脚本、上游 Codex 源码快照、以及一份 DSH 会话轨迹并存。
唯一可发布产物是插件；其余目录只用于开发、取证与参考。根目录没有 git 仓库，
每个可独立追踪的部分各自管理版本（`artifacts/codex-src/` 是唯一的 git 检出）。

## Component Map

| Component | Responsibility | Key Files |
|---|---|---|
| 插件主机半段 | 在 `$DSH_HOME/sessions` 内做会话分叉、读 tail、回收站移动；只暴露 RPC，绝不改写会话日志 | `DSH-插件工作台/01-插件-dsh-codex-parity/dist/formal-host.mjs` |
| 插件客户端半段 | 注册右侧栏 / 设置 / overlay 槽位，并在 DOM 层给用户消息挂操作条 | `DSH-插件工作台/01-插件-dsh-codex-parity/dist/formal-client.cjs` |
| 插件清单与挂载 | 声明 `dsh.bundle` / `dsh.client` 注入与挂载 id | `DSH-插件工作台/01-插件-dsh-codex-parity/package.json`、`cordis.patch.yml` |
| 离线测试 | 5 个无框架 Node 测试：纯函数、路由契约、客户端契约、打包一致性、在线验证 | `DSH-插件工作台/01-插件-dsh-codex-parity/tests/` |
| 打包器 | 自写 ustar+gzip，按 `package.json#files` 产出可安装 `.tgz` | `DSH-插件工作台/01-插件-dsh-codex-parity/scripts/pack.mjs` |
| 隔离运行脚本 | 用独立 `$DSH_HOME` 起 CLI / GUI 测试实例 | `DSH-插件工作台/02-隔离脚本/` |
| 上游源码快照 | `openai/codex` 只读参考，自带其 `AGENTS.md` | `artifacts/codex-src/` |
| Harness 验证 | 校验 AGENTS.md / 结构 / 引用/ CI 一致性 | `scripts/verify-harness.sh`、`.github/workflows/harness-verify.yml` |

## Dependency Rules

- 插件主机半段与客户端半段**互相独立**：不得互相 `import`，只通过 DSH 的 RPC 契约通信。
- 两个半段**不得引入运行时依赖**：`package.json` 无 `dependencies`，客户端只用 `react`/`react-dom`（由宿主提供）。
- 插件**不得读写** `$DSH_HOME/attachments`、`$DSH_HOME/cache`、`session.vN.jsonl.zstd`。
- `tests/` 可依赖 `dist/` 与 `scripts/`；`dist/` 不得依赖 `tests/`。
- `artifacts/codex-src/` 与 `artifacts/tmp/` 是只读输入，插件与脚本不得依赖它们。

## Data Flow

```
用户消息 hover
  -> formal-client.cjs（DOM 监听 data-chat-flow-kind/data-chat-turn）
  -> 插件 RPC（forkAt / promptSession / readTail / trashSession）
  -> formal-host.mjs（校验 id 与路径包含关系）
  -> $DSH_HOME/sessions 目录操作 或 DSH 公开 RPC
  -> 结果回投客户端渲染（子会话 / toast / 回收站设置页）
```

## Key Decisions

| Decision | Rationale | Date |
|---|---|---|
| 会话变更只走 RPC，删除只做目录 `rename` | 改写 `session.vN.jsonl.zstd` 会破坏 `seq` 单调性与谱系 | 2026-09-30 |
| 消息操作条走 DOM，不用 `conversation.chat.node` | 该槽位是 keyed slot，`user` cell 已被占用，同 key 注册直接抛错 | 2026-09-30 |
| `inject = []` 而非 `['connection']` | 后者会让插件在缺 web-app 的 profile 中静默 `pending` | 2026-09-30 |
| 零依赖 + 自写 ustar 打包 | 插件运行在宿主进程内，依赖面越小越好 | 2026-09-30 |