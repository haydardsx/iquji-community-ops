# External plugins

[简体中文](README.zh-CN.md)

Import a package through **Manage plugin packages** at the bottom of the plugin workspace, then install it in **Servers and instances**. Backends run as independent Swarm services; frontends run in isolated iframes. Third-party code is never loaded into the OPS API or Worker process.

## Package format

A ZIP contains only `manifest.json` and, optionally, `ui/index.html`. Frontend assets must be inline; external scripts and network requests are blocked. Both the compressed and extracted sizes are limited to 16 MiB, with at most 128 entries. Duplicate paths, symlinks and path traversal are rejected.

A manifest uses `protocolVersion: 1` and declares the plugin ID, three-part version, an OCI image pinned by SHA-256, capabilities, permissions, dependencies, configuration schema, actions and optional frontend entry. The `iquops-` prefix is reserved. An ID/version pair cannot identify multiple packages. `reversible: true` declares that upgrades can roll back; irreversible automatic data migrations are unsupported.

Configuration and actions use self-contained object JSON Schemas. Each action declares `id`, `title`, `permission`, `inputSchema` and a stable `controlId: plugin.<pluginId>.<actionId>`. Users grant permissions explicitly. Permissions added by upgrades are disabled by default.

## Home summaries

Register one or more home cards with `manifest.homeCards`. Each card declares an `id`, `title`, `description`, `defaultSize` and `action`. The referenced action must set `readOnly: true`, use a read-only permission and accept an empty object as input. The home only reads running plugin instances. It does not create operation tasks, start services or change plugin permissions.

The home action returns a common summary object through `plugin.invoke`. The platform validates the status, metric, summary text and up to five list items. Navigation is limited to `workspace` or the current plugin instance. The platform maps the target into the plugin's workspace, and plugins cannot provide arbitrary links. Example response:

```json
{
  "status": "ready",
  "summary": "All checks are healthy",
  "metric": { "value": "3", "label": "Online nodes" },
  "target": { "kind": "workspace" },
  "items": [
    { "id": "node-one", "label": "Node one", "secondary": "Running" }
  ]
}
```

Status may be `ready`, `warning`, `error` or `unavailable`. `metric` and `items` are optional, while `target` is required. For an instance target, return `{"kind":"instance","instanceId":"<current instance ID>"}`.

Optional `environmentRequirements` declare `container.runtime` or `container.orchestration`, with `minimumVersion` and `beforeVersion` constraints. Incompatible environments block installation; existing shared environments are not silently upgraded.

## Backend SDK

The Go SDK is in [`server/pkg/pluginsdk`](../../server/pkg/pluginsdk). Instances receive their socket and data directory through environment variables:

- `IQUOPS_PLUGIN_SOCKET`: the instance Unix socket.
- `IQUOPS_PLUGIN_DATA`: the instance persistence directory.

JSON-RPC 2.0 uses HTTP `POST /rpc` over the Unix socket. Response IDs must match request IDs. Implement these methods:

| Method | Contract |
| --- | --- |
| `plugin.handshake` | Return id, version and protocolVersion |
| `plugin.configure` | Accept config and permissions |
| `plugin.start` / `plugin.stop` | Start or stop the plugin's own business service |
| `plugin.health` | Return status: healthy when available |
| `plugin.invoke` | Accept action and arguments |

Use `pluginsdk.RequestID(ctx)` to obtain a stable request ID and implement idempotency in persistent business transactions. Configuration stores secret references, never plaintext credentials. Containers have no general Docker socket or arbitrary host-directory access.

Manifest `hostCapabilities` may declare `secret-read`, `instance-query` and `configuration`. Configuration capabilities require an object schema. Users must grant permissions and approve `hostBindings`; `secretRef` refers to an existing secret asset.

Use `pluginsdk.HostFromEnvironment().Call(ctx, method, capability, value)` for `host.secret.read`, `host.instance.query` and `host.configuration.read/write`. Calls are restricted to approved instances and resources. Configuration values are limited to 64 KiB. Never include secrets in return values, logs or frontend messages.

## Frontend bridge

The frontend uses `sandbox="allow-scripts"` and cannot access the host origin, Tauri API, desktop tokens or business API. The host sends `iquops.plugin.ready` with protocolVersion, session, instanceId and authorized actions.

Send `iquops.plugin.invoke` with protocolVersion, session, instanceId, requestId, action and arguments. The host verifies the source window, session, instance, declaration and permission. After confirmation, `iquops.plugin.result` supplies the operation ID and status. Each requestId can be submitted once.

## Build the example

[`examples/plugins/echo`](../../examples/plugins/echo) contains an installable Go backend and frontend. Build from the repository root, push to a registry you control, and package using its actual digest:

```sh
docker build -f examples/plugins/echo/Dockerfile -t registry.example.com/echo:1.0.0 .
python3 examples/plugins/echo/package.py --image registry.example.com/echo@sha256:<digest> --output /tmp/echo.zip
```

Import the ZIP, select a server, install the instance, grant the echo action and open its page. The repository does not publish images automatically. Replace the example address with a reachable registry.

## Automation

Bundled MCP commands include `plugin_packages`, `plugin_instances`, `plugin_import`, `plugin_remove_package`, `plugin_install`, `plugin_configure`, `plugin_start`, `plugin_stop`, `plugin_upgrade`, `plugin_uninstall`, `plugin_invoke` and `gateway_health`. Read the MCP tool catalog for current input schemas.

Grant guide-only and direct-operation permissions independently for each command and target. Guide-only actions locate controls without submitting work. Writes use a `requestKey` for idempotency; instance actions specify their server and instance. Confirmation and reference protections remain enforced.
