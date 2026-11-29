# Design

## Context

改动的动机见 proposal.md - Why。这里只记塑造方案的现状与约束：

- 客户端是自包含 CJS（`dist/formal-client.cjs`），通过 `globalThis.__ModuleLoader__.load({ id, factory })` 注册，`apply(ctx)` 里拿到 `ctx`，`inject: ['slots']` 是唯一硬依赖。当前注册 `shell.overlay` 与 `conversation.session.header.utilities`。
- 按钮当前由 `installGitButton()` 手写注入：`querySelector('[data-conversation-header] button')` → 按 `aria-label` 正则（`/文件资源管理器|open in|folder/i`）找文件夹按钮 → `closest('[data-open-target]')` 拿分段容器 → `insertBefore` 插到它前面，并 `setInterval(mount, 1500)` 维持。
- 宿主槽位目录（`dsh-cordis-client-runner`）给出：`conversation.session.header.utilities` 是 `kind: list`、右对齐、**升序**排列；原生文件夹按钮 `open-in-app` 在该槽 `order: -10`。
- 列表槽的占用者各自拥有独立 seat（React 渲染的兄弟节点），不是塞进同一个分段控件。
- 浮层（菜单/分支面板/弹窗）当前挂 `document.body`，靠 `gitPlace()` 写 `left/top` 定位；上一轮已给 `gitPlace()` 补了内联 `position: fixed`。
- 上一轮已加 `insertStyles()` 自愈（在 `apply()`、三个 mount 函数、以及 1.5s 轮询里重断言样式），并给 `rpcCall` 加了 30s deadline。

## Goals / Non-Goals

**Goals:**
- 按钮改由槽位承载，宿主 React 持有其 DOM，位置与生命周期交给头部布局。
- 消除「手写 DOM 注入 + 盲轮询」这一缺陷来源，同时不改变任何用户可见行为（菜单内容、操作、刷新时机、按钮外观）。
- 样式恢复能力保留并补齐官方约定的 `data-plugin-css`。

**Non-Goals:**
- 不改 Host 半段与任何 `git*` RPC。
- 不改菜单/分支面板/弹窗的内容与交互，不改浮层仍是 `document.body` 子节点这一形态。
- 不做暗色主题专门适配（槽位拿到主题变量是顺带收益，不是本次目标）。
- 不引入构建步骤或新运行时依赖。

## Decisions

| 决策 | 选择 | 备选与理由 |
|------|------|-----------|
| 挂载机制 | `ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({ name, id: 'codex-parity-git', order }, Component))` | 备选：继续 DOM 注入（现方案）、`conversation.session.header.corner`（single，只能一个占用者，会与原生冲突）、`conversation.header.leading`（最左，但脱离文件夹按钮语境）。选 utilities 因它是 list 槽、正是文件夹按钮所在，能满足「文件夹按钮左侧」。 |
| 排序位 | `order` 取小于 -10 的值（如 -20） | utilities 升序排列，`open-in-app` 为 -10；更小即排在它前面（左）。这是「落在文件夹按钮紧左侧」的唯一杠杆。 |
| 按钮组件形态 | 槽位组件直接渲染按钮（`React.createElement` 或等价），DOM 由宿主 React 管理 | 备选：组件内 `useEffect` 再 `querySelector` 注入（等于把注入搬进 React，未解决根因）。选直接渲染，让宿主拥有节点。 |
| 浮层定位来源 | 以槽位按钮自身节点作 `anchor` 传给 `gitPlace()` | 备选：保留 `[data-open-target]` 语义。按钮不再是 DOM 注入节点后该语义消失，改为按按钮 rect 定位，`gitPlace()` 签名不变。 |
| 样式恢复 | 保留 `insertStyles()` 自愈；插入守卫改用 `data-plugin-css`，并同时设 `data-plugin` | 官方范式（`dsh-client-ui-open-in-app`）用 `data-plugin-css` 作去重 key、`data-plugin` 作归属标记，二者并存；`removeOwnedStyles` 按 `data-plugin` 匹配，两个都要有。 |
| 轮询去留 | 删除 `setInterval(mount, 1500)` | 备选：换成 `MutationObserver`。按钮交给槽位后，宿主 React 自己维护它，不再需要观察/重挂；真正还需守护的只剩样式表，而样式已在每个 mount 点自愈 + 槽位/浮层挂载时重断言。若后续发现仍需事件驱动监护，再引入 `MutationObserver`（社区自插 DOM 者皆用 MutationObserver/rAF）。 |

## Risks / Trade-offs

- [DSH 升级改变 utilities 槽或 open-in-app 的 order] → 按钮位置随之偏移，但不会静默改行为；失效表现是位置不对而非按钮消失。已在 spec 中以「order 小于原生」的表达锁定契约，而非硬编码具体数值。
- [删除轮询后，若宿主真的会移除槽位渲染的按钮] → 概率低（宿主不会删自己渲染的节点）。若出现，回退手段是加 `MutationObserver` 监护槽位容器；本 design 记为已知的后续手段，不在本次实现。
- [浮层仍挂 document.body，宿主若清 body 子节点会受影响] → 与本次改动无关的既有形态；保持现状以缩小改动面。
- [package.json#dsh.client.inject 是否需要加 ui-conversation] → 待实现时以「加载后能注册成功」为准验证：若缺声明导致槽位不可见，则补 `@deepseek-ai/dsh-client-ui-conversation`；这是实现期的一个小验证点，不影响方案。

## Migration Plan

1. 改 `dist/formal-client.cjs`：加槽位注册与按钮组件；删除 `installGitButton()` 的注入与轮询；`insertStyles()` 补 `data-plugin-css`；`gitPlace()` 的 anchor 改由槽位按钮传入。
2. 同步测试：`client-contract.test.mjs` 里「按钮锚定工作区 pill 左侧」的断言改为断言槽位注册与 order 关系；保留样式自愈回归断言。
3. 改 `AGENTS.md` 硬性约束第 4 条：由「Git 按钮走 DOM 层是故意的」改为记录槽位注册方式与 order 契约。
4. `node scripts/pack.mjs` 重新打包；`npm test` 全量跑通。
5. 同步已安装副本：`remove` → `add` 到 `~/.dsh/profiles/desktop`（pnpm 对 file: 依赖做指纹比对，跳过解包，故必须先 remove），校验安装副本与源文件 hash 一致。
6. 回滚策略：撤销 `dist/formal-client.cjs` 与测试改动后重打包重装即可；Host 与数据无变化，无数据迁移。
