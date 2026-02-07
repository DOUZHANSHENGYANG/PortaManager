# 里程碑状态

| 里程碑 | 状态 | 计划日期 | 完成日期 | 说明 |
|---|---|---|---|---|
| M0: Day1 基础治理与迁移能力 | Done | 2026-02-07 | 2026-02-07 | 完成 D1-01~D1-05 |
| M1: P0 Gate | Done | 2026-02-09 | 2026-02-07 | 完成 P0-T002 ~ P0-T009 联调封板 |
| M2: P1 MVP | In Progress | TBD | - | 已完成 P1-T001 / P1-T002 / P1-T006 / P1-T007（目录约束、搜索递归、排序与暂存回归修复） |

## 工作区纠偏记录
- 2026-02-07：正式项目切换为 `portamanager-desktop/`（Tauri 脚手架创建），`ProjectDocs/` 上移到根目录。
- 2026-02-07：完成 `P0-T002`，原型前端已迁移到 `portamanager-desktop/src/`。
- 2026-02-07：完成 `P0-T003`，SQLite 0001 基线重置为工具箱域模型。
- 2026-02-07：完成 `P0-T004`，Rust 端 dispatch + envelope + 工具箱动作路由。
- 2026-02-07：完成 `P0-T005`，前端双通道 IPC 网关接入（mock/tauri/auto）。
- 2026-02-07：完成 `P0-T006`，AppManager 增删改动作已切换至 IPC gateway。
- 2026-02-07：完成 `P0-T007`，Shelf/Settings 已接入 IPC gateway。
- 2026-02-07：完成 `P0-T008`，FileExplorer 读取链路已切换至 IPC gateway。
- 2026-02-07：完成 `P0-T009`，执行 Tauri dev 联调并完成 P0 Gate 封板验收。
- 2026-02-07：完成 `P1-T001`，交付文件时间展示、应用拖拽排序、暂存架混合打包与预览、设置目录弹框能力。
- 2026-02-08：完成 `P1-T002`，交付目录配置生效修复、文件拖拽排序持久化、应用“加号导入”文件/目录入口、暂存架 Ctrl+点击复制、英文切换修复。
- 2026-02-07：完成 `P1-T006`，交付 Explorer 根目录约束+递归搜索、AppManager 排序回归修复与菜单清理、Shelf Ctrl+点击复制链路修复及“添加文件”入口拆分。
- 2026-02-07：完成 `P1-T007`，AppManager 拖拽改造为 Pointer Events 手势链路，修复拖拽排序稳定性并保持排序持久化。

## Gate 记录（M0）
- [x] 已确认前端栈并冻结 P0 范围
- [x] 已建立 ProjectDocs 骨架
- [x] 已实现 SQLite migration 初版
- [x] 已产出 JSON 协议 v0.1 + 错误码
- [x] 已建立任务前后检查清单

## 验收证据（M0）
- `cargo test --manifest-path portamanager-desktop/src-tauri/Cargo.toml migration_is_idempotent` 通过
- `cd portamanager-desktop && npm run build` 通过
- MCP Playwright 验证已执行尝试，受本机 Chrome 持久化上下文启动失败影响未产出截图证据（待环境排查）
- 2026-02-07 补充：MCP Playwright 已恢复可用，已产出 P0-T007 页面交互快照证据

## P0 进行中证据（P0-T003）
- `cargo test --manifest-path portamanager-desktop/src-tauri/Cargo.toml migration_is_idempotent`：验证工具箱表断言通过

## P0 进行中证据（P0-T004）
- `cargo test --manifest-path portamanager-desktop/src-tauri/Cargo.toml`：包含 dispatch 路由测试通过
- `cd portamanager-desktop && npm run build`：构建通过

## P0 进行中证据（P0-T005）
- `cd portamanager-desktop && npm run build`：前端构建通过（含 IPC gateway）
- `cd portamanager-desktop && cargo test --manifest-path src-tauri/Cargo.toml`：后端测试通过
- MCP Playwright 验证尝试失败：Chrome 持久化上下文启动即退出（本机环境问题，已记录）

## P0 进行中证据（P0-T006）
- `cd portamanager-desktop && npm run build`：AppManager CRUD 接入后构建通过
- `cd portamanager-desktop && cargo test --manifest-path src-tauri/Cargo.toml`：后端回归通过
- MCP Playwright 验证再次失败：`browserType.launchPersistentContext` 启动 Chrome 后立即退出（持续环境阻塞）

