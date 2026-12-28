# 外部插件

[English](README.md)

在插件工作区底部的「管理插件包」导入插件包。切换到该插件并选择服务器，在右侧安装实例。当前外部后端以独立 Swarm service 运行，这是外部插件运行时的实现限制，不是内置插件或 Ops 其他功能的前置条件。前端在隔离的 iframe 中运行。第三方代码不会加载到 Ops API 或 Worker 进程。

## 包格式

ZIP 仅包含 `manifest.json` 和可选的 `ui/index.html`。前端资源须内联，禁止外部脚本或网络请求。压缩体和解压总量各不超过 16 MiB，最多 128 个条目。路径穿越、符号链接和重复路径不被接受。

manifest 使用 `protocolVersion: 1`，声明插件 ID、三段版本号、按 SHA-256 固定的 OCI 镜像、能力、权限、依赖、配置 schema、动作及可选前端入口。`iquops-` 前缀保留给内置插件；相同 ID 和版本不能对应不同包。`reversible: true` 声明升级可回退，不支持不可逆自动数据迁移。

配置与动作使用自包含的 object JSON Schema。每个动作声明 `id`、`title`、`permission`、`inputSchema` 和稳定的 `controlId: plugin.<pluginId>.<actionId>`。权限须由使用者授予；升级新增权限默认关闭。

### 运行环境声明

当前外部插件后端以 Docker Swarm 服务运行，安装目标须具备管理节点权限。外部清单必须显式声明以下两项能力。缺少任一项时，导入返回 `PLUGIN_ENVIRONMENT_REQUIREMENT_INVALID`。

```json
{
  "environmentRequirements": [
    {"capability": "container.runtime"},
    {"capability": "container.orchestration"}
  ]
}
```

每项可用 `minimumVersion` 指定包含下限，或用 `beforeVersion` 指定不含上限。版本不兼容会阻止安装。随包插件只声明自身实际使用的能力。共享环境由「服务器 → 运行环境」单独管理。

## 首页摘要

可用 `manifest.homeCards` 注册一个或多个首页卡片，每项声明 `id`、`title`、`description`、`defaultSize`、可选的 `allowedSizes` 和 `action`。被引用动作须设置 `readOnly: true`，声明只读权限，并允许空对象输入。`allowedSizes` 省略时允许 `small`、`medium`、`large`，只声明 `large` 可以固定为大卡片。首页只读取运行中的插件实例，不会创建操作任务、启动服务或修改插件授权。

资产卡与插件摘要分开加载。每次刷新最多并发读取四个外部实例，单次调用限时两秒，整批共用四秒期限。实例超时不覆盖其他实例的有效采样。停用、改绑或撤权后，仍在途的旧结果会被丢弃。

首页动作通过 `plugin.invoke` 返回统一摘要对象，平台校验状态、指标、摘要文本、轻量图表数据和最多五条列表项。图表仅支持 `sparkline`、`bars`、`progress`，由平台统一绘制。跳转目标只能是 `workspace` 或当前调用实例，平台会映射到本插件的工作区，插件不能提交任意链接。示例返回值如下。

```json
{
  "status": "ready",
  "summary": "所有检查均正常",
  "metric": { "value": "3", "label": "在线节点" },
  "visual": { "kind": "progress", "value": 3, "max": 4, "label": "在线节点" },
  "target": { "kind": "workspace" },
  "items": [
    { "id": "node-one", "label": "节点一", "secondary": "运行中" }
  ]
}
```

状态可为 `ready`、`warning`、`error` 或 `unavailable`。`metric`、`items` 和 `visual` 可省略，`target` 必须存在。若目标为当前插件实例，需返回 `{"kind":"instance","instanceId":"<当前实例 ID>"}`。

`allowedSizes` 必须包含 `defaultSize`，各项不得重复。没有图表数据时省略 `visual`。多个实例返回图表时，首页展示首个有效图表。图表均可选填不超过 80 个字符的 `label`。

- `sparkline` 的 `points` 包含 2 至 24 个数值。
- `bars` 的 `points` 包含 1 至 24 个非负数，可用正数 `max` 指定刻度上限。
- `progress` 需要非负数 `value` 和正数 `max`。

也可省略 `visual`，改用 `resources` 返回当前实例的一条资源与网络组合采样。建议使用固定大卡片。必填 `serverId`、`serverName`、`agentStatus`、`sampleStatus`。服务器 ID 须匹配当前实例。插件不得在资源采样中传入 `instanceId`，宿主根据调用身份补入该字段，用于精确跳转。采样状态为 `fresh`、`stale` 或 `unknown`。仅在 `online` 且 `fresh` 时展示有效数值。CPU、内存和磁盘分别用 `cpuPercent`、`memoryPercent`、`diskPercent` 表示，范围是 0 至 100。累计收发字节用 `networkReceivedBytes`、`networkSentBytes` 表示。未知值省略。

## 工作区与模板提供者

`workspace` 可提供 `title` 和 `description`。插件可选择隔离前端，也可由宿主直接呈现获准动作。注册部署模板时在 `capabilities` 声明 `application-deployment`，以 `templateAction` 指向一个已声明的写动作，并声明读应用所需的 `asset-read` 能力。

