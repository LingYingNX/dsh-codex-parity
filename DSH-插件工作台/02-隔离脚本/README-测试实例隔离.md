# DSH 测试实例：让两个 DeepSeek 互不干扰

## 问题根源（已取证）

两个应用**共用同一个 Harness 家目录**，因为它们都只做同一件事：

```js
// 两个应用的 main.js 里逐字相同的逻辑
function resolveDshHome(configured, env = process.env) {
  const fromEnv = env.DSH_HOME
  return resolve(expandHomePath(
    configured ?? (fromEnv?.trim() ? fromEnv : defaultDshHome())
  ))
}
function defaultDshHome() { return join(homedir(), '.dsh') }   // ← 都是 ".dsh"
```

结果就是两边都落在 `~/.dsh`，于是共享了：

| 共享的东西 | 路径 | 影响 |
|---|---|---|
| **插件** | `~/.dsh/profiles/desktop/` | 你在 A 装的插件 B 也有，`bundles` 列表互相覆盖 |
| 会话历史 | `~/.dsh/sessions/` | 两边看到同一批对话 |
| 凭据 | `~/.dsh/.credentials.yaml` | 共享登录态 |
| 设置 | `~/.dsh/settings.yaml*`、`~/.dsh/storages/` | 共享偏好 |
| 日志/附件/缓存 | `~/.dsh/logs`、`attachments`、`cache` | 混在一起 |

**已经隔离的部分**（不用管）：两个应用的 Electron `userData` 天然不同 ——
老应用是 `%APPDATA%\DSH Desktop`，新应用是 `%APPDATA%\@deepseek-ai\dsh-desktop`。
所以窗口状态、GPU 缓存、localStorage 本来就不冲突。**只有 Harness 家目录是共享的。**

两个应用的版本也不同，这也是为什么要隔离：
- 老应用 `DSH Desktop` — `dsh-plugin-desktop` **2.0.17**（stable）
- 新应用 `DeepSeek Harness` — `@deepseek-ai/dsh-desktop` **0.2.0-rc.2**（nightly）

---

## 解决方案：给测试实例一个独立的 `$DSH_HOME`

`DSH_HOME` 的优先级是 **显式配置 > `$DSH_HOME` > `~/.dsh`**，所以只要在启动测试实例时
把 `DSH_HOME` 指到别处，它就会用一套全新的家目录。

**已实测确认**：用 `DSH_HOME=<独立目录>` 调用新应用自带的 CLI，它找到了该目录下的
profile；不设 `DSH_HOME` 时，同一个 profile 名就找不到了。重定向确实生效。

另外确认：**老应用没有"数据目录重定向"状态文件**（新应用也移除了这层机制），
所以 `DSH_HOME` 是唯一且干净的开关。

---

## 怎么用

目录 `E:\DeepSeek项目\dsh-test-instance\` 下有两个脚本。

### 启动测试实例

双击或右键运行：

```
启动-测试实例.ps1
```

它会用 `DSH_HOME=E:\DeepSeek项目\dsh-test-home` 启动新应用。
**你的日常应用不受任何影响**，继续用 `~/.dsh`。

（脚本均为 UTF-8 BOM，否则 Windows PowerShell 会按 ANSI 解码、把中文路径读坏。）

### 给测试实例装插件

```
.\dsh-test.ps1 plugin --profile desktop add .\你的插件.tgz
.\dsh-test.ps1 plugin --profile desktop remove 你的插件名
.\dsh-test.ps1 plugin --profile desktop list
```

这个包装脚本会自动设好 `DSH_HOME`，所以永远不会碰到 `~/.dsh`。

---

## 重要：正确的操作顺序

CLI 会拒绝在 profile 初始化之前装插件，报错是：

```
dsh: Error: Open DeepSeek Harness Desktop once to initialize its profile,
     then fully quit it before running dsh plugin --profile desktop.
