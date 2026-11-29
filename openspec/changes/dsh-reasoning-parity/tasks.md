# Tasks

## 1. 推理排版：层级与强调

- [x] 1.1 在 `01-插件-dsh-codex-parity/dist/formal-client.cjs` 的样式段新增「推理排版」规则块（独立成段并加前缀注释，避免与既有规则混排），限定在推理作用域内恢复 `h1`-`h6` 的字号/字重层级，并把正文从最低对比度提到次级；验证：`node tests/client-contract.test.mjs` 通过，且新增断言覆盖这些规则的存在与作用域。
- [x] 1.2 在 `tests/client-contract.test.mjs` 增加断言：层级与强调规则只锚推理作用域（`[data-variant="think"]` 一类），不得命中回复正文；验证：先在未改样式的副本上确认断言失败，再确认改动后通过。
- [x] 1.3 在插件 `README.md` 增补「排版」小节，写明生效范围（只改推理行内部）与关闭方式；验证：README 中的设置项名称与实现里读写的偏好键一致。

## 2. 垂直间距刻度

- [x] 2.1 在插件作用域内把块间距收敛为单一刻度：覆盖 `--dsh-chat-flow-gap`，并消除段落 margin 与容器 gap 的叠加；验证：`node tests/client-contract.test.mjs` 新增断言确认只存在一个间距常量，且覆盖规则位于推理/过程行所在的流容器作用域内。
- [x] 2.2 用更高权重压过代码块的重叠外边距（宿主 `.block:not(:last-child)` 的 `margin-bottom: 11px` 与 compact 的 `margin: 4px 0` 同权重竞争）；验证：契约测试断言该规则存在且权重高于宿主同权规则，并在注释里写明依据的选择器；计算值留到 4.2 真机确认。

## 3. 设置开关与降级

- [x] 3.1 在设置页增加「Codex 排版」开关，使用 `dsh-codex-typography.preferences.v1` 并在启动时应用；关闭时从注入的样式表里去掉排版规则（实测行为与「移除样式节点」等价：关闭后页面不再承载任何本能力的样式），无需重载；验证：`node tests/client-contract.test.mjs` 覆盖开关的读写与样式表内容切换。
- [x] 3.2 实现并测试降级路径：锚点缺失时 DOM 层直接返回，样式规则对不存在的选择器不产生副作用，且不抛异常；验证：在 `tests/client-contract.test.mjs` 用一份不含锚点的 DOM 断言不抛、且不注入新节点。
- [x] 3.3 在 `README.md` 记录已知限制：规则依赖宿主内部数据属性与 CSS 变量，DSH 升级后可能失效，失效时按原生排版渲染；验证：README 的限制描述与实际依赖的锚点清单一致。

## 4. 打包与真机验证

- [x] 4.1 跑 `npm test`（4 套离线，现为 124 项）确认全绿，再执行 `node scripts/pack.mjs` 重新打包；验证：命令退出码为 0，`release/*.tgz` 的修改时间刷新且 `package.test.mjs` 通过。
- [x] 4.2 在独立 `$DSH_HOME` 的隔离实例装载后真机检查：展开推理时标题层级可辨、正文对比度高于工具行、相邻块间距一致且代码块上下间距无跳变；验证：目视逐项确认，并记录与设计预期的偏差。实测（隔离实例 `web` profile，真机 DOM 计算值）：正文颜色 `rgb(97,102,107)`=`--dsw-alias-label-secondary`（宿主原为 tertiary）、列表项 4px=`calc(gap/2)`、列容器与过程组 body 均为 8px。偏差：过程组 body 初次仍为 6px（宿主同权重规则按顺序胜出），已改用 `!important` 后复测为 8px。未观察到：该夹具的推理正文没有标题与代码块，`h1`-`h6` 与 `pre` 只经契约测试验证。
- [x] 4.3 验证呈现层不改数据：装载前后对同一 `session.vN.jsonl.zstd` 取哈希并比对；验证：哈希一致。实测：隔离实例首次打开夹具后文件由 1455 帧变为 1456 帧，新增一条宿主自己的 `session/end-seed`（+83 字节）；移除插件后重复同一操作，得到完全相同的写入，因此该写入属宿主行为，非本次呈现层所致。日常 home 的原件自始至终未变（SHA256 `FD8DE51C…`，mtime 13:28:47）。

## 5. 拆分为独立插件（范围变更）

- [x] 5.1 新建 `DSH-插件工作台/04-插件-dsh-codex-typography`：空主机半段（只为进宿主 Loader）+ 客户端半段（排版唯一职责），补齐 `package.json` / `cordis.patch.yml` / 打包器 / README / LICENSE；验证：`node tests/client-contract.test.mjs` 14 项全绿，`node scripts/pack.mjs` 产出 7.6 KB 的 tgz。
- [x] 5.2 从 `dsh-codex-parity` 移除排版实现（`TYPOGRAPHY_CSS` 样式块、`codexTypography` 偏好项、设置行、对应契约测试与 README 章节）；验证：`npm test` 四套 40/26/27/22 全绿，且 `dist/` 与 `README.md` 中不再出现 `typography` / `dcp-type-gap` / `Codex 排版`。

## 6. 未完成：未展开推理的单行摘要

- [ ] 6.1 按规格实现“推理未展开时只呈现单行摘要”，运行中随新段落更新、结束后保持收起；验证：真实会话视图与自动化测试均覆盖，不能只靠 CSS 排版代替。
