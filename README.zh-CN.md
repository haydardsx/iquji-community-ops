# iQuji Ops

[English](README.md) · [下载稳定版](https://github.com/haydardsx/iquji-community-ops/releases/latest) · [更新日志](CHANGELOG.md) · [插件开发](docs/plugins/README.zh-CN.md) · [报告问题](https://github.com/haydardsx/iquji-community-ops/issues)

iQuji Ops 是通过 SSH 管理 Linux 服务器的桌面工作台。把项目、域名、密钥和服务器放在首页，和部署、网关、证书等插件卡片一起查看。点击卡片中的条目就能打开对应的资产或插件。

![iQuji Ops 1.0.0 工作台首页，首行展示四类资产，第二行展示项目部署、网关和证书](resources/screenshots/home-zh.png)

[查看英文界面](resources/screenshots/home-en.png) · 截图使用隔离的虚构数据。本文介绍 **1.0.0**，下载前请核对发行页的版本号。较早版本的导航和首页布局有所不同。

## 自定义工作台

- 点击首页右上角的「自定义首页」，拖动卡片排序，按需调整尺寸或隐藏卡片。布局会自动保存在本机。
- 需要排查主机负载时，把「服务器健康」大卡片移到顶部，切换服务器查看 CPU、内存、磁盘和网络流量。
- 按 `⌘K` 或 `Ctrl+K` 搜索页面、项目和服务器。

## 安装与更新

在 [GitHub Releases](https://github.com/haydardsx/iquji-community-ops/releases) 中选择安装包。每次发行附带 `SHA256SUMS` 校验文件和 GitHub 构建来源证明。

| 系统 | 安装包 |
| --- | --- |
| macOS 13 及以上，Apple 芯片 | `macos-arm64.dmg` |
| macOS 13 及以上，Intel 处理器 | `macos-x64.dmg` |
| Windows，x64 | `windows-x64.exe`，NSIS 安装程序 |
| Linux，amd64 | `linux-amd64.deb`，适用于支持 GTK 4 和 X11 或 XWayland 的 Debian 兼容系统 |

正式安装包由版本标签触发 GitHub 托管的原生运行器构建，并在各自平台核验。macOS 包采用 ad-hoc 签名，未进行 Apple 公证；Windows 包未使用 Authenticode 签名。安装要求以对应发行说明为准。

在「设置 → 通用设置」点击「检查更新」，可与 GitHub 最新稳定版比较。发现新版本后，下载按钮会在浏览器打开该版本的发行页面。检查更新不会自动替换应用，也不会上传工作区数据。

## 资产与工作入口

主导航依次为「首页、密钥、项目、域名、服务器、插件」，底部固定「应用模板」和「设置」。

- **密钥** 以通用密钥和可编辑标签管理凭据，再在服务器或应用中绑定使用。
- **项目** 管理应用资料及所属项目。同一应用可以在部署插件中创建多个独立部署。
- **域名** 管理域名层级和目标服务器关联。Ops 按目标服务器的公网地址核验 DNS，关联本身不会修改 DNS 记录或创建反向代理。
- **服务器** 管理主机信息、连接、SSH 凭据、指纹和终端。
- **插件** 提供项目部署、网关、内网穿透、证书签发和服务器监控工作区。

在「服务器 → 运行环境」管理 Docker 和 Swarm。维护前核对版本、共享占用和冲突。打开「管理插件包」可检查当前版本的实例、依赖、任务和引用。停用或移除插件包会保留历史、布局和远端资源。重新启用后请检查实例授权。

## 部署应用

1. 在「服务器」中添加 Linux 主机，绑定 SSH 密钥并核验主机指纹。
2. 在「项目」的项目行点击「+」创建应用。如需套用模板，在「应用模板」选择已有应用，核对提供者、版本、目标服务器、绑定和授权后确认。
3. 在「插件 → 项目部署」选择应用，点击「+」创建部署，或打开已有部署。在「部署方案」中选择应用来源和部署方式。单机选择 Docker，集群选择 Swarm。裸机部署和 Kubernetes 暂不支持。
4. 保存方案后填写「来源配置」。在「部署配置」选择服务器、添加服务和配置变量。构建与服务节点都需要 SSH、Docker 和运行中的部署实例。仅 Git 构建还需要 Jenkins 构建器。可从「服务器与实例」安装部署实例和构建器。
5. 展开「高级配置」，在容器配置抽屉设置端口、卷和命令。按需设置服务健康检查及发布策略。Swarm 方案还需选择管理节点、核对集群成员，再设置副本和网络。单机的所有服务在同一台服务器上运行，无需 Swarm。
6. 从 Git 构建，或部署镜像、软件包。在「运行与日志」查看实际运行状态、发布代际和日志，执行启停或回滚。

![项目部署插件，左侧按项目和应用选择部署，右侧查看部署方案、服务和变量](resources/screenshots/deployment-zh.png)

[查看英文部署界面](resources/screenshots/deployment-en.png)

单机 Docker 和 Swarm 均支持维护发布和双代发布。双代发布前须配置服务健康检查，并确认新旧版本可以并存且数据迁移向后兼容。Ops 核验每个新副本的 HTTP 响应并保留旧代。部署和回滚均不修改网关入口。请自行切换入口、核对实际访问流量后再清理旧代。清理可能中断连接，保留旧代期间无法继续发布。

服务健康检查需要运行节点提供 `nsenter` 和 `curl`。通过 Git 发布时，基础单机 Docker 和 Swarm 部署分别需要受管 Jenkins 运行包 v18 和 v17 或更高版本。使用服务健康检查、双代发布或维护已有双代容器时，需要 v19 或更高版本。

使用持久卷、直连端口、非 HTTP 端口或需要互斥迁移数据时，请选择维护发布。本版不提供入口主机故障切换和跨集群调度。

## 插件与访问入口

| 插件 | 负责内容 |
| --- | --- |
| 项目部署 | 每条部署的来源、运行方式、目标服务器、发布、健康检查、日志与回滚 |
| 网关 | 应用入口、域名跳转、路径、转发地址及流量权重 |
| 内网穿透 | FRPS 实例、本地服务映射和 HTTP 探针请求 |
| 证书签发 | ACME 签发账户、HTTP-01 验证入口、签发、续期和分发 |
| 服务器监控 | 独立 Monitoring Agent，采集 CPU、内存、磁盘和网络指标 |

在左上角切换插件。仅项目部署保留「服务器与实例」入口。网关、内网穿透和证书签发均从左侧选择服务器，在右侧安装或管理该机的实例。这三个插件使用独立 Docker 容器，无需 Swarm。左下角的「管理插件包」可导入外部插件。开发接入见[插件 SDK 与可安装示例](docs/plugins/README.zh-CN.md)。

### 配置应用入口

1. 在「域名」关联入口服务器。若解析不匹配，请在域名服务商处核对提示中的 A 或 AAAA 记录。
2. 在网关插件选择这台服务器，安装网关实例。当前可选 Traefik，Nginx 和 Caddy 后续支持。插件会自行检查运行健康状态，路由明细由网关状态接口提供。
3. 选择「新增应用入口」，填写应用、已关联域名、路径、目标地址和端口。裸机服务可以手填。多个目标按权重分配流量。已有部署时，也可从部署页点击「配置网关入口」，将当前已核验的 HTTP 发布地址一次性填入草稿。
4. 核对草稿，点击「保存草稿」，再选择「发布到网关」。部署地址变化后，需重新填入或手动更改目标，再保存并发布。

例如，`api.example.com` 解析到入口服务器 `192.0.2.10`，后端应用运行在 `192.0.2.20:8080`。域名关联前一台服务器，网关将请求转发到后一台。

### 证书签发与内网穿透

「证书签发」左侧单独列出已创建的签发账户。先创建账户，再选择服务器安装签发实例。右侧仅显示关联到该服务器的域名、解析和证书状态。安装实例和保存申请可在安装网关前完成。执行 HTTP-01 签发时，同机网关须已就绪，公网 80 端口须能访问验证入口。可选 Let's Encrypt、ZeroSSL 和自定义 HTTPS ACME 目录。ZeroSSL 必须配置 EAB。暂不支持通配符签发、DNS-01 和手动上传证书。

在「内网穿透」选择服务器，安装 FRPS 实例后即可创建隧道。实例状态和隧道活动状态分别展示。每台服务器同时最多一个活动隧道，停止隧道后保留 FRPS 容器。

## 应用模板

内置模板包含**演示后端、演示前端、PMail 和 Gitea**。模板将应用配置、插件依赖与服务器绑定组合起来，可从独立的「应用模板」页面导入、导出 JSON。修改模板不会重写已有部署。

两个演示仓库各自采用 MIT 许可：[后端示例](https://github.com/haydardsx/demo_deploy_backend)、[前端示例](https://github.com/haydardsx/demo_deploy_frontend)。

## 既有服务器与备份

核验主机指纹和连接后，进入「插件 → 项目部署」，点击侧栏顶部的「服务器部署清单」，选择已授权的主机。只读扫描仅列出尚未纳管的部署。连接 Swarm 管理节点才能获取完整清单。核对预览中的服务、卷、冲突和待补配置，选择具体部署并确认。接管旧服务时会补写归属标记。网关、路由和证书需在各自插件单独处理。

本地 OPS 数据默认保存在 `~/.iquji-ops`。「设置 → 备份与数据维护」支持选择资源范围、预览并导出；包含凭据原文时必须使用加密口令。恢复时先选择范围并核对冲突，再应用变更。升级和更换电脑前请保留一份备份。

## 外观与语言

在「设置 → 外观偏好」中切换简体中文和英文。默认风格、手绘风、新拟态、赛博朋克和玻璃拟态均可搭配浅色、深色或跟随系统模式。

![外观偏好中的五种主题风格及明暗预览](resources/screenshots/appearance-zh.png)

[查看英文外观设置](resources/screenshots/appearance-en.png)

## 本地 MCP

在「设置 → MCP 设置」创建客户端时，可选择**仅引导、只读排查、日常运维或自定义**权限模板。模板只填入待保存草稿，仍可逐项调整命令与目标范围。「仅引导」和「直接操作」分别授权，模板不会静默授予破坏性操作或免确认权限。

随包 MCP 覆盖资产查询、插件生命周期与动作、网关健康、证书、部署及更新检查，参数以命令目录为准。服务器操作可限制到服务器 ID，部署操作可限制到具体部署；撤销、操作确认和幂等约束持续生效。接管还需按项目和应用资产分别授予 `plugin_asset_read`。参见[外部部署提供者示例](examples/plugins/deployment/README.zh-CN.md)。

例如，将教程命令授权给 `project-create` 后，使用客户端连接配置提供的程序路径和环境启动引导：

```sh
iquops-mcp call tutorial_start '{"target":"project-create"}'
iquops-mcp call tutorial_hint '{"target":"project-create","step":"name","message":"请填写项目名称。"}'
```

## 使用的 iQuji Community 项目

React 客户端使用 [iQuji Community Web](https://github.com/haydardsx/iquji-community-web) 提供的九个 MIT 许可 npm 包，锁文件将它们固定为 `1.1.1`。

| 包 | 在 iQuji Ops 中的用途 |
| --- | --- |
| [`web-component`](https://www.npmjs.com/package/@iquji-community/web-component) | 桌面工作台、表单、对话框与表格 |
| [`web-editor`](https://www.npmjs.com/package/@iquji-community/web-editor) | 命令、JSON 与隧道配置编辑器 |
| [`web-i18n`](https://www.npmjs.com/package/@iquji-community/web-i18n) | 简体中文和英文界面 |
| [`web-icons`](https://www.npmjs.com/package/@iquji-community/web-icons) | 导航与操作图标 |
| [`web-motion`](https://www.npmjs.com/package/@iquji-community/web-motion) | 界面过渡动效 |
| [`web-network`](https://www.npmjs.com/package/@iquji-community/web-network) | HTTP 请求 |
| [`web-query`](https://www.npmjs.com/package/@iquji-community/web-query) | 服务端状态查询与缓存 |
| [`web-terminal`](https://www.npmjs.com/package/@iquji-community/web-terminal) | 服务器与容器的交互终端、连接及样式 |
| [`web-theme`](https://www.npmjs.com/package/@iquji-community/web-theme) | 浅色、深色和跟随系统的主题 |

## 个人使用的本地构建

桌面应用使用 Tauri 3 和随包嵌入的 Chromium Embedded Framework（CEF），启动本地 Go API 与 Worker，由 API 提供 Web 界面。独立的 Go 监控 Agent 从受管服务器上报指标。

安装 Bun 1.3.14、Node 26、Go 1.26.11、带有标准库文档 `rust-docs` 的 Rust 1.97.1、CMake 和 Ninja。macOS 需要 Xcode Command Line Tools，Windows 需要 MSVC 构建工具，Linux 需要 GTK 4、X11 开发库和 pkg-config。首次构建会下载与锁文件匹配的 CEF 发行包。开发时用 `bun run --cwd client desktop:dev` 启动，macOS 需要由 Tauri CLI 组装包含 CEF 辅助进程的应用包。

```sh
bun install --cwd client --frozen-lockfile
bun run --cwd client check
go -C server test ./...
go -C agent test ./...
bun run --cwd client desktop:build
```

个人构建可使用本地运行组件。将 `IQUOPS_FRP_ARCHIVE` 指向目标平台的 frp 0.69.1 发行归档，将 `IQUOPS_JENKINS_PLUGINS_DIR` 指向存有锁定插件的目录，插件文件名使用 `<插件 ID>.jpi`。构建过程会核对 SHA-256 摘要。[Jenkins 插件锁文件](server/resources/runtime/managed/jenkins/plugins.lock)

## 许可

iQuji Ops 获权利人授权的自有内容采用 **Creative Commons 署名—非商业性使用—禁止演绎 4.0 国际许可（CC BY-NC-ND 4.0）**。在署名并保留所需声明的条件下，可以非商业性分享未经演绎的内容；许可允许为非商业目的制作和复制演绎内容，但不允许分享演绎内容。商业使用或分享演绎内容须另行取得授权。第三方组件沿用各自的许可，既有授权继续有效，具体以许可全文为准。[许可正文](LICENSE) · [署名与适用范围](NOTICE) · [第三方声明](THIRD_PARTY_NOTICES.md) · [贡献说明](CONTRIBUTING.md)
