# iQuji Ops

[English](README.md) · [下载安装包](https://github.com/haydardsx/iquji-community-ops/releases) · [更新日志](CHANGELOG.md) · [报告问题](https://github.com/haydardsx/iquji-community-ops/issues)

iQuji Ops 是通过 SSH 管理 Linux 服务器的桌面运维工作台。你可以整理资产，通过插件发布应用、配置 HTTPS 入口和内网穿透，并查看运行指标与操作日志。应用支持简体中文和英文，自有内容采用 [CC BY-NC-ND 4.0 许可](LICENSE)。

![新版 OPS 首页，展示三台虚构服务器的资源占用与监控 Agent 状态](resources/screenshots/monitoring.png)

截图来自当前应用，使用隔离的虚构数据；示例地址不对应真实服务。

## 安装与更新

在 [GitHub Releases](https://github.com/haydardsx/iquji-community-ops/releases) 中选择安装包。每次发行附带 `SHA256SUMS` 校验文件和 GitHub 构建来源证明。

| 系统 | 安装包 |
| --- | --- |
| macOS，Apple 芯片 | `macos-arm64.dmg` |
| macOS，Intel 处理器 | `macos-x64.dmg` |
| Windows，x64 | `windows-x64.exe`，NSIS 安装程序，需要 WebView2 |
| Linux，amd64 | `linux-amd64.deb`，适用于带有 WebKitGTK 4.1 的 Debian 兼容系统，在 Ubuntu 24.04 上构建和验证 |

正式安装包由版本标签触发 GitHub 托管的原生运行器构建，并在各自平台核验。macOS 包采用 ad-hoc 签名，未进行 Apple 公证；Windows 包未使用 Authenticode 签名。安装要求以对应发行说明为准。

在「设置 → 通用设置」点击「检查更新」，可与 GitHub 最新稳定版比较。发现新版本后，下载按钮会在浏览器打开该版本的发行页面。检查更新不会自动替换应用，也不会上传工作区数据。

## 资产与工作入口

主导航依次为「首页、密钥、项目、域名、服务器、插件」，底部固定「应用模板」和「设置」。

- **密钥**：以通用密钥和可编辑标签管理凭据，再在服务器或应用中绑定使用。
- **项目**：维护应用定义，查看部署摘要；同一应用可以拥有独立配置的多个部署。
- **域名**：维护域名资产及其层级。签发账户和证书操作统一放在证书插件。
- **服务器**：管理 SSH 连接、平台信息、共享环境概况和已安装的插件实例。
- **插件**：分别提供项目部署、网关、内网穿透、证书和服务器监控工作区。

![应用资产页，左侧为项目应用树，右侧为可编辑信息与部署摘要](resources/screenshots/projects.png)

Docker 和 Swarm 是服务器、集群的共享资源。插件按授权复用能力，卸载某个插件不意味着可以删除其他应用使用的资源。共享环境只有一个管理位置，可从服务器与插件实例页面进入。

## 部署应用

1. 在「服务器」中添加 Linux 主机，绑定 SSH 密钥并核验主机指纹。
2. 在「应用模板」中选择模板和插件组合，或在「项目」中新建应用。选择目标服务器，核对本次安装工作后确认。
3. 进入「插件 → 项目部署」，从左侧选择应用，配置来源、服务槽位、运行参数和部署位置。「服务器与实例」管理部署实例及可选的 **Jenkins 构建器**。
4. 从 Git 构建，或部署镜像、软件包，然后查看「运行服务」、发布代际和日志。HTTP/HTTPS 路由在「插件 → 网关」中配置。

![项目部署插件，展示应用选择、部署位置、服务槽位和运行副本](resources/screenshots/application-runtime.png)

不停机发布会创建新代，等待就绪后切换网关流量，并保留旧代继续运行。它适用于同一 Swarm 集群内经过网关访问、配置了就绪检查且允许新旧版本共存的 HTTP/HTTPS 应用；既有连接可以继续使用保留旧代。旧代由用户显式清理，清理可能中断剩余连接；存在待清理旧代时，下一次代际发布会被阻止。

独占发布端口、单写存储或不兼容数据迁移应选择维护发布。本版不提供入口主机故障切换和跨集群调度。

## 插件与访问入口

| 插件 | 负责内容 |
| --- | --- |
| 项目部署 | 来源、Jenkins 构建、部署、回滚和保留旧代 |
| 网关 | 应用路由、域名跳转、后端就绪探测和流量切换 |
| 内网穿透 | FRPS 实例、本地服务映射和 HTTP 探针请求 |
| 证书 | ACME 账户、HTTP-01 签发、续期和证书分发 |
| 服务器监控 | 独立 Monitoring Agent，采集 CPU、内存、磁盘和网络指标 |

左侧顶部切换插件，其下列表展示当前业务对象：应用与服务槽位、路由、隧道、域名与签发账户或服务器。「服务器与实例」管理各插件运行的位置；左侧底部的「管理插件包」导入外部插件。开发接入见[插件 SDK 与可安装示例](resources/plugins/README.zh-CN.md)。

![网关插件，展示项目与路由导航、网关绑定和 HTTPS 路由状态](resources/screenshots/gateway.png)

当前网关实现使用 Traefik 转发方案，nginx、Caddy 和 Cloud SLB 仅预留，尚未实现。其他插件通过网关接口申请路由。例如，项目部署插件通过同一服务器的网关实例为 Jenkins 配置入口，不再单独安装一套转发组件。

证书插件支持 Let's Encrypt 及其 staging 环境、ZeroSSL、自定义 HTTPS ACME 目录和可选 EAB；ZeroSSL 必须提供 EAB。Buypass 保留为已停用选项，不能申请新证书。HTTP-01 要求公网 80 端口能够访问配置的 challenge responder；通配符签发、DNS-01 和手动证书上传尚未实现。关闭桌面后，远端网关探活和证书续期仍继续运行。

![内网穿透插件，通过两个示例 HTTPS 地址访问前端预览和 Webhook 探针](resources/screenshots/tunnels.png)

## 应用模板

内置模板包含**演示后端、演示前端、PMail 和 Gitea**。模板将应用配置、插件依赖与服务器绑定组合起来，可从独立的「应用模板」页面导入、导出 JSON。修改模板不会重写已有部署。

![新版模板目录，展示安装入口及 JSON 导入导出操作](resources/screenshots/application-templates.png)

两个演示仓库各自采用 MIT 许可：[后端示例](https://github.com/haydardsx/demo_deploy_backend)、[前端示例](https://github.com/haydardsx/demo_deploy_frontend)。

## 既有服务器与备份

添加已有主机、绑定 SSH 凭据并核验指纹后，在服务器的「操作 → 受管部署」中先核对已发现的服务、持久卷与路由，再接管部署。连接 Swarm 管理节点才能读取完整集群清单；网关位于其他主机时，也需连接该网关。发现已有环境并不等于自动接管。

本地 OPS 数据默认保存在 `~/.iquji-ops`。「设置 → 备份与数据维护」支持选择资源范围、预览并导出；包含凭据原文时必须使用加密口令。恢复时先选择范围并核对冲突，再应用变更。升级和更换电脑前请保留一份备份。

## 本地 MCP

在「设置 → MCP 设置」创建客户端时，可选择**仅引导、只读排查、日常运维或自定义**权限模板。模板只填入待保存草稿，仍可逐项调整命令与目标范围。「仅引导」和「直接操作」分别授权，模板不会静默授予破坏性操作或免确认权限。

随包 MCP 覆盖资产查询、插件生命周期与动作、网关健康、证书、部署及更新检查，参数以命令目录为准。服务器操作可限制到服务器 ID，部署操作可限制到具体部署；撤销、操作确认和幂等约束持续生效。

例如，将教程命令授权给 `project-create` 后，使用客户端连接配置提供的程序路径和环境启动引导：

```sh
iquops-mcp call tutorial_start '{"target":"project-create"}'
iquops-mcp call tutorial_hint '{"target":"project-create","step":"name","message":"请填写项目名称。"}'
```

## 使用的 iQuji Community 项目

[界面与发包验收](CONTRIBUTING.md#客户端界面)

React 客户端使用 [iQuji Community Web](https://github.com/haydardsx/iquji-community-web) 提供的九个 MIT 许可 npm 包。确切版本见[客户端锁文件](client/bun.lock)。

| 包 | 在 iQuji Ops 中的用途 |
| --- | --- |
| [`web-component`](https://www.npmjs.com/package/@iquji-community/web-component) | 桌面工作台、表单、对话框与表格 |
| [`web-editor`](https://www.npmjs.com/package/@iquji-community/web-editor) | 命令、JSON 与隧道配置编辑器 |
| [`web-i18n`](https://www.npmjs.com/package/@iquji-community/web-i18n) | 简体中文和英文界面 |
| [`web-icons`](https://www.npmjs.com/package/@iquji-community/web-icons) | 导航与操作图标 |
| [`web-motion`](https://www.npmjs.com/package/@iquji-community/web-motion) | 界面过渡动效 |
| [`web-network`](https://www.npmjs.com/package/@iquji-community/web-network) | HTTP 请求与终端连接 |
| [`web-query`](https://www.npmjs.com/package/@iquji-community/web-query) | 服务端状态查询与缓存 |
| [`web-terminal`](https://www.npmjs.com/package/@iquji-community/web-terminal) | 服务器与容器交互终端及样式 |
| [`web-theme`](https://www.npmjs.com/package/@iquji-community/web-theme) | 浅色、深色和跟随系统的主题 |

## 个人使用的本地构建

Tauri 桌面应用启动本地 Go API 与 Worker，由 API 提供 Web 界面。独立的 Go 监控 Agent 从受管服务器上报指标。

安装 Bun 1.3.14、Node 26、Go 1.26.11，以及带有标准库文档 `rust-docs` 的 Rust 1.97.1。macOS 需要 Xcode Command Line Tools，Windows 需要 MSVC 构建工具和 WebView2，Linux 需要 WebKitGTK 4.1 开发库。各平台的构建依赖见[桌面构建工作流](.github/workflows/desktop.yml)。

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
