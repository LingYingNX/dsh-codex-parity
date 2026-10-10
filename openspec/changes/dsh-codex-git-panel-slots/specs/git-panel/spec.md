# Spec Delta

## ADDED Requirements

### Requirement: Git 入口按钮由官方槽位承载
插件 SHALL 通过注册 DSH 客户端槽位 `conversation.session.header.utilities` 提供 Git 入口按钮，SHALL NOT 用手写 DOM 注入到会话头部、也 SHALL NOT 用定时轮询维护该按钮。按钮的可见形态（Git 图标 + 「Git」文字）、点击打开菜单、独立成组且与相邻控件保持间距的行为 SHALL 保持不变。

#### Scenario: 加载后的注册面
- **WHEN** 插件完成加载
- **THEN** 客户端注册 `shell.overlay` 与 `conversation.session.header.utilities` 两个槽位，且不向会话头部注入任何自有 DOM 节点

#### Scenario: 按钮位置与独立成组
- **WHEN** 会话头部渲染完成
- **THEN** Git 按钮出现在工作区 pill（文件夹图标）左侧、独立成组，与相邻按钮保持间距，点击可打开菜单

#### Scenario: 位置由槽位排序决定
- **WHEN** 插件注册入口按钮
- **THEN** 注册的 `order` 小于原生文件夹按钮的 `order`（-10），使其排列在该按钮紧左侧

#### Scenario: 无选中会话
- **WHEN** 当前没有选中会话
- **THEN** 头部不渲染 Git 按钮，且插件不因此报错

### Requirement: 插件样式在宿主清理后可恢复
插件 SHALL 在每次挂载菜单、分支面板、提交弹窗时重新断言自己的样式表；当宿主移除了插件的 `style` 标签时，插件 SHALL 在用户点击任意入口或下一次挂载时恢复它，使浮层恢复固定定位而非退化为文档流元素。样式标签 SHALL 同时携带 `data-plugin` 与 `data-plugin-css` 两个属性，并以 `data-plugin-css` 作为重复插入的判定依据。

#### Scenario: 宿主移除样式后点击入口
- **WHEN** 宿主移除了插件的样式表，随后用户点击 Git 按钮
- **THEN** 菜单以固定定位弹出，样式已恢复，不需要重启应用

#### Scenario: 重复挂载不产生重复样式
- **WHEN** 菜单、分支面板、提交弹窗被反复打开
- **THEN** 文档中始终只有一份插件的样式标签
