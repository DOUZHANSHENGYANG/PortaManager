# PortaManager Workspace

本目录包含 PortaManager 的正式桌面项目与交付文档。

## 目录结构
- `portamanager-desktop/`：**正式项目代码**（由 Tauri 脚手架创建）
  - 当前已完成原型前端迁移（来源：`可执行原型文件/`）
- `ProjectDocs/`：阶段任务、里程碑、ADR、协议、检查清单
- `AGENTS.md`：执行与交付规范
- `可执行原型文件/`：历史原型，仅供参考

## 快速验证
```bash
cd portamanager-desktop
npm install
npm run build
cargo test --manifest-path src-tauri/Cargo.toml migration_is_idempotent
```
