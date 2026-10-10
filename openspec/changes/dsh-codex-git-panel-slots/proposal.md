# Proposal

## Why

Git 按钮目前靠在 React 子树里手写 DOM 注入维持：`installGitButton()` 用 `querySelector` 找 `[data-open-target]`、`insertBefore` 插到它前面，再用 `setInterval(mount, 1500)` 轮询把按钮搬回原位。这套做法是上一轮「按钮挂久后变灰不可点、必须重启 DSH」缺陷的根因来源——宿主 `dsh-client-modules` 在模块重建时会按 `style[data-plugin]` 删掉插件样式（`removeOwnedStyles`），而插件只在 `apply()` 里插一次样式，轮询又只搬按钮不管样式；同时轮询本身会被宿主 React 重渲染反复冲撞。

调研本机 9 个带 UI 的社区插件与全部官方包后确认：**DSH 的 UI 扩展正道是 Cordis 槽位注册**（`ctx.slots.inject` + `ctx.slots.register`），无一改 DSH 源码或手注入 header；连截图里 Git 按钮右侧那个原生文件夹按钮本身就是 `conversation.session.header.utilities` 槽的占用者（`id: open-in-app`, `order: -10`）。改用槽位让宿主 React 自己持有按钮 DOM，样式被宿主删除的问题**从根上消失**，并自动获得主题变量、暗色模式、hover 态、i18n 与拖拽区正确性。

## What Changes

- **BREAKING**：Git 按钮的挂载方式从「手写 DOM 注入 + 1.5s 轮询」改为注册官方槽位 `conversation.session.header.utilities`，`order` 取小于 `-10` 的值，使其排在原生文件夹按钮（`open-in-app`, `order: -10`）紧左侧、独立成 seat。
- 客户端注册面从 1 个（`shell.overlay`）增为 2 个：`shell.overlay`（toast）与 `conversation.session.header.utilities`（按钮）。
- 删除 `installGitButton()` 的 DOM 注入与 `setInterval(mount, 1500)` 轮询；按钮改为槽位组件渲染。
- 样式的重新断言（上一轮加的 `insertStyles()` 自愈）保留，因为宿主仍可能清理模块拥有的样式；同时按官方约定给 `<style>` 补 `data-plugin-css` 去重属性，并把插入守卫从 `data-plugin` 改为 `data-plugin-css`。
- 菜单/分支面板/弹窗仍挂 `document.body`（浮层形态不变），但其定位不再依赖「按钮属于哪个 DOM 父节点」，改为按槽位按钮自己的 `getBoundingClientRect()` 定位。
- 更新 `AGENTS.md` 中「Git 按钮走 DOM 层是故意的」这条已过时约束，改为记录槽位注册方式。
- 测试同步：`client-contract.test.mjs` 的「按钮锚定工作区 pill 左侧」断言改为断言槽位注册与 order 关系；新增「宿主删除样式后 1.5s 轮询/事件能自愈」的回归断言保留。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `git-panel`: 入口按钮的挂载机制与位置来源改变——由「DOM 注入到工作区 pill 左侧」改为「注册 `conversation.session.header.utilities` 槽、以 order 排序落在原生文件夹按钮左侧」。按钮的可见行为（图标 + 「Git」文字、点击开菜单、独立成组、与右侧按钮有间距）不变；菜单内容、提交/推送/分支/初始化行为、刷新时机均不变。

## Impact

- 改动集中在 `DSH-插件工作台/01-插件-dsh-codex-parity/`：`dist/formal-client.cjs`、`tests/client-contract.test.mjs`、`package.json#dsh.client.inject`（可能需补 `@deepseek-ai/dsh-client-ui-conversation` 依赖声明）、`README.md`。
- 仓库根 `AGENTS.md` 的「硬性约束」第 4 条需要改写。
- Host 半段（`formal-host.mjs`）不受影响。
- 已安装副本（`~/.dsh/profiles/desktop`）需同步重装，避免旧 bundle 继续走 DOM 注入。
- 依赖 DSH 客户端槽位目录 `conversation.session.header.utilities`（`kind: list`，升序）与原生占用者 `open-in-app` 的 `order: -10`；两者若在 DSH 升级中变化，按钮位置会随之偏移，但不会静默改行为。
