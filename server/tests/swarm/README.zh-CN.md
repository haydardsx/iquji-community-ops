# Tiny SLB 真实 Swarm 验收

[English](README.md)

在专用测试 Swarm manager 上，从 `server` 运行 `node tests/swarm/run.mjs`。需要本机 Go、Docker CLI 和可用的 Docker Engine；脚本不初始化或退出 Swarm，也不修改现有服务。

脚本创建独立 overlay、数据卷和三个测试 service，使用当前源码编译的 Tiny SLB 与摘要固定的真实 Traefik，结束时只清理本次命名空间资源。验证连续 HTTP、15 秒慢请求、WebSocket、新代未就绪拒绝、部分配置已写入时的切流失败回滚、持续健康摘流和恢复、HTTP-01 原样转发及 responder 失败关闭、真实 TLS 证书轮换和 Tiny SLB 持久化状态重启恢复；结果以 JSON 输出。测试证书在运行中临时生成，私钥不进入源码。失败时不得把该次发布报告为不停机验收通过。

扩容阶段通过 Docker API 将测试服务从一个副本增加到两个。新增副本延迟 20 秒就绪；Tiny SLB 持续发现真实 task 地址，测试核对未就绪副本被排除、就绪后加入、槽位总权重始终为 7。缩容阶段将路由切到仅有一个副本的新代，确认旧代两个副本仍运行、旧 WebSocket 持续可用且连续 HTTP 无失败。测试 harness 使用 manager Docker socket，并在任何写入前核验服务 ID、本次命名空间、应用与槽位标签；只允许本次旧代执行一次 1→2 扩容，不调用现有业务服务的更新或删除。

多节点环境设置 `OLD_NODE_ID`、`NEW_NODE_ID` 和 `BACKEND_IMAGE`。后者必须是由同目录 `main.go` 编译、支持 `BACKEND` 环境变量的摘要固定测试镜像，两个节点都必须能够拉取。入口和协调器仍在执行脚本的 manager；所有目标使用实际 task overlay 地址。

没有独立节点时可运行 `node tests/swarm/run-dind.mjs`：创建两个临时 Docker-in-Docker 容器，各自运行独立 Docker daemon，再建立专用两节点 Swarm。旧代及其扩容副本位于 worker，新代与网关位于 manager。此方式需要 Docker privileged 容器，不挂载外层宿主目录，也不加入宿主 Swarm；扩容 harness 仅连接内层 manager socket。测试结束删除容器及匿名数据卷。它验证跨节点 overlay 转发、扩容就绪和代际缩容，不能替代物理主机故障、网络分区及不同内核环境的验收。

本脚本不覆盖真实 ACME staging、Worker 进程恢复、外部插件安装或桌面退出；这些需要对应端到端环境和可公开验证的测试域名。
