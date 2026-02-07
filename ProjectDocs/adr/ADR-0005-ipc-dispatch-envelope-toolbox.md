# ADR-0005：统一 IPC Dispatch + Envelope（Toolbox）

- 日期：2026-02-07
- 状态：Accepted

## 背景
前端原型尚未接入后端逻辑，需要一个统一的 Tauri IPC 边界，以支持 mock/tauri 双通道与后续模块化扩展。

## 决策
1. Rust 侧采用单入口 command：`dispatch_envelope`。
2. 协议采用统一 Envelope：
   - Request: `meta + action + payload + context`
   - Response: `meta + data + error`
3. P0 路由动作范围：
   - `app.*`：list/upsert/delete
   - `shelf.*`：list/upsert/delete/clear
   - `config.*`：get/set
4. 错误码统一为：`PM-CORE-*` / `PM-VALIDATION-*` / `PM-DB-*`。

## 影响
- 前端能以固定协议调用 Rust（便于 mock 与真实通道切换）
- 业务动作收敛到可测试的路由层
- 避免 UI 组件直接耦合数据库细节

## 回滚方案
- 回退到本 ADR 前一提交
- 恢复仅 `init_database` command
- 重新按模块逐步接入 dispatch
