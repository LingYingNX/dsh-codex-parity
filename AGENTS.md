<!-- Managed by agent: keep sections and order; edit content, not structure -->
<!-- Last updated: 2026-11-29 | Last verified: 2026-11-29 -->

# AGENTS.md

**Precedence:** 优先级 —— 离改动文件最近的 `AGENTS.md` 生效（closest AGENTS.md wins），根文件只放全局默认。
`artifacts/codex-src/` 内另有一份上游自带的 `AGENTS.md`，在那边改动时以它为准。

## 这是什么

工作区根目录 `E:\codex目录\DSH的git面板` 是 git 仓库，嵌套的 `artifacts/codex-src/` 与 `artifacts/tmp/` 已 gitignore。六块内容：

| 路径 | 内容 | 语言 / 技术栈 |
|------|------|---------------|
| `DSH-插件工作台/01-插件-dsh-codex-parity/` | 插件 `dsh-codex-parity` v0.2.0：会话头部 Git 按钮 + 提交 / 推送 / 切换分支 / 创建并切换 / 初始化仓库 | Node ESM（host）+ 自包含 CJS（client），零依赖、无构建步骤 |
| `DSH-插件工作台/04-插件-dsh-codex-typography/` | 插件 `dsh-codex-typography` v0.1.0：只改推理行内部排版与块间距，带设置开关 | host 半段是空壳（仅为被 Loader 发现），逻辑全在 client CJS |
| `DSH-插件工作台/02-隔离脚本/` | 用独立 `$DSH_HOME` 启动测试实例 | Windows PowerShell |
| `openspec/` | spec-driven 变更：`changes/`（含 `archive/`）、`specs/`、`config.yaml` | OpenSpec CLI 2.0.0 |
| `artifacts/codex-src/` | 可选的 `openai/codex` 源码快照 | Rust / Bazel / pnpm / just |
| `artifacts/tmp/` | 会话轨迹与取证中间件（如 `session-9559.jsonl`、profile 备份） | JSONL / 杂项 |

## Commands（已实测）

