# ADR-0006：桌面交互桥接与应用顺序持久化

- 日期：2026-02-07
- 状态：Accepted

## 背景
P0 封板后，文件管理与应用管理存在明显可用性缺口：
1. 设置页路径配置仍依赖文本输入，缺少本地目录选择体验；
2. 应用卡片排序仅为临时前端状态，重启后顺序丢失；
3. 暂存架“复制全部”在混合类型下无法形成统一交付物；
4. 文件与暂存文件缺少稳定预览与统计闭环。

## 决策
1. 引入 `desktopBridge` 作为前端桌面能力抽象层，统一封装：
   - `pick_directory` / `pick_files`
   - `copy_shelf_bundle`
   - `open_path_with_system`
2. 应用排序采用持久化策略：
   - 新增 `app.reorder` 动作
   - 顺序写入 `system_config.APP_ORDER_IDS`
   - `app.list` 读取并回放排序
3. 暂存架混合类型复制统一为 zip 导出方案（文件 + 文本条目）
4. 新增 `shelf.stats`、`file.preview` 动作，形成统计与预览能力。

## 影响
- 前端可在 Web/Tauri 双环境运行：Web 使用降级策略，Tauri 使用原生能力。
- 应用排序稳定可追踪，满足“左→右、上→下”的视觉序号一致性。
- 暂存架在真实桌面场景下支持可落地的文件交付（zip）。
- IPC 动作边界扩展，但仍保持统一 Envelope 体系，不破坏 P0 协议风格。

## 回滚方案
1. 回退至本 ADR 之前提交。
2. 移除 `app.reorder` / `shelf.stats` / `file.preview` 入口及前端调用。
3. 删除 `APP_ORDER_IDS` 配置并回退为默认排序。
4. 保留 P0 已验收链路（`app/shelf/config/file.list`）继续可用。
