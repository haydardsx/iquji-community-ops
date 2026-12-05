# Changelog

## Unreleased

- Record version changes with the published desktop installers.

## [0.3.0] - 2026-12-06

- 重构资产导航与插件工作区，集中管理项目、应用、密钥标签、域名和服务器；重新整理抽屉、表单与操作日志提示。
- 交付网关、项目部署、内网穿透、证书和服务器监控插件，以及隔离的外部插件包、权限与页面入口。
- 网关统一管理入口与 Traefik 转发方案，持续探测后端就绪状态；发布支持代际切流、失败恢复和显式清理旧代。
- 增加 ACME 签发账户、HTTP-01 自动续期、可选 EAB、证书分发及既有证书接管。
- 支持通用密钥与标签、插件组合应用模板、既有部署接管与共享环境引用保护。
- MCP 客户端新增权限模板，设置中可检查 GitHub 稳定版并在浏览器打开下载页面。
- 更新中英文使用说明与演示截图；自有内容改用 CC BY-NC-ND 4.0，第三方许可及历史授权继续有效。

- Reorganize assets and plugin workspaces, with clearer forms, drawers and operation logs.
- Add gateway, deployment, tunneling, certificate and server-monitoring plugins, plus isolated external packages and permissions.
- Centralize ingress management, backend readiness and generation-based releases with rollback and explicit old-generation cleanup.
- Add ACME accounts, HTTP-01 renewal, optional EAB, certificate delivery and adoption of existing certificates.
- Support tagged secrets, plugin-composed templates, existing deployment adoption and shared-environment reference protection.
- Add MCP permission presets and stable-release checking with browser-based downloads.
- Refresh bilingual documentation and screenshots; license original content under CC BY-NC-ND 4.0 while preserving third-party and earlier grants.

## [0.2.1]

- Improve desktop integration and network settings.

## [0.1.1]

- Publish installers for macOS, Windows, and Linux.
