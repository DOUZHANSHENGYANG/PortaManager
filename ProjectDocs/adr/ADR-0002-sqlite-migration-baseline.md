# ADR-0002：SQLite migration 基线与 AUTH_MODE 默认策略

- 日期：2026-02-07
- 状态：Accepted

## 背景
P0-T001 需要建立稳定可复用的数据库初始化能力，并确保内网阶段不启用鉴权。

## 决策
1. 在 `portamanager-desktop/src-tauri/migrations/` 维护版本化 SQL 脚本。
2. 在 Rust 中实现 migration 执行器，维护 `_app_migrations` 记录：`version + checksum`。
3. 默认初始化配置：`system_config.AUTH_MODE=OFF`。
4. migration 通过单元测试验证幂等：同一脚本重复执行只会 `skip`。

## 影响
- 支持可追踪数据库演进与回滚策略
- 降低环境初始化不一致风险
- 为 P1/P2 扩展表结构提供标准路径

## 回滚方案
- 回退到前一 Git commit
- 删除开发环境 SQLite 文件并重新执行 migration
- 若上线后出现兼容问题，新增修复 migration，不直接改历史脚本
