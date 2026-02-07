# ProjectDocs

该目录用于沉淀项目交付过程中的可追踪文档。

> 正式代码目录：`../portamanager-desktop/`

## 目录说明
- `phase-tasks/`：按阶段拆分任务（P0~Pn）
- `milestones/`：里程碑状态与 Gate 记录
- `adr/`：架构决策记录（Architecture Decision Record）
- `protocols/`：协议定义（JSON 协议、错误码）
- `checklists/`：任务执行前后检查清单

## 文档更新规则
- 任务开始前先读 `AGENTS.md` + 对应 `phase-tasks/Px.md`
- 任务完成后必须更新任务状态和里程碑
- 每个可交付任务单元至少一次 Git commit
