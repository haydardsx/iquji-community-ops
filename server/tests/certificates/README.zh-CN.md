# 双入口证书接管与分发验收

[English](README.md)

从 `server` 执行 `node tests/certificates/run.mjs`。需要 Go、Node.js、Docker Engine；不要求 Swarm，不修改已有容器、入口或证书，不发布宿主端口。

脚本编译当前 TinySLB、cert-plugin 与验收工具，在专属 Docker bridge 和卷内启动两个摘要固定的真实 Traefik。工具运行两个独立 TinySLB 和两个独立 cert-plugin 进程，使用各自 Unix socket、状态目录、challenge/relay 端口；入口之间通过实际 TCP、TLS 1.3 双向身份固定及 relay 授权分发。

验收使用临时 HTTPS ACME 协议服务，签发前向两个真实入口发送带查询参数的 challenge 请求并验证正文相同。此测试不单独断言 responder 收到的查询字符串，也不是公网 ACME staging 测试。测试证书与账户私钥只保存在临时卷中，结束自动删除。

覆盖旧 `acme.json` 形态材料导入与两入口指纹保留、两个入口的挑战和签发分发、不同负责人的域名冲突保护、daemon 重启后身份与授权保留、目标 TLS 验证失败后的两入口证书回退。续期通过提前测试记录的到期元数据触发，不修改系统时间。

接管验收从受限 `acme.json` 夹具提取材料并调用实际 `certificate.adopt`，验证真实 TLS 行为；不覆盖应用 Worker 的 SSH 读取、旧 resolver 静态关闭操作或物理网络分区。进程分别独立，但共用同一测试 runner 容器；两个 Traefik 使用独立容器。输出 JSON 报告，任何断言失败均返回非零。
