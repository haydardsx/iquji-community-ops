# Changelog

## Unreleased

## [1.0.0] - 2026-12-28

- 服务器连接代理改为居中对话框，按参考统一字段间距、认证分区与双列凭据输入，保留原连接与 SSH 指纹核验流程。
- 服务器部署清单单独加宽并完整展示应用名称。域名跳转改为居中对话框，按双列表单展示配置与实时跳转预览。
- 将接管既有证书和重绑定历史 Agent 的入口移至各自插件左栏标题右侧，保留服务器范围与原有确认校验。
- 移除网关实例摘要的「查看路由」图标、「路由与后端」弹窗及专用代码，保留实例配置、日志和后台探测。
- 细化应用模板和应用入口编辑布局，服务器部署清单仅展示未纳管部署并保持双列卡片。项目导航强化逐级层级，容器终端移至对应服务的操作菜单，证书详情改为标准对话框。
- 普通可编辑表单弹窗统一采用共享适配器和浅色表单底栏，提取标题、字段控件、正文滚动与操作栏的公共样式；保留原有尺寸、字段布局和业务专属结构。
- 设置页新增默认风格、手绘风、新拟态、赛博朋克和玻璃拟态主题选择，复用 Community Web 主题预设，主题与明暗模式分别即时生效并保存在本机。

- 桌面端切换至 Tauri 3，macOS、Windows 和 Linux 统一使用随包嵌入的 CEF 渲染页面。
- The desktop app now uses Tauri 3 with bundled CEF on macOS, Windows and Linux.
- 统一运行环境详情的安装来源面板，下载源改为只读摘要与独立编辑弹窗，增加使用者列表留白，并居中插件侧栏底部入口。

- 项目、应用、服务器、密钥和域名资料只显示资产信息。项目与应用分组支持键盘展开，在应用行创建部署，同名槽位按部署区分。
- 连接服务器后由部署插件单独扫描、预览并确认接管。在「服务器 → 运行环境」按主机管理 Docker 和 Swarm。包管理显示停用和移除影响，恢复后重新核对实例授权。
- 项目部署分为来源配置、部署配置和运行与日志。高级配置提供容器抽屉、服务健康检查和发布策略。单机 Docker 和 Swarm 均支持双代发布，MCP 可按部署独立更新高级配置。
- 外部插件清单须显式声明 Docker 与 Swarm 依赖。部署实例、网关、证书签发和 FRPS 只要求 Docker，服务器监控无需容器环境。
- 首页资产卡独立于插件摘要加载。恢复前报告应用归属冲突，覆盖选项不能绕过检查。提供停机副本的应用身份迁移与回滚校验工具。
- 模板显式选择提供者、版本和权限。新增外部部署提供者示例，MCP 接管按服务器、项目和应用分别授权。
- 第三方动作模板补齐未指定槽位的默认运行节点，并冻结完整映射。证书与网关升级成功后的快照清理失败只记录警告，避免本地继续显示旧版本。
- 升级至 Community Web 1.1.1。桌面工作台支持用键盘调整侧栏宽度，窄屏可从抽屉选择资源。
- 项目树支持用方向键导航，按回车展开项目或打开应用。点击项目行的「+」可新建应用。
- 更新主题预览、监控筛选与资源用量显示，保留原有主题和语言偏好。
- 首页改为可定制的资产与插件卡片工作台，支持显示/隐藏、排序、尺寸调整和本机布局持久化。插件通过 manifest 注册只读摘要，首页移除 Docker Swarm 专属内容。
- 插件摘要支持折线、柱状图和进度条。首页支持拖动占位预览和直接打开资产详情，服务器健康固定为大卡片。进入服务器页默认展示首台主机。
- 密钥、域名、应用模板与证书列表将搜索和操作并入页头。长镜像、摘要和标识支持悬停查看与复制原值。
- 统一界面为 Linear × Raycast 风格：暖白画布与极浅侧栏、发丝分隔和宽松属性行、居中限宽画布、胶囊分段导航、磨砂顶栏与 ⌘K 命令面板；部署详情将发布操作独立成块，配置值支持一键复制。

- Keep host and application profiles independent of plugin data. Create deployments from application rows and manage Docker and Swarm under Servers → Runtime environments.
- Configure sources, deployments and runtime logs in separate tabs. Advanced settings include a container drawer, service health checks and release strategies. Both single-host Docker and Swarm support dual-generation releases. MCP can update advanced settings by deployment ID.
- External manifests must explicitly declare Docker and Swarm dependencies. Deployment instances, Gateway, Certificate Issuance and FRPS need Docker only. Server Monitoring needs neither.
- Scan existing deployments on demand and confirm one adoption at a time. MCP checks the server, project and application grants.
- Load asset cards independently of plugin summaries. Block ambiguous application ownership during restore, including overwrite mode. Check migrations and rollbacks on offline database copies.
- Review package usage before disabling or removing a version. Templates declare their providers and permissions. Added an external provider example.
- Upgrade to Community Web 1.1.1 with keyboard resizing for the desktop sidebar and a resource drawer on narrow screens.
- Navigate the project tree with the arrow keys and press Enter to expand a project or open an application. Use the + button on a project row to add an application.
- Refresh theme previews, monitoring filters and resource usage indicators while preserving theme and language preferences.
- Turn the home page into a customizable asset and plugin-card workspace with local layout persistence, and remove Docker Swarm-specific home content. Plugins register read-only summaries through their manifests.
- Plugin cards support sparklines, bars and progress indicators. Preview card placement while dragging and open asset details from the home page. Server health uses a full-width card. The Servers page opens the first host by default.
- Search and actions now share the list heading for secrets, domains, templates and certificates. Hover to inspect long image references, digests and IDs or copy the full value.
- Apply a consistent Linear × Raycast visual baseline across every page, including neutral navigation layers, a centered content canvas, segmented tabs, spacious tables and property rows, and restrained status and hover states.

## [0.3.2] - 2026-12-21

- 桌面与 Web 客户端升级至 Community Web 1.1.1。工作台使用紧凑布局，保留各页栏宽，支持专注详情与窄窗抽屉。明暗偏好在首帧生效。
- Update the desktop and web clients to Community Web 1.1.1. The compact workbench remembers pane widths per page, offers a focused detail view and uses a drawer in narrow windows. Color mode applies before the first paint.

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
