# 任务执行前后检查清单（D1-05）

> 适用：所有可独立交付任务单元（如 P0-T001）

## A. 任务开始前（Pre-Task）
- [ ] 1. 阅读 `AGENTS.md`
- [ ] 2. 阅读对应阶段文档：`ProjectDocs/phase-tasks/Px.md`
- [ ] 3. 确认任务编号与范围（输入条件/依赖）
- [ ] 4. 明确技术限定（必须/禁止）
- [ ] 5. 新建或切换分支（符合命名规范）

## B. 实施中（In-Task）
- [ ] 1. 按 TODO 清单逐项完成
- [ ] 2. 每完成一项附可验证证据（命令输出/截图/日志）
- [ ] 3. 发生偏差时记录风险与回滚动作
- [ ] 4. 不跨任务夹带未定义功能

## C. 任务完成后（Post-Task）
- [ ] 1. 更新阶段任务状态：`ProjectDocs/phase-tasks/Px.md`
- [ ] 2. 更新里程碑状态：`ProjectDocs/milestones/milestones.md`
- [ ] 3. 必要时更新 ADR / 协议文档
- [ ] 4. 执行验证（测试/脚本/人工验收步骤）
- [ ] 5. 至少一次 Git commit（遵循 Commit 模板）
- [ ] 6. 记录回滚方案（PR 描述中必填）

## D. Commit 模板
- `feat(p0): add sqlite classification migration and unique index`
- `docs(p0): update phase task status and milestone progress`
- `chore(agents): enforce task pre/post doc check and git workflow`

## E. PR 描述模板
- 任务编号：
- 变更范围：
- 验收证据：
- 回滚方案：

## F. 完成定义（DoD）
- [ ] 技术实现完成且可复现
- [ ] 验收步骤通过
- [ ] 文档状态一致（任务/里程碑/ADR）
- [ ] Git 提交已落地

## G. 最近执行记录（P1-T001，2026-02-07）
- [x] Pre-Task：已阅读 `AGENTS.md` 与 `ProjectDocs/phase-tasks/P1.md`
- [x] In-Task：完成 Explorer / Apps / Shelf / Settings 体验增强与 IPC 扩展
- [x] Post-Task：已更新阶段文档、里程碑、ADR 与本清单
- [x] 验证：`npm run build` + `cargo test --manifest-path src-tauri/Cargo.toml` + Playwright 关键交互检查
- [x] Git：本任务至少一次 commit（见 `feat(p1)` / `docs(p1)`）

## G. 最近执行记录（P1-T002，2026-02-08）
- [x] Pre-Task：已阅读 `AGENTS.md` 与 `ProjectDocs/phase-tasks/P1.md`（补建阶段文档）
- [x] In-Task：完成目录配置生效修复、FileExplorer 拖拽排序、AppManager 文件/目录导入、Shelf Ctrl+点击复制、i18n 切换修复
- [x] Post-Task：已更新阶段文档、里程碑、ADR 与本清单
- [x] 验证：`npm run build` + `cargo test --manifest-path src-tauri/Cargo.toml` + Playwright 交互回归
- [x] Git：本任务至少一次 commit（`feat(p1)` + `docs(p1)`）

## G. 最近执行记录（P1-T006，2026-02-07）
- [x] Pre-Task：已阅读 `AGENTS.md` 与 `ProjectDocs/phase-tasks/P1.md`
- [x] In-Task：完成 Explorer 根目录约束与递归搜索、AppManager 排序回归修复与菜单清理、Shelf 复制链路与入口布局优化
- [x] Post-Task：已更新阶段文档、里程碑与本清单（无新增架构约束，ADR 无需变更）
- [x] 验证：`npm run build` + `cargo test --manifest-path src-tauri/Cargo.toml` + Playwright 交互回归
- [x] Git：本任务至少一次 commit（`feat(p1)` + `docs(p1)`）

## G. 最近执行记录（P1-T007，2026-02-07）
- [x] Pre-Task：已阅读 `AGENTS.md` 与 `ProjectDocs/phase-tasks/P1.md`
- [x] In-Task：完成 AppManager Pointer Events 拖拽改造，保留 `app.reorder` 持久化与上下移动入口
- [x] Post-Task：已更新阶段文档、里程碑与本清单（ADR 无新增变更）
- [x] 验证：`npm run build` + `cargo test --manifest-path src-tauri/Cargo.toml` + Playwright 拖拽回归
- [x] Git：本任务至少一次 commit（`feat(p1)` + `docs(p1)`）
