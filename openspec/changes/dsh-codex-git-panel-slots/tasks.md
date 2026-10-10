# Tasks

## 1. 按钮迁移到槽位

- [x] 1.1 在 `dist/formal-client.cjs` 里新增槽位组件：`ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({ name: 'conversation.session.header.utilities', id: 'codex-parity-git', order: -20 }, GitButton))`，组件直接渲染 Git 图标 + 「Git」文字的按钮；验证：`npm test` 通过，且 `client-contract.test.mjs` 断言注册名与 `order < -10`
- [x] 1.2 删除 `installGitButton()` 的 DOM 注入与 `setInterval(mount, 1500)` 轮询，以及它对 `installGitButton` 的调用与 effect 清理分支；验证：`node --check dist/formal-client.cjs` 通过，且源码中不再出现 `setInterval` 与 `data-open-target` 查询
- [x] 1.3 浮层定位改为以槽位按钮节点作 anchor 传给 `gitPlace()`（`toggleGitMenu(anchor)` 的来源改为按钮自身引用）；验证：`client-contract.test.mjs` 里菜单/分支面板挂载后 `style.position === 'fixed'`
- [x] 1.4 校验 `package.json#dsh.client.inject` 是否需补 `@deepseek-ai/dsh-client-ui-conversation`：如缺声明导致槽位不可见则补上；验证：装到 desktop profile 后按钮可见（人工目视），否则记录该声明为必需

## 2. 样式约定与自愈

- [x] 2.1 `insertStyles()` 同时设 `data-plugin` 与 `data-plugin-css`（`pluginId + '/client.css'`），插入守卫改用 `data-plugin-css` 查询；验证：`client-contract.test.mjs` 断言标签带两个属性
- [x] 2.2 保留并回归样式自愈：宿主移除插件 `style` 标签后，打开任一浮层即恢复（固定定位不丢）；验证：新增/保留的回归断言在移除样式后仍绿
- [x] 2.3 同步 `client-contract.test.mjs` 中「按钮锚定工作区 pill 左侧 / 使用 Git glyph」两条断言到新机制（断言槽位注册与 order 关系，而非 DOM 注入顺序）；验证：`node tests/client-contract.test.mjs` 全绿

## 3. 打包、安装与文档

- [x] 3.1 `node scripts/pack.mjs` 重新打包；验证：`tests/package.test.mjs` 中「工作区与归档一致」类断言通过（tar 解包一项在 Windows/MSYS 下的既有失败不算本次回归）
- [x] 3.2 同步已安装副本：对 `~/.dsh/profiles/desktop` 执行 `remove` 再 `add`；验证：安装副本 `dist/formal-client.cjs` 与工作区源文件 sha256 一致，且 profile `dependencies` 与 `bundles` 完好
- [x] 3.3 更新仓库根 `AGENTS.md` 硬性约束第 4 条：由「Git 按钮走 DOM 层是故意的」改为记录槽位注册（`conversation.session.header.utilities`，order 小于原生文件夹按钮）与浮层定位方式；验证：`openspec validate --changes` 通过且约束文字与实现一致
- [x] 3.4 全量 `npm test` 跑通并贴出输出（21 + 19 + 34 + 15 项，0 失败，tar 解包一项除外）

## Workflow follow-up

- 归档前确认 `dsh-codex-git-panel` 与 `dsh-reasoning-parity` 两个已完成 change 的归档顺序，避免 `git-panel` 主 spec 生成顺序影响本 change 的 delta 语义。
- 归档本 change 后运行 `openspec validate --all`。
