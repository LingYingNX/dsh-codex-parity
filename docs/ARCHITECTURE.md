<!-- 由 agent-harness 引导生成；改动系统结构时同步更新 -->
<!-- Last updated: 2026-11-24 -->

# Architecture

## System Overview

`E:\codex目录\DSH的git面板` 是外层 Git 工作区，包含两个独立的 DeepSeek Harness（DSH）插件、隔离运行脚本、OpenSpec 变更记录和只读的 `openai/codex` 源码快照。插件源码以 `dist/` 下的手写文件为准，没有构建步骤；每个插件按 `package.json#files` 自行打包。

## Component Map

| Component | Responsibility | Key Files |
|---|---|---|
| Git 插件主机半段 | 注册 `ping`、`gitState`、提交、推送、分支切换/创建和仓库初始化 RPC，并在会话目录内执行 Git | `DSH-插件工作台/01-插件-dsh-codex-parity/dist/formal-host.mjs` |
| Git 插件客户端半段 | 在会话头部槽位渲染 Git 按钮，提供菜单、分支面板、提交弹窗和 toast | `DSH-插件工作台/01-插件-dsh-codex-parity/dist/formal-client.cjs` |
| Git 插件测试 | 纯函数、真实 Git 仓库集成、客户端行为、发布包一致性四套离线测试，另有需运行中主机的在线验证 | `DSH-插件工作台/01-插件-dsh-codex-parity/tests/` |
| 排版插件主机半段 | 空 `apply()`，仅让 Loader 发现 bundle | `DSH-插件工作台/04-插件-dsh-codex-typography/dist/formal-host.mjs` |
| 排版插件客户端半段 | 在推理作用域内覆盖标题、颜色、代码块与块间距，并提供设置开关 | `DSH-插件工作台/04-插件-dsh-codex-typography/dist/formal-client.cjs` |
| 排版插件测试 | 客户端契约与发布包一致性 | `DSH-插件工作台/04-插件-dsh-codex-typography/tests/` |
| 打包器 | 根目录的零依赖 ustar+gzip 打包器；各插件只传目录和输出名 | `scripts/pack-plugin.mjs`、`DSH-插件工作台/*/scripts/pack.mjs` |
| 隔离运行脚本 | 以 `E:\dsh-test-home` 启动 `D:\DSH NEXT\DSH NEXT.exe` 的 CLI 或 GUI 测试实例 | `DSH-插件工作台/02-隔离脚本/` |
| 契约与变更 | 记录 Git 面板和推理排版的 proposal、design、spec 与 tasks | `openspec/` |
| Harness 验证 | 校验根索引、结构、引用与 CI 契约 | `scripts/verify-harness.sh`、`.github/workflows/harness-verify.yml` |

## Dependency Rules

- Git 插件的 host 与 client 互相独立，只通过 DSH RPC 通信；client 不直接访问文件系统或执行 Git。
- 排版插件没有 RPC 和文件系统访问，仅在浏览器内注入受推理作用域限制的 CSS，并用独立偏好键保存开关。
- 两个插件都没有运行时 `dependencies`。客户端只使用宿主提供的 `react` 和 slot/settings 服务。
- 插件不得读写 `$DSH_HOME/attachments`、`$DSH_HOME/cache` 或 `session.vN.jsonl.zstd`。
- `tests/` 可依赖 `dist/` 与 `scripts/`；`dist/` 不得反向依赖 `tests/`。
- `artifacts/codex-src/` 与 `artifacts/tmp/` 是只读输入，插件与发布脚本不得依赖。

## Data Flow

Git：

```text
header utilities slot
  -> formal-client.cjs: GitButton + menu/dialog
  -> ctx.rpc.call("git*")
  -> formal-host.mjs: session cwd validation + child_process git
  -> { ok, value } or coded error
  -> menu state refresh (open + 10s while visible + after actions) / toast
```

排版：

```text
settings.section + localStorage
  -> formal-client.cjs
  -> single style[data-plugin]
  -> [data-variant="think"] scoped CSS overrides
```

发布：

```text
package.json#files
  -> scripts/pack.mjs (plugin wrapper)
  -> scripts/pack-plugin.mjs staging
  -> release/*.tgz
  -> tests/package.test.mjs extraction + byte comparison
```

## Implementation Status

- `dsh-codex-typography` 当前只实现推理作用域内的 CSS 与设置开关。
- `openspec/changes/dsh-reasoning-parity/specs/transcript-presentation/spec.md` 中的“推理在未展开时只呈现单行摘要”仍是有效规格，但当前插件没有实现，也没有自动化测试覆盖；该 change 已保留未完成 task 6.1，不能归档为已完成。
- 在实现与测试补齐前，保留既有规格原文，不以 CSS 排版功能代替摘要行为。

## Key Decisions

| Decision | Rationale | Date |
|---|---|---|
| Git 按钮注册 `conversation.session.header.utilities`，`order: -20` | 宿主持有按钮 DOM，并利用升序列表排在原生 workspace 控件左侧 | 2026-10-09 |
| Git 浮层挂 `document.body`，用内联 `position: fixed` | 避免受会话 React 子树布局和重渲染影响 | 2026-10-10 |
| host 的 `inject = []` | `connection` 在非 web-app profile 中可能缺席；插件在 `apply()` 内等待服务后注册路由 | 2026-09-30 |
| 排版拆成独立 `dsh-codex-typography` | 选择器失效时可单独卸载和回退，Git 插件保持单一职责 | 2026-10-05 |
| 零依赖 + 自写 ustar+gzip | 插件直接运行在宿主进程内，避免扩大依赖面 | 2026-09-30 |
