# 第三方部署提供者示例

[English](README.md)

示例插件 `example-publisher` 使用公开的 [Go SDK](../../../server/pkg/pluginsdk) 和[插件协议](../../../resources/plugins/README.zh-CN.md)。它在实例自己的数据目录登记发布记录，不拉取业务镜像、不创建业务容器。可与其他部署提供者共存，也能在停用随包部署插件后独立运行。

- [manifest.json](manifest.json) 声明应用读取、登记发布、实例查询三项权限，以及工作区、动作和固定大卡片。清单的镜像摘要只用于离线校验。
- [template.json](template.json) 可独立导入模板库。它显式选择提供者和动作，不携带本机身份或凭据。
- [bindings.json](bindings.json) 用虚构 ID 演示安装参数。它不是模板的一部分。
- [main.go](main.go) 用 `host.asset.read` 核对已绑定应用，以请求 ID 和部署 ID 防止重复登记。安装时需给 `origin` 绑定应用，为 `service` 授权查询本实例。
- [ui/index.html](ui/index.html) 使用隔离消息桥。每次操作由宿主确认，提交后可用操作 ID 查阅记录。

## 本地检查

从 Community 根目录运行。测试使用临时目录、测试数据库和受控替身，无需 Docker、镜像仓库或真实服务器。

```sh
go -C server test ../examples/plugins/deployment/main.go ../examples/plugins/deployment/main_test.go
go -C server test ./internal/application -run '^TestTemplatePublicProvider'
```

第一项经过 SDK 的 JSON-RPC 入口，验证启停、权限、重试、重新读取发布目录及首页摘要。第二项经过包与模板导入、预览、确认、Worker 执行和操作记录查询。远端容器执行与采样使用替身。

## 连接测试环境

1. 先在「服务器 → 运行环境」核对已授权服务器上的 Docker 和 Swarm 管理节点。单独确认测试环境需要的安装或维护操作。
2. 将下方的镜像仓库换成有权限的地址。在 Community 根目录构建并推送镜像，再把实际推送返回的完整 SHA-256 镜像引用填入 `IMAGE`。插件包不含镜像内容。

```sh
docker build -f examples/plugins/deployment/Dockerfile -t registry.example.com/publisher:1.0.0 .
docker push registry.example.com/publisher:1.0.0
python3 examples/plugins/deployment/package.py --image "$IMAGE" --output publisher.zip
```

3. 在插件包管理中导入 ZIP，再到模板库导入 [template.json](template.json)。若缺包或插件被停用，预览会提示依赖缺失，须先自行导入或启用。
4. 选择一个已有应用和运行服务器。按 [bindings.json](bindings.json) 将 `asset_one` 的两处值替换为同一应用 ID，将 `server_one` 的两处值替换为同一服务器 ID。在桌面界面只将 `hostBindings` 数组粘贴到新实例的宿主绑定输入框。复用已有实例时先核对它的应用绑定及权限，模板不会替用户重新授权。
5. 核对预览中的服务器、插件版本、配置、权限和绑定，确认后查看操作记录。实例工作区支持手工登记。若重用同一部署 ID，需要保持应用 ID 和名称一致。
6. 在首页布局中添加「发布器实例」。卡片通过 `host.instance.query` 确定当前实例与主机。内存来自容器 cgroup 的可用上限，网络来自容器网络命名空间，缺乏采样时显示缺省值。卡片不表示整台主机的使用率。

## 本地 MCP

先用 `plugin_packages` 和 `plugin_instances` 核对动作、版本和实例。仅引导模式只能定位控件。直接操作需要为所选应用授予 `template_install_preview` 和 `template_install`，为所选服务器授予 `plugin_install`、`plugin_invoke`，另对 `application:asset_one` 形式的具体目标授予 `plugin_asset_read`。用实际应用 ID 替换示例值。

- 预览调用 `template_install_preview`，参数为 `target`（应用 ID）、`template`（`example-release`）和 `input`（安装参数的 JSON 字符串）。
- 核对预览后，在同一份输入中加入返回的 `revision`。调用 `template_install` 时另传唯一 `requestKey`，同一请求重试使用原值。恢复失败操作时加入原操作 ID 作为 `resumeOperationId`，重新预览并确认。
- 直接调用 `plugin_invoke` 时提供所选服务器及实例，动作 `publish` 的 `arguments` 为仅含 `applicationId`、`deploymentId`、`name` 的 JSON 字符串。通过已获授权的 `operation_get` 查询返回的操作 ID。

示例将发布记录保存在实例的 `catalog.json`。演示完成后先按需保存记录，再分别确认实例清理与插件包移除。Ops 备份中的实例配置不能替代远端实例数据备份。