## P0 进行中证据（P0-T007）
- `cd portamanager-desktop && npm run build`：Shelf/Settings 接入 IPC 后构建通过
- `cd portamanager-desktop && cargo test --manifest-path src-tauri/Cargo.toml`：后端回归通过
- MCP Playwright（2026-02-07）：
  - 进入 Settings 页面显示 `Data Source: mock`
  - 切换到 Shelf 页面显示 IPC 数据
  - 删除 shelf 项后列表变化
  - 点击 `Save Settings` 出现 `Settings saved`

## P0 进行中证据（P0-T008）
- `cd portamanager-desktop && npm run build`：FileExplorer IPC 接入后构建通过
- `cd portamanager-desktop && cargo test --manifest-path src-tauri/Cargo.toml`：新增 `dispatch_file_list_reads_directory_entries` 测试通过
- MCP Playwright（2026-02-07）：
  - 文件页显示 `Data Source: mock`
  - Grid/List 视图切换正常
  - 搜索 `Guide` 后列表过滤为 1 条

## P0 进行中证据（P0-T009）
- `cd portamanager-desktop && npm run build`：P0 封板前回归构建通过
- `cd portamanager-desktop && cargo test --manifest-path src-tauri/Cargo.toml`：5 项测试全部通过
- `cd portamanager-desktop && npm run tauri -- dev --no-watch`（2026-02-07）：
  - 日志包含 `Running BeforeDevCommand (npm run dev)`
  - 日志包含 `Running DevCommand (cargo run --no-default-features --color always --)`
  - 日志包含 `Running target\\debug\\portamanager-desktop.exe`
- MCP Playwright（2026-02-07）：在 `http://localhost:1420` 完成 Explorer/Apps/Shelf/Settings 页面冒烟

## P1 进行中证据（P1-T001）
- `cd portamanager-desktop && npm run build`：前端构建通过
- `cd portamanager-desktop && cargo test --manifest-path src-tauri/Cargo.toml`：后端测试通过（含 `app.reorder` / `file.preview`）
- MCP Playwright（2026-02-07）：
  - Explorer 显示创建时间/更新时间字段
  - AppManager 卡片显示加入时间，拖拽排序后序号更新
  - Shelf 文件项可触发预览，混合复制在 Web 模式给出运行时提示（Tauri 下走 zip 导出）

## P1 进行中证据（P1-T002）
- `cd portamanager-desktop && npm run build`：前端构建通过（含 FileExplorer/AppManager/Shelf/Settings 修复）
- `cd portamanager-desktop && cargo test --manifest-path src-tauri/Cargo.toml`：后端测试通过（新增 `dispatch_file_reorder_persists_order`）
- MCP Playwright（2026-02-08）：
  - Settings 中切换英文后导航与页面文案即时切换
  - AppManager “Add App” 弹窗出现 `Pick File / Select Folder`，点击触发系统选择流程
  - FileExplorer 显示 `Input folder path / Open / Select Folder` 组合控制
  - Shelf 点击便签可预览，`Ctrl+点击` 文本项显示 `Copied text to clipboard.`

## P1 进行中证据（P1-T006）
- `cd portamanager-desktop && npm run build`：前端构建通过（Explorer/AppManager/Shelf 回归修复）
- `cd portamanager-desktop && cargo test --manifest-path src-tauri/Cargo.toml`：后端测试通过（新增 `dispatch_file_list_supports_recursive_fuzzy_search`）
- MCP Playwright（2026-02-07）：
  - Explorer 路径栏只读可复制，移除目录“Open/Select Folder”入口
  - Explorer 搜索 `readme` 返回嵌套结果并显示相对路径
  - AppManager 卡片新增上移/下移排序按钮，更多菜单移除“检查更新”
  - Shelf 顶部独立“添加文件”按钮；`Ctrl+点击` 便签复制提示“已将文本复制到剪贴板。”

## P1 进行中证据（P1-T007）
- `cd portamanager-desktop && npm run build`：前端构建通过（Pointer 拖拽改造后）
- `cd portamanager-desktop && cargo test --manifest-path src-tauri/Cargo.toml`：后端回归通过
- MCP Playwright（2026-02-07）：
  - 从第 1 张应用卡片拖拽手柄拖到第 2 张卡片，排序序号成功交换
  - 卡片“更多”菜单仍只有“配置/卸载”，无“检查更新”回归
