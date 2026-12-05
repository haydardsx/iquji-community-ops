# 插件容器验收

[English](README.md)

在可用的测试 Swarm manager 上执行 `node tests/plugins/run.mjs`。脚本构建 Community 随包的外部 echo 示例与受控 plugin-host，使用本次专属命名卷和服务，结束后精确清理。第三方进程没有 Docker socket 或私有宿主目录，只有受信 plugin-host 只读挂载 Docker socket。

覆盖真实 ZIP 导入、确认和 Worker 落库，独立 Swarm service、Unix RPC 配置/启动/动作/停止，进程重启后权限持久化，宿主秘密及配置能力、跨实例拒绝、实时服务归属查询、撤权、不可启动新镜像及旧版本恢复。失败新版本使用缺少入口二进制的独立 scratch 镜像。

测试包引用本地构建摘要，服务使用同次构建的本地镜像；没有向公共注册表发布或拉取示例插件。

执行 `node tests/plugins/run-installer.mjs` 验证完整安装链路：真实包导入与确认、Worker 领取、受信 SSH 连接、远端文件上传、内置宿主镜像构建、按摘要拉取外部镜像、独立 Swarm service 与 Unix RPC。覆盖安装、动作、撤权配置、启停、停止状态下配置、失败升级恢复旧版及旧数据、卸载。故障版本拥有正确身份与版本握手，但写入测试污染文件后拒绝配置；回退必须移除污染并恢复可用的旧版动作。

安装验收创建临时 privileged Docker-in-Docker 容器，所有 daemon、SSH、注册表、运行时文件和服务都位于该容器内，不挂载外层宿主目录或 Docker socket。SSH 使用临时密钥，只监听回环地址，并限定当前测试实例的命令范围；注册表仅提供同次本地构建的两个固定摘要镜像。结束时删除测试容器、匿名卷与镜像。

固定 Docker 基础镜像不包含 curl，测试 fixture 提供仅支持安装器 Unix HTTP RPC 参数的兼容入口；因此覆盖真实 SSH 与 Unix HTTP 传输，不覆盖系统 curl 二进制安装。上述脚本不替代公共镜像注册表、真实 iframe 浏览器测试或第三方插件数据迁移审查。
