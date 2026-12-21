# Changelog

## Unreleased

- 升级至 Community Web 1.0.0。桌面工作台支持用键盘调整侧栏宽度，窄屏可从抽屉选择资源。
- 项目树支持用方向键导航，按回车打开项目或应用。点击项目行的「+」可新建应用。
- 更新主题预览、监控筛选与资源用量显示，保留原有主题和语言偏好。
- 首页改为可定制的资产与插件卡片工作台，支持显示/隐藏、排序、尺寸调整和本机布局持久化。插件通过 manifest 注册只读摘要，首页移除 Docker Swarm 专属内容。

- Upgrade to Community Web 1.0.0 with keyboard resizing for the desktop sidebar and a resource drawer on narrow screens.
- Navigate the project tree with the arrow keys and press Enter to open a project or application. Use the + button on a project row to add an application.
- Refresh theme previews, monitoring filters and resource usage indicators while preserving theme and language preferences.
- Turn the home page into a customizable asset and plugin-card workspace with local layout persistence, and remove Docker Swarm-specific home content. Plugins register read-only summaries through their manifests.

## [0.3.1] - 2026-12-06

- 修复 Windows 安装包的 Web 依赖许可收集，确保完整包含 React、终端组件及共享组件的许可正文。
- 原生安装包验证新增直接依赖与许可正文核对，防止不完整清单通过；保留 0.3.0 的全部产品功能。

- Fix Windows Web dependency notices so the installer includes complete React, terminal and shared-component license texts.
- Verify direct dependency versions and license bodies during native package checks; retain all 0.3.0 product features.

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