`cwd` 相对 `DSH-插件工作台\`：

| cwd | 用途 | 命令 | ~耗时 |
|-----|------|------|-------|
| `01-插件-dsh-codex-parity` | 全量离线测试 | `npm test` | 数秒 |
| `01-插件-dsh-codex-parity` | 单套件 | `node tests/host.test.mjs`、`node tests/host-integration.test.mjs`、`node tests/client-contract.test.mjs`、`node tests/package.test.mjs` | 数秒 |
| `01-插件-dsh-codex-parity` | 重新打包 | `node scripts/pack.mjs` | <1s |
| `01-插件-dsh-codex-parity` | 在线验证（需运行中的主机） | `$env:DSH_TRUST_TOKEN='<token>'; node tests/live-verify.mjs <origin>` | 需主机 |
| `04-插件-dsh-codex-typography` | 离线测试 | `npm test` | <1s |
| `04-插件-dsh-codex-typography` | 重新打包 | `node scripts/pack.mjs` | <1s |

隔离测试实例（`cwd = DSH-插件工作台\02-隔离脚本`，home 固定为 `E:\dsh-test-home`）：

```powershell
powershell -ExecutionPolicy Bypass -File .\dsh-test.ps1 --profile desktop --help
.\启动-测试实例.ps1   # 启动 GUI；必须先完全退出 DSH NEXT（单实例锁）
```

旧交接中 `E:\DeepSeek项目\插件试验\deepseek-harness` 的源码检出路径目前不存在。

OpenSpec CLI：`openspec list --json` 看进行中 change、`openspec list --specs --json` 看主 spec、`openspec validate --all` 校验。

## 文档与 CI

| 位置 | 用途 |
|------|------|
| `docs/ARCHITECTURE.md` | 系统总览、组件图、依赖规则、数据流、关键决策 —— 改动架构前先读 |
| `docs/exec-plans/active/`、`completed/` | 执行计划归档目录 |
| `scripts/verify-harness.sh` | harness 一致性校验器（引用是否失效、命令是否对上、CI 是否在位） |
| `.github/workflows/harness-verify.yml` | 每个 PR / push 跑 harness 校验 + 两个插件的 Node 24 离线测试 |

本地跑校验（Windows 上没有 `bash`，用 Git 自带的）：

```powershell
& 'C:\Program Files\Git\bin\bash.exe' scripts/verify-harness.sh --level=2 --format=text
```
## File Map

```
DSH-插件工作台/
  00-交接说明.md                 2026-09-30 历史快照（只作背景，当前约束见 docs/ARCHITECTURE.md）
  给Codex的启动指令.md            历史启动指令
  01-插件-dsh-codex-parity/
    dist/formal-host.mjs         主机半段：7 个 Git RPC 路由（手写源码，非构建产物）
    dist/formal-client.cjs       客户端半段：Git 按钮 + 菜单/分支面板/提交弹窗 + toast（手写源码，非构建产物）
    cordis.patch.yml             插件挂载点
    tests/                       5 个独立 Node 测试，无测试框架
    scripts/pack.mjs             自写 ustar+gzip 打包器 -> release/*.tgz
    docs/调研报告.md              生态调研 + 设计决策
  02-隔离脚本/                    dsh-test.ps1（CLI）/ 启动-测试实例.ps1（GUI）
  03-源码检出说明/                 deepseek-harness 检出状态
  04-插件-dsh-codex-typography/
    dist/formal-client.cjs       推理排版规则 + 设置开关（手写源码）
    dist/formal-host.mjs         空壳主机半段（只为被 Loader 发现）
    tests/                       客户端契约 + 发布包一致性测试，无测试框架
openspec/                      changes/ 与 specs/
artifacts/codex-src/            openai/codex 快照（d420560，2026-09-30）
```

## Golden Samples（照抄这些写法）

| 要做 | 参考 | 关键模式 |
|------|------|----------|
| 加测试 | 01 的 `tests/host.test.mjs` | 自写 `check/checkAsync` + 计数，末尾打印 `N passed, M failed`，失败即非零退出 |
| 加主机路由 | 01 的 `dist/formal-host.mjs` | 在 `apply()` 内等 `connection` 服务出现再注册；错误返回 coded envelope，不抛异常 |
| 加客户端 UI | 01 的 `dist/formal-client.cjs` | 槽位经 `ctx` 注入（如 `slots.inject('shell.overlay')`）；头部按钮注册 `conversation.session.header.utilities` 并用 `order` 排序落位，不手写 DOM 注入、不用哈希类名 |
| 加推理排版规则 | 04 的 `dist/formal-client.cjs` | 规则只锚 `[data-variant="think"]` 作用域；单例 `style[data-plugin]` 标签；偏好键独立（`dsh-codex-typography.preferences.v1`） |
| 改打包 | `scripts/pack.mjs` | `package.json#files` 是出货清单的唯一来源；两个插件的输出文件名不同 |

## 硬性约束（改动前必读）

1. **从不解析或改写 `session.vN.jsonl.zstd`** —— 会话变更一律走 RPC；删除只做目录 `rename`。
2. **从不触碰 `$DSH_HOME/attachments` 与 `$DSH_HOME/cache`** —— 内容寻址的共享数据，删了会坏别的会话。
3. **`export const inject = []` 是故意的（01 与 04 都这样）** —— 写成 `['connection']` 会让插件在缺 web-app 的 profile 里静默 `pending`，`apply()` 永不执行。
4. **Git 按钮注册官方槽位 `conversation.session.header.utilities`，`order: -20`** —— 该槽 `kind: list` 且升序渲染，原生 workspace pill（`open-in-app`）占 `order: -10`，故更小的 order 让 Git 按钮落在它紧左侧。不要改回手写 DOM 注入（`querySelector` + `insertBefore` 到 `[data-open-target]` 前）或 `setInterval` 轮询：宿主 `dsh-client-modules` 会按 `data-plugin` 清理插件样式，注入式按钮会因此在运行中退化成无样式、菜单落到视口外，且只有重启才能恢复。浮层仍挂 `document.body`，靠 `gitPlace()` 内联 `position:fixed` 定位。别注册 `conversation.chat.node`：它是 keyed slot，同 key 再注册会抛错。
5. **不要让两个应用同时指向同一个 `$DSH_HOME`** —— 会争抢 `profiles/desktop/lock`。

## Heuristics

| 场景 | 做法 |
|------|------|
| 改 `dist/` 下任一文件 | 等于改源码（无构建步骤）；改完跑 `npm test` 并 `node scripts/pack.mjs` 重新打包 |
| 要加依赖 | 先停手问用户：本插件刻意零依赖，`package.json` 无 dependencies |
| 测试行为分层 | 集成测试覆盖的就不再加 e2e；一次性验证用临时脚本，不进 `tests/` |
| 需要一条命令跑起来 | 用 PowerShell 原生语法（`-LiteralPath`、`2>$null`、`Select-String`）；路径含中文与空格 |
| 回复语言 | 中文；tool/API 名称保留英文 |

## Codebase State（2026-11-29 核实）

- 两个插件的功能与限制以各自 `README.md` 和当前源码为准；安装状态与隔离 home 状态需现场核实。
- `00-交接说明.md` / `给Codex的启动指令.md` 是历史快照，功能、测试数量和绝对路径均可能过时。
- OpenSpec 包含 `dsh-codex-git-panel`、`dsh-codex-git-panel-slots` 和 `dsh-reasoning-parity` 三个 change；规格与当前实现有差异时先核实需求，不擅自删除要求。
- `dsh-reasoning-parity` 的“未展开推理只呈现单行摘要”仍未实现，change 保留未完成 task 6.1，不能按已完成归档。

## Boundaries

**Always**
- 改完跑对应测试并贴出命令输出，不凭「应该没问题」交付。
- 修改前先读 `docs/ARCHITECTURE.md` 和对应插件的 `README.md`；`00-交接说明.md` 只作历史背景。
- 用 `-LiteralPath` 处理含中文/空格的路径。
- **Changelog:** 仓库没有 `CHANGELOG.md`；发布提交后用 `gh release create --generate-notes` 从合并提交生成 GitHub Release notes。

**Ask First**
- 新增依赖，或改动 `engines.dsh` 版本区间。
- 改动 `cordis.patch.yml` 的挂载 id。

**Never**
- 在插件目录假设存在构建管线；`artifacts/codex-src/` 是嵌套 git 检出，别把它提交进外层仓库（已被 .gitignore）。
- 弱化、跳过或删除测试来让其通过。

## Scoped AGENTS.md

本仓库**不跟踪** `artifacts/` 下的任何内容（上游快照与会话轨迹都在 `.gitignore` 里），
所以下面这些 scoped 规则文件只存在于本地工作副本，干净克隆里没有：

- [`artifacts/codex-src/AGENTS.md`](./artifacts/codex-src/AGENTS.md)：上游 `openai/codex` 自带规则，改那边的代码时必读。
- [`artifacts/codex-src/codex-rs/tui/src/bottom_pane/AGENTS.md`](./artifacts/codex-src/codex-rs/tui/src/bottom_pane/AGENTS.md)：上游 TUI 底部面板规则。

> 根文件与 scoped 文件冲突时，以最近的 `AGENTS.md` 为准。