```

所以第一次使用必须按这个顺序：

```
① 运行 启动-测试实例.ps1        ← 初始化 E:\DeepSeek项目\dsh-test-home
② 完全退出该应用
③ .\dsh-test.ps1 plugin ... add ← 现在可以装插件了
④ 再次运行 启动-测试实例.ps1     ← 插件生效
```

之后 ②③④ 循环即可。

---

## 两个实例能同时运行

已验证：新应用走 Electron 的 `requestSingleInstanceLock()`，锁在**它自己的**
`%APPDATA%\@deepseek-ai\dsh-desktop` 里；老应用锁在 `%APPDATA%\DSH Desktop`。
两者互相独立，**可以同时开着**。

> ⚠️ 但**不要**让两个实例指向同一个 `$DSH_HOME` 并同时运行 ——
> 它们会争抢 `~/.dsh/profiles/desktop/lock`。

---

## 三种方案的取舍

| 方案 | 做到什么 | 代价 | 建议 |
|---|---|---|---|
| **A. 两个应用，两套 `DSH_HOME`**（本文） | 插件、会话、凭据、设置**全部隔离** | 需用脚本启动；测试实例要重新登录一次、`sessions` 从零开始 | ✅ **推荐** |
| B. 保留同一个 `~/.dsh`，只换 profile 名 | 插件列表隔离 | 会话/凭据/设置**仍共享**；且新应用写死了 `profiles/desktop`，手动改 profile 名容易被升级覆盖 | ⚠️ 不彻底 |
| C. 只靠应用的「数据目录」设置搬家 | 界面化操作 | 两应用共用同一份"重定向状态"文件，互相覆盖；新应用已移除该机制 | ❌ 会打架 |

---

## 提醒：当前状态需要先收拾一下

你现在两个应用**都在运行**（新应用 14:26 启动，老应用 14:29 启动），
而它们**都在用 `~/.dsh/profiles/desktop`**。

从文件时间戳看，新应用已经动过这个 profile：

```
14:28:55  cordis.patch.yml     ← 被新应用重写过
14:29:31  package.json          ← 被新应用重写过
14:29:10  .dsh-market
```

这解释了之前 `desktop` profile 里出现的那份插件组合 —— 有 `dsh-plugin-desktop`
（老应用）和 `dsh-community-market`（新应用）的条目混在一起，而且
`dsh-codex-parity` 被列进了 `deselectedBundles`（新应用不认识它，就把它禁用了）。

**建议的顺序**：

1. 两个应用都**关掉**
2. 先备份：`Copy-Item ~/.dsh/profiles/desktop ~/dsh-profile-backup -Recurse`
3. 用 `启动-测试实例.ps1` 启动新应用一次（它从空的 `dsh-test-home` 开始，不会碰 `~/.dsh`）
4. 老应用照常启动，`~/.dsh` 归它独占
5. 按需在新应用的隔离 home 里重装你真正想测的插件

因为新应用是 nightly（`0.2.0-rc.2`），它的 profile 结构本来就和老应用不同；
分开之后两边都能正常初始化，不用再修修补补。

---

## 附：这次动过什么

创建：

- `dsh-test-instance/dsh-test.ps1` — CLI 包装（自动设 `DSH_HOME`）
- `dsh-test-instance/启动-测试实例.ps1` — 启动隔离测试实例
- `dsh-test-instance/_add-bom.mjs` — 给 ps1 加 UTF-8 BOM 的小工具
- `dsh-test-instance/README-测试实例隔离.md` — 本文

删除（都是我自己创建的临时物，没有动你的数据）：

- `E:\DeepSeek项目\插件试验\test-home` — 用于验证 `DSH_HOME` 的探针目录
- `E:\DeepSeek项目\dsh-test-home` — 测试启动时创建的，已清空待用
- `E:\DeepSeek项目\琐碎事件\_newapp_asar` — 新应用 asar 的提取产物
- 两个 `.cmd` 版本脚本 — 被 cmd 按 OEM 码页解码导致中文路径损坏，已改为 `.ps1`

**你的 `~/.dsh` 和 `~/.dsh/profiles/desktop` 没有被本回答修改过。**
