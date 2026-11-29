# [历史快照] DSH 插件工作台 — 给 Codex 的启动指令

> **状态：2026-09-30 历史快照，已冻结。**
> 下列“立即要做”的步骤属于当时的接手任务，现仅用于追溯，不应再按本文操作。
> 当前架构见 [`../docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md)，隔离实例操作见 [`02-隔离脚本/README-测试实例隔离.md`](02-隔离脚本/README-测试实例隔离.md)。

---

## 一句话背景

我做了一个 DeepSeek Harness 插件 `dsh-codex-parity`（复刻 Codex 桌面版的四项对话功能），
代码和测试都完成了，但**现在没在你的应用里生效**，而且隔离测试环境的路径**已经失效**。
需要你（Codex）接手把它跑通。

---

## 先读这个

**`00-交接说明.md`** —— 完整交接快照，含所有已核实的事实、路径、坑。
**`03-源码检出说明\源码检出说明.md`** —— 源码检出的当前状态与后续步骤。

---

## 立即要做的四件事

### ① 确认插件代码可用

```powershell
cd "C:\Users\LYNX\Desktop\DSH-插件工作台\01-插件-dsh-codex-parity"
node tests/host.test.mjs
node tests/host-integration.test.mjs
node tests/client-contract.test.mjs
node tests/package.test.mjs
```

预期：38 / 26 / 18 / 22 全绿。这是环境自检。

### ② 让插件真正生效

现状（已核实）：包已装进 `~/.dsh/profiles/desktop`，但 `dsh.profile.bundles` **不含它**，
且它被列在 `desktopDeselectedBundles` 里 —— 所以 loader 不挂载它。

- **推荐**：打开 DSH Desktop → 设置 → 插件 → 找到 `dsh-codex-parity` → 重新勾选 → 重启
- 或手工：把它加回 `bundles` 数组、从 `desktopDeselectedBundles` 移除、重启

### ③ 修好隔离环境（二选一）

`02-隔离脚本\` 里两个 ps1 指向 `E:\DeepSeek项目\插件试验\...`，**该路径已不存在**（应用被卸载）。

- **方案 X（轻量）**：改 `$DshTestCli`，用 `Get-Command dsh` 动态取真实路径
- **方案 Y（推荐）**：走源码 —— 见 `03-源码检出说明\`，用 `$DSH_HOME` 隔离

### ④ 人眼验收 UI

**此前从未目视验证过界面** —— 只验证到 RPC 层（HTTP 200、错误码、真实文件系统的回收站往返）。
重启后请逐项确认：

- [ ] 悬停用户消息出现操作条（⑂ 添加到新对话 / ▯ 在侧边栏提问 / ✎ 编辑并重发）
- [ ] 「编辑并重发」**只对最新一条**用户消息可用
- [ ] 右侧栏能打开「侧边提问」面板，能读到会话、能追问
- [ ] 左侧会话行 `⋯` 菜单有「删除会话」
- [ ] **会话行右键**也能弹出菜单（重命名 / 复制为新对话 / 删除会话）
- [ ] 删除后底部 Toast 有「撤销」，设置页「Codex 功能复刻」里有回收站

---

## 硬性约束（改动前务必先读 `00-交接说明.md` §2）

1. 从不解压或改写 `session.vN.jsonl.zstd`
2. 从不触碰 `$DSH_HOME/attachments` 和 `$DSH_HOME/cache`
3. `export const inject = []` **是故意的** —— 别顺手填回 `['connection']`
4. 消息操作条走 DOM 层是**故意的** —— `conversation.chat.node` 是 keyed slot，重复注册同 key 会抛错
5. **不要让两个应用同时指向同一个 `$DSH_HOME`** —— 会争抢 `profiles/desktop/lock`

---

## 关键路径速查

| 东西 | 路径 |
|---|---|
| 插件源码 | `C:\Users\LYNX\Desktop\DSH-插件工作台\01-插件-dsh-codex-parity\` |
| 安装包 | 同上 `\release\dsh-codex-parity-0.1.0.tgz` |
| 隔离脚本 | `C:\Users\LYNX\Desktop\DSH-插件工作台\02-隔离脚本\` |
| 源码检出 | `E:\DeepSeek项目\插件试验\deepseek-harness` |
| 日常应用 | `D:\DeepSeek\DSH Desktop`（2.0.17，正在运行） |
| 日常 home | `C:\Users\LYNX\.dsh` |
| profile | `C:\Users\LYNX\.dsh\profiles\desktop\` |

原始位置（未删除）：插件 `E:\DeepSeek项目\琐碎事件\dsh-codex-parity\`，
脚本 `E:\DeepSeek项目\dsh-test-instance\`。
