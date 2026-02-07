# AGENTS.md

## 项目定位
PortaManager 是一个企业级桌面工具箱（Toolbox）应用。当前优先目标：**稳定交付 V1**，随后演进 V2。

## 目录约定
- `portamanager-desktop/`：正式开发项目（Tauri 脚手架创建）
- `ProjectDocs/`：项目治理文档（放在仓库根目录）
- `可执行原型文件/`：历史原型，仅参考，不作为正式交付代码

## 强约束（必须遵守）
- 桌面框架：Tauri（Rust）
- 数据库：SQLite3（禁止引入 PostgreSQL）
- 鉴权：技术方案保留 Sa-Token 适配层；当前阶段 `AUTH_MODE=OFF`

## 任务执行流程（强制）
1. 每个任务开始前：
   - 阅读本文件 `AGENTS.md`
   - 阅读对应阶段任务文档：`ProjectDocs/phase-tasks/Px.md`
2. 每个任务结束后：
   - 更新阶段任务状态（勾选 TODO / 状态）
   - 更新里程碑状态：`ProjectDocs/milestones/milestones.md`
   - 如有架构或规则变化，更新 ADR 文档
   - 对照检查清单：`ProjectDocs/checklists/task-pre-post-checklist.md`
3. 每完成一个可独立交付任务单元：
   - 必须执行 Git 提交（至少 1 次 commit）

## Git 规范
- 分支：`feature/p{n}-t{xxx}-{short-name}`
- Commit：
  - `feat(p0): ...`
  - `docs(p0): ...`
  - `chore(agents): ...`
- PR 描述必填：任务编号 / 变更范围 / 验收证据 / 回滚方案

## Day1 执行目标
- D1-01：确认前端技术栈并冻结 P0 范围
- D1-02：创建 `ProjectDocs/` 骨架
- D1-03：落地 `P0-T001` SQLite migration
- D1-04：输出 JSON 协议 v0.1（含错误码）
- D1-05：建立任务前后检查清单
