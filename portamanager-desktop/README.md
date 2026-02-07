# PortaManager Desktop

企业级低代码报表桌面端（Tauri + Rust + React + TypeScript）。

## 开发命令
```bash
npm install
npm run dev
```

## 构建命令
```bash
npm run build
```

## SQLite migration 验证
```bash
cargo test --manifest-path src-tauri/Cargo.toml migration_is_idempotent
# 或
npm run db:migrate:test
```

## 关键目录
- `src-tauri/migrations/`：版本化数据库脚本
- `src-tauri/src/migration.rs`：migration runner + checksum + 幂等测试
- `src-tauri/src/lib.rs`：Tauri command 与启动时初始化数据库
