# 外部插件

[English](README.md)

插件包通过插件工作区底部的「管理插件包」导入，在「服务器与实例」安装。后端以独立 Swarm service 运行；前端在隔离的 iframe 中运行。第三方代码不会加载到 OPS 的 API 或 Worker 进程。

## 包格式

ZIP 仅包含 `manifest.json` 和可选的 `ui/index.html`。前端资源须内联，禁止外部脚本或网络请求。压缩体和解压总量各不超过 16 MiB，最多 128 个条目。路径穿越、符号链接和重复路径不被接受。

manifest 使用 `protocolVersion: 1`，声明插件 ID、三段版本号、按 SHA-256 固定的 OCI 镜像、能力、权限、依赖、配置 schema、动作及可选前端入口。`iquops-` 前缀保留给内置插件；相同 ID 和版本不能对应不同包。`reversible: true` 声明升级可回退，不支持不可逆自动数据迁移。

配置与动作使用自包含的 object JSON Schema。每个动作声明 `id`、`title`、`permission`、`inputSchema` 和稳定的 `controlId: plugin.<pluginId>.<actionId>`。权限须由使用者授予；升级新增权限默认关闭。

## 首页摘要

可用 `manifest.homeCards` 注册一个或多个首页卡片，每项声明 `id`、`title`、`description`、`defaultSize` 和 `action`。被引用动作须设置 `readOnly: true`，声明只读权限，并允许空对象输入。首页只读取运行中的插件实例，不会创建操作任务、启动服务或修改插件授权。

首页动作通过 `plugin.invoke` 返回统一摘要对象，平台校验状态、指标、摘要文本和最多五条列表项。跳转目标只能是 `workspace` 或当前调用实例，平台会映射到本插件的工作区，插件不能提交任意链接。示例返回值如下。

```json
{
  "status": "ready",
  "summary": "所有检查均正常",
  "metric": { "value": "3", "label": "在线节点" },
  "target": { "kind": "workspace" },
  "items": [
    { "id": "node-one", "label": "节点一", "secondary": "运行中" }
  ]
}
```

状态可为 `ready`、`warning`、`error` 或 `unavailable`。`metric` 和 `items` 可省略，`target` 必须存在。若目标为当前插件实例，需返回 `{"kind":"instance","instanceId":"<当前实例 ID>"}`。

可选 `environmentRequirements` 声明 `container.runtime` 或 `container.orchestration`，以及 `minimumVersion`、`beforeVersion`。版本不满足时安装会被拒绝，不会隐式升级已有共享环境。

## 后端 SDK

Go SDK 位于 [`server/pkg/pluginsdk`](../../server/pkg/pluginsdk)。实例通过环境变量获得自身的 socket 与数据目录：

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

manifest 的 `hostCapabilities` 可声明 `secret-read`、`instance-query`、`configuration`。配置能力须声明 object schema。使用者须分别授予权限并批准 `hostBindings`；`secretRef` 只能引用已有秘密资产。

使用 `pluginsdk.HostFromEnvironment().Call(ctx, method, capability, value)` 调用 `host.secret.read`、`host.instance.query`、`host.configuration.read/write`。所有能力限制在获准实例和资源内，配置数据上限 64 KiB。不要把秘密写入返回值、日志或前端消息。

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

随包 MCP 提供 `plugin_packages`、`plugin_instances`、`plugin_import`、`plugin_remove_package`、`plugin_install`、`plugin_configure`、`plugin_start`、`plugin_stop`、`plugin_upgrade`、`plugin_uninstall`、`plugin_invoke` 和 `gateway_health`。通过 MCP 工具目录获取当前参数 schema。

每个命令独立授予「仅引导」或「直接操作」权限，目标范围分别校验。仅引导定位控件而不提交操作。写操作使用 `requestKey` 幂等，实例动作须指定所属服务器及实例，确认与引用保护始终适用。