模板的 `plugins` 逐项指定 `pluginId`、`version`、`role`、配置与权限。在一个 `runtime` 声明上用 `action` 选择对应的部署提供者。动作模板的顶层 `config` 可为空对象。插件自己的参数在该插件声明的 `config` 中，按清单的 `configSchema` 校验。动作至少收到 `applicationId`、`deploymentId` 和 `name`。非 Git 且不绑定核心秘密时，若动作 schema 显式声明 `slotAssignments`，还可收到槽位到已确认运行主机的映射。未声明该字段的旧提供者继续拒绝槽位输入。按部署 ID 保证恢复时幂等。

安装时分别核对运行主机、应用、所需权限、宿主绑定与新增实例。缺包、停用、版本不兼容或授权不符会阻止执行，不会改用其他提供者。恢复时保留原实例及部署标识。已存在的模板不会自动补写依赖。参见[第三方部署提供者示例](../../examples/plugins/deployment/README.zh-CN.md)。

## 后端 SDK

Go SDK 位于 [`server/pkg/pluginsdk`](../../server/pkg/pluginsdk)。实例通过环境变量获得自身的 socket 与数据目录。

- `IQUOPS_PLUGIN_SOCKET`：实例 Unix socket。
- `IQUOPS_PLUGIN_DATA`：实例持久化目录。

JSON-RPC 2.0 使用 Unix socket 上的 HTTP `POST /rpc`。请求与响应 ID 必须一致。实现以下方法：

| 方法 | 合同 |
| --- | --- |
| `plugin.handshake` | 返回 id、version、protocolVersion |
| `plugin.configure` | 接收 config、permissions |
| `plugin.start` / `plugin.stop` | 启停自身业务 |
| `plugin.health` | 可用时返回 status: healthy |
| `plugin.invoke` | 接收 action、arguments |

通过 `pluginsdk.RequestID(ctx)` 获取稳定的请求 ID，并在业务持久化事务中实现幂等。配置只保存秘密引用，不能携带明文凭据。容器不能访问通用 Docker socket 或任意宿主目录。

manifest 的 `hostCapabilities` 可声明 `secret-read`、`instance-query`、`configuration`、`asset-read`。配置能力须声明 object schema。使用者须分别授予权限并批准 `hostBindings`；`secretRef` 只能引用已有秘密资产。

使用 `pluginsdk.HostFromEnvironment().Call(ctx, method, capability, value)` 调用 `host.secret.read`、`host.instance.query`、`host.configuration.read/write`。所有能力限制在获准实例和资源内，配置数据上限 64 KiB。不要把秘密写入返回值、日志或前端消息。

资产绑定包含能力的 `name`、资产类别 `assetKind`、具体资产 `assetId` 和插件业务标识 `objectId`。支持 `project`、`application`、`server`、`domain`。调用 `host.asset.read` 时仅传已授权的能力名称和空对象，返回 `assetKind` 与 `asset` 中获准的公开字段。实例停止后保留占用，解除绑定须重新配置并确认。恢复备份后须核对身份和权限，不能用历史快照继续调用。

## 前端消息桥

前端使用 `sandbox="allow-scripts"`，不能取得宿主同源权限、Tauri API、桌面令牌或业务 API。宿主发送 `iquops.plugin.ready`，包含 protocolVersion、session、instanceId 和已授权动作。

插件发送 `iquops.plugin.invoke`，包含 protocolVersion、session、instanceId、requestId、action、arguments。宿主校验窗口来源、会话、实例、声明和权限；确认后返回 `iquops.plugin.result`，提供操作 ID 和状态。每个 requestId 只能提交一次。

## 构建示例

[`examples/plugins/echo`](../../examples/plugins/echo) 提供可安装的 Go 后端与前端示例。在仓库根目录构建镜像并推送到你有权限的镜像仓库，取得真实摘要后打包：

```sh
docker build -f examples/plugins/echo/Dockerfile -t registry.example.com/echo:1.0.0 .
python3 examples/plugins/echo/package.py --image registry.example.com/echo@sha256:<digest> --output /tmp/echo.zip
```

导入 ZIP、选择服务器、安装实例并授权 echo 动作，再打开插件页面执行。仓库不会自动发布镜像；示例地址须替换为实际可拉取的仓库。

## 自动化

随包 MCP 提供 `plugin_packages`、`plugin_instances`、`plugin_import`、`plugin_enable_package`、`plugin_disable_package`、`plugin_remove_package`、`plugin_asset_read`、`template_install_preview`、`template_install`、`plugin_install`、`plugin_configure`、`plugin_start`、`plugin_stop`、`plugin_upgrade`、`plugin_uninstall`、`plugin_invoke` 和 `gateway_health`。通过 MCP 工具目录获取当前参数 schema。

为每条命令及目标分别授予「仅引导」和「直接操作」权限。仅引导只定位控件。直接操作复核目标和确认要求。实例动作须指定服务器及实例。命令声明 `requestKey` 时，重试沿用原键和参数。

