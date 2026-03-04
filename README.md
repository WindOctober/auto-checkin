# Multi Site Daily Task Board (Firefox Extension)

这个插件会在 Firefox 启动后自动执行“每日任务”，并提供一个可视化任务面板。

当前内置任务：

- DuckCoding 每日签到（`https://duckcoding.com/console/personal`）

## 已实现能力

- 启动浏览器自动执行每日任务。
- 每个任务每天默认只自动尝试一次。
- 状态看板：待执行 / 执行中 / 已完成 / 失败。
- 日志记录：可在面板查看最近日志并清空。
- 每日 0 点自动刷新前一天状态（通过后台 `alarms` 轮询日期切换）。
- 可手动执行单个任务或全部任务（用于重试）。

## 安装（临时加载）

1. 打开 `about:debugging`。
2. 进入“此 Firefox”。
3. 点击“临时载入附加组件”。
4. 选择本目录下 `manifest.json`。

目录：`duckcoding-auto-checkin`

## 扩展更多任务

在 `background.js` 的 `TASKS` 数组中新增任务项：

- `id`: 任务唯一 ID
- `title`: 任务名称
- `description`: 任务描述
- `url`: 执行时打开的页面
- `action`: 发送给内容脚本的动作名

并在 `content.js` 里增加对应 `action` 的处理逻辑。

## 注意

- 你需要保持登录状态，否则页面无法签到。
- 如果目标站点改版，可能需要更新按钮识别逻辑。

