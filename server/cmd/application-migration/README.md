# Offline application identity migration check

[简体中文](README.zh-CN.md)

This maintenance tool checks the ID mapping between legacy deployments, application assets and instances. Stop all readers and writers first. Keep the original database and use fully closed, consistent SQLite copies. The tool rejects input or output paths with a `-wal`, `-shm` or `-journal` sidecar. If you find one, obtain a fresh consistent copy through a supported SQLite backup procedure. Never discard the sidecars manually.

Run the commands below from the Community root. Replace the example filenames with absolute paths or paths relative to `server`. Keep all copies and preview reports private. Copies can contain credentials and previews include asset IDs. Output paths must be new and the destination filesystem must support hard links.

```sh
go -C server run ./cmd/application-migration preview OLD.sqlite
go -C server run ./cmd/application-migration apply OLD.sqlite NEW.sqlite
go -C server run ./cmd/application-migration rollback OLD.sqlite NEW.sqlite REVERTED.sqlite
```

- `preview` reports only ID mappings and conflicts. A conflict returns a nonzero exit code and prevents migration.
- `apply` creates NEW from OLD. Repeating migration on migrated data creates no duplicate assets.
- `rollback` is for the previous version only. Supply the same OLD to check the application asset and deployment arrays in NEW. Only these two fields revert to their previous state. Later permission revocations, unrelated data and additional tables in NEW survive. Changes to the arrays or outstanding references to an asset being removed block rollback. Opening the reverted copy with current Ops runs its normal migration again.

This tool leaves the live database and remote services untouched. Check database compatibility and companion files for the intended version separately. A full version downgrade requires additional steps.
