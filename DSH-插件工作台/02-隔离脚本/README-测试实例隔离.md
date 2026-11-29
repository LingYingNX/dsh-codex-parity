# DSH 隔离测试实例

这两个脚本用独立 `$DSH_HOME` 启动 `D:\DSH NEXT\DSH NEXT.exe`，日常实例继续使用默认的 `~/.dsh`。

## 本机路径

| 对象 | 路径 |
|---|---|
| 应用 | `D:\DSH NEXT\DSH NEXT.exe` |
| 打包目录 | `D:\DSH NEXT\resources\app.asar` |
| CLI 入口 | `D:\DSH NEXT\resources\app.asar\node_modules\@deepseek-ai\dsh\lib\bin.js` |
| 隔离 home | `E:\dsh-test-home` |

CLI 在 `app.asar` 内，普通 `Test-Path` 不能检查归档内文件。脚本先确认 `app.asar`，再以 `ELECTRON_RUN_AS_NODE=1` 让应用自身解析内部入口。当前版本已实测 `--help` 返回 0。

## CLI

在 `DSH-插件工作台\02-隔离脚本` 目录运行：

```powershell
.\dsh-test.ps1 --help
.\dsh-test.ps1 --profile desktop --dump-config
.\dsh-test.ps1 plugin --profile desktop add .\release\插件.tgz
.\dsh-test.ps1 plugin --profile desktop list
```

脚本会把 `DSH_HOME` 覆盖为 `E:\dsh-test-home`，并使用 Node 模式，不会创建第二个 GUI 或争用应用单实例锁。

## GUI

先完全退出所有 `DSH NEXT` 进程，再运行：

```powershell
.\启动-测试实例.ps1
.\启动-测试实例.ps1 -Console
```

应用按用户持有单实例锁；日常实例仍在运行时，第二次启动只会激活已有窗口并忽略新的 `DSH_HOME`。`-Console` 保留日志窗口。

## 首次使用

1. 完全退出日常 `DSH NEXT`。
2. 运行 `.\启动-测试实例.ps1` 初始化 `E:\dsh-test-home\profiles\desktop`。
3. 完全退出测试实例。
4. 用 `.\dsh-test.ps1 plugin --profile desktop add <插件.tgz>` 安装插件。
5. 再次运行 `.\启动-测试实例.ps1`。

后续重装插件时保持“退出 GUI → CLI 安装 → 启动 GUI”的顺序。

## 边界

- 不要让 GUI 和 CLI 同时使用同一个 `$DSH_HOME`，它们会争抢 profile 锁。
- 不要手动修改 `sessions` 下的 `session.vN.jsonl.zstd`。
- 不要触碰 `$DSH_HOME\attachments` 或 `$DSH_HOME\cache`。
- 应用升级后若 `app.asar` 内部路径变化，用 `asar list D:\DSH NEXT\resources\app.asar` 查找新的 `@deepseek-ai\dsh\lib\bin.js` 入口并同步脚本。
