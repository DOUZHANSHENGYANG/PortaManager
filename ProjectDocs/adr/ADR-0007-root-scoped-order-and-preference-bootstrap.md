# ADR-0007：根路径维度排序持久化与偏好启动引导

- 日期：2026-02-08
- 状态：Accepted

## 背景
用户反馈中，存在三类核心问题：
1. Settings 中目录配置修改后，文件/应用/暂存链路感知不明显；
2. 文件资源管理器排序无法持久化，应用排序缺少“根目录维度”隔离；
3. 国际化切换在设置页会被旧配置回写覆盖，表现为“切英文无效”。

## 决策
1. **排序持久化升级为 JSON Map**
   - 应用排序：`APP_ORDER_MAP_JSON`（按 `PATH_APPS_ROOT` 归档）
   - 文件排序：`FILE_ORDER_MAP_JSON`（按当前目录路径归档）
   - 保留 `APP_ORDER_IDS` 作为兼容读写兜底
2. **目录配置强校验**
   - `config.set` 对 `PATH_FILES_ROOT/PATH_APPS_ROOT/PATH_SHELF_ROOT` 进行目录创建校验
   - `file.list` 在根目录无效时回退到当前工作目录，避免空白页
3. **偏好启动引导**
   - 在 `App` 启动期加载 `UI_LANGUAGE/UI_THEME`
   - Settings 页面 `loadConfig` 仅在挂载时执行，避免切语言被旧值回刷
   - 保存设置后广播 `pm:settings-updated`，驱动 Explorer/AppManager 刷新

## 影响
- 文件与应用排序具备“可记忆、可回放、可按根目录隔离”的一致行为。
- 目录配置更接近“即设即用”，降低“配置成功但功能无感”的体验落差。
- 国际化切换链路更稳定，不再出现设置页即时被覆盖的问题。

## 回滚方案
1. 回退到 ADR-0007 前提交；
2. 移除 `APP_ORDER_MAP_JSON/FILE_ORDER_MAP_JSON` 逻辑，恢复旧排序；
3. 回退 `config.set` 目录创建校验与 Preferences bootstrap；
4. 保持 P1-T001 已验收链路（app/shelf/config/file.list）可继续运行。
