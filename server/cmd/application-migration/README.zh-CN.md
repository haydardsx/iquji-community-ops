# 应用身份离线迁移校验

[English](README.md)

此源码维护工具用于核对历史部署、应用资产和实例之间的 ID 映射。先停止所有读写进程，使用已完整关闭的 SQLite 一致副本，保留原件。工具拒绝带有 `-wal`、`-shm` 或 `-journal` 的输入和输出。发现这些文件时，应通过受支持的 SQLite 备份流程重新取得完整副本，切勿直接清除它们。

在 Community 根目录运行下列命令。将示例文件名替换为受限目录中的路径，使用绝对路径或相对于 `server` 的路径。副本可包含凭据，预览包含资产 ID，请仅在私有目录中保管。输出须为新文件，所在文件系统须支持硬链接。

```sh
go -C server run ./cmd/application-migration preview OLD.sqlite
go -C server run ./cmd/application-migration apply OLD.sqlite NEW.sqlite
go -C server run ./cmd/application-migration rollback OLD.sqlite NEW.sqlite REVERTED.sqlite
```

- `preview` 只读输出 ID 映射与冲突。冲突时返回非零退出码，禁止生成迁移副本。
- `apply` 以 OLD 为底本生成 NEW。重复迁移不会重复创建应用资产。
- `rollback` 只供旧版使用。用同一份 OLD 核对 NEW 的应用资产和部署，将这两项恢复为旧状态，保留 NEW 中后续的撤权、其他资料及其他表。数组发生变化或待撤回资产仍有引用时拒绝生成副本。新版 Ops 打开回滚副本会按正常升级流程再次迁移。

工具不会替换运行库或变更远端服务。恢复前另行核对目标版本的数据库兼容性及配套文件。这不是完整版本降级流程。