### 随包插件工作区

在网关、证书签发和内网穿透工作区，先选择服务器。三个插件均安装独立 Docker 容器。当前网关支持 Traefik，Nginx 和 Caddy 后续支持。插件会自行查询运行健康状态，路由明细由网关状态接口提供。安装或配置证书签发实例时，请先创建签发账户，在配置中用 `certificateAccountId` 引用该账户。安装和保存申请均可在网关就绪前完成。HTTP-01 签发时须有同机网关，预检和执行均核验授权与就绪状态。DNS-01 暂不提供。FRPS 安装后可待机，每台服务器最多一个活动隧道。停止隧道保留 FRPS 容器。

[工作区命令](../../server/internal/automation/workspace-commands.json)要求精确授权 `target`。空目标列表不能授权全部对象。查询、写入和读回须分别获权。

| 目标 | 命令 | 参数和结果 |
| --- | --- | --- |
| 域名 ID | `domain_servers_set` | 确认后用 `serverIds` 整体替换目标服务器。传 JSON 数组字符串，例如 `["edge_example"]`，`[]` 解除全部关联 |
| 域名 ID | `domain_dns_check` | 读取各目标的 `publicHost`、预期地址及实际解析结果。关联只记录 DNS 目标，不改服务商记录或转发规则 |
| 部署 ID | `deployment_setup` | 传入 `sourceKind`（`git`、`image` 或 `package`）和 `runtimeKind`（`docker` 或 `swarm`），确认后保存方案 |
| 部署 ID | `deployment_eligibility` | 传入 `runtimeKind` 和 `phase`（`build`、`service` 或 `swarm`）。仅 `swarm` 可传 `manager` 核对集群归属，省略时检查候选节点的管理角色 |
| 部署 ID | `deployment_services_set` | 用 JSON 数组字符串 `services` 替换服务配置。每项含 `serverId`、`serviceName`。新增服务自动生成 `slotKey`，改名时保留此标识 |
| 部署 ID | `deployment_runtime_set` | 只修改传入的高级配置。两种部署方式均可传 `containerConfig`、`readiness`、`releaseStrategy` 和 `coexistenceConfirmed`。仅 Swarm 可指定 `manager` 和 `swarmRuntime` |

单机 Docker 的所有服务必须在同一台服务器上运行。构建和服务节点均须具备 SSH、Docker 和可用的部署实例，Git 构建节点另需 Jenkins 构建器。在「服务器 → 运行环境」管理 Docker 与 Swarm，在部署插件的「服务器与实例」管理部署实例和构建器。

切换运行方式前须先卸载已部署的运行资源。用 `deployment_setup` 将多台服务器上的 Swarm 方案切换到单机 Docker 时，服务名称、`slotKey` 和变量引用保留，各服务的 `serverId` 清空。用 `deployment_get` 读回服务，再用 `deployment_services_set` 为所有服务指定同一台服务器，完成前不能发布。三个命令须分别授权给同一部署。

`deployment_runtime_set` 的对象参数使用 JSON 字符串。服务健康检查 `readiness` 可传 `{"path":"/ready","statusCodes":[200,204]}`。发布策略 `releaseStrategy` 默认为 `maintenance`，此时可将 `readiness` 设为字符串 `null` 清除检查。双代发布使用 `continuous`，须先配置检查，并用 `coexistenceConfirmed` 传字符串 `true` 确认新旧版本可并存。仅使用未对外发布的 HTTP 端口且没有持久卷时才能双代发布。

Swarm 方案可先保存服务和变量。从服务所在服务器中选择 `manager`，用 `swarmRuntime.replicas` 按 `slotKey` 指定副本数，默认 1。发布前所有服务节点须加入管理节点所在的集群。

部署页「配置网关入口」把可达地址和端口一次性填入草稿。也可直接在网关手填裸机服务目标。`applicationId` 指应用资产。网关保存自己的入口，后续地址变化须再次填充并保存。

### 网关应用入口

`gateway_routes`、`gateway_route_save`、`gateway_route_publish` 和 `gateway_route_delete` 的 `target` 均为明确授权的网关服务器 ID。仅引导模式只定位入口或其操作按钮。直接操作模式下写入需要确认和 `requestKey`，重试须沿用同一键和参数。更新、发布和删除时传入该服务器的 `route`。保存新草稿时省略 `route`，并在 `input` 中传入以下结构的 JSON 字符串。

```json
{"applicationId":"app_example","name":"示例入口","domainIds":["domain_example"],"rules":[{"path":"/","pathHandling":"preserve"}],"upstreams":[{"id":"web","name":"站点","protocol":"http","address":"192.0.2.8","port":8080,"weight":1}]}
```

网关校验应用和服务器已关联的域名。保存草稿不修改 DNS 关联。发布时核对网关实例、规则与目标，删除时撤销该入口对应的远端修订。

目标协议支持 `http` 和 `https`，端口范围为 1–65535，权重为 1–1000。发布或删除后，通过 `operation_get` 按操作 ID 查看执行结果，并用 `gateway_routes` 读回当前服务器的入口。
