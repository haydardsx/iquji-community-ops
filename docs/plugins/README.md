# External plugins

[简体中文](README.zh-CN.md)

Import a package through **Manage packages** at the bottom of the plugin workspace. Open the plugin, select a server and install its instance in the right pane. External backends currently run as independent Swarm services. This is a limitation of the external plugin runtime, not a prerequisite for built-in plugins or other Ops features. Frontends run in isolated iframes. Third-party code is never loaded into the Ops API or Worker process.

## Package format

A ZIP contains only `manifest.json` and, optionally, `ui/index.html`. Frontend assets must be inline; external scripts and network requests are blocked. Both the compressed and extracted sizes are limited to 16 MiB, with at most 128 entries. Duplicate paths, symlinks and path traversal are rejected.

A manifest uses `protocolVersion: 1` and declares the plugin ID, three-part version, an OCI image pinned by SHA-256, capabilities, permissions, dependencies, configuration schema, actions and optional frontend entry. The `iquops-` prefix is reserved. An ID/version pair cannot identify multiple packages. `reversible: true` declares that upgrades can roll back; irreversible automatic data migrations are unsupported.

Configuration and actions use self-contained object JSON Schemas. Each action declares `id`, `title`, `permission`, `inputSchema` and a stable `controlId: plugin.<pluginId>.<actionId>`. Users grant permissions explicitly. Permissions added by upgrades are disabled by default.

### Runtime requirements

External backends currently run as Docker Swarm services. Install them on a manager node. External manifests must explicitly declare both capabilities below. Omitting either causes import to fail with `PLUGIN_ENVIRONMENT_REQUIREMENT_INVALID`.

```json
{
  "environmentRequirements": [
    {"capability": "container.runtime"},
    {"capability": "container.orchestration"}
  ]
}
```

Each requirement can specify an inclusive `minimumVersion` and an exclusive `beforeVersion`. Incompatible versions block installation. Built-in plugins declare only the capabilities they use. Manage shared resources separately under **Servers → Runtime environments**.

## Home summaries

Register one or more home cards with `manifest.homeCards`. Each card declares an `id`, `title`, `description`, `defaultSize`, optional `allowedSizes`, and `action`. The referenced action must set `readOnly: true`, use a read-only permission and accept an empty object as input. When omitted, `allowedSizes` permits `small`, `medium`, and `large`. A card that only allows `large` stays fixed at that size. The home only reads running plugin instances. It does not create operation tasks, start services or change plugin permissions.

Asset cards load independently. Each refresh runs up to four external reads concurrently, with a two-second timeout per call and a shared four-second deadline. Results from other instances survive a timeout. The host discards pending results if the package is disabled or the instance binding or permissions change.

The home action returns a common summary object through `plugin.invoke`. The platform validates the status, metric, summary text, lightweight visual data, and up to five list items. Visuals support `sparkline`, `bars`, and `progress` and are rendered by the platform. Navigation is limited to `workspace` or the current plugin instance. The platform maps the target into the plugin's workspace, and plugins cannot provide arbitrary links. Example response:

```json
{
  "status": "ready",
  "summary": "All checks are healthy",
  "metric": { "value": "3", "label": "Online nodes" },
  "visual": { "kind": "progress", "value": 3, "max": 4, "label": "Online nodes" },
  "target": { "kind": "workspace" },
  "items": [
    { "id": "node-one", "label": "Node one", "secondary": "Running" }
  ]
}
```

Status may be `ready`, `warning`, `error` or `unavailable`. The response requires a `target` and may include `metric`, `items` and `visual`. For an instance target, return `{"kind":"instance","instanceId":"<current instance ID>"}`.

If present, `allowedSizes` must contain `defaultSize` and have no duplicates. Omit `visual` when chart data is unavailable. When multiple instances supply charts, the platform displays the first valid chart. Each chart accepts an optional `label` of up to 80 characters.

- A `sparkline` takes 2 to 24 numbers in `points`.
- A `bars` chart takes 1 to 24 nonnegative numbers in `points` and an optional positive `max`.
- A `progress` bar requires a nonnegative `value` and a positive `max`.

For a combined resource and network card, omit `visual` and include one sample in `resources`. Use the current instance's `serverId`, plus `serverName`, `agentStatus` and `sampleStatus` (`fresh`, `stale`, or `unknown`). Only online, fresh samples display measurements. Optional values are `cpuPercent`, `memoryPercent`, `diskPercent` (0–100), `networkReceivedBytes` and `networkSentBytes` (nonnegative totals). Omit unknown readings. Omit `instanceId` from each resource sample. The host adds it from the authenticated invocation to open the correct instance.

## Workspaces and template providers

Declare `workspace.title` and optionally `workspace.description`. Supply an isolated frontend or use the host's action controls. A deployment provider declares the `application-deployment` capability, a writable `templateAction`, and an `asset-read` capability for the selected application.

A template lists plugin IDs, versions, roles, configurations and permissions in `plugins`. Choose one `runtime` provider by matching its `action` with the manifest's `templateAction`. The top-level `config` can be empty. The provider's own configuration follows its `configSchema`. The action receives at least `applicationId`, `deploymentId` and `name`. For non-Git sources without core secret bindings, it may also receive `slotAssignments` when the action schema explicitly declares that property. Older providers continue to reject slot input. Use the deployment ID for idempotent recovery.

Review the host, application, permissions, bindings and instance changes before confirming. Missing or disabled packages, version conflicts and invalid grants block execution. The platform preserves the provider choice and existing templates. See the [third-party deployment example](../../examples/plugins/deployment/README.md).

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

Manifest `hostCapabilities` may declare `secret-read`, `instance-query`, `configuration` and `asset-read`. Configuration capabilities require an object schema. Users must grant permissions and approve `hostBindings`; `secretRef` refers to an existing secret asset.

Use `pluginsdk.HostFromEnvironment().Call(ctx, method, capability, value)` for `host.secret.read`, `host.instance.query` and `host.configuration.read/write`. Calls are restricted to approved instances and resources. Configuration values are limited to 64 KiB. Never include secrets in return values, logs or frontend messages.

For an asset binding, specify the capability `name`, `assetKind` (`project`, `application`, `server`, or `domain`), `assetId` and the plugin's `objectId`. Call `host.asset.read` with the granted capability name and an empty object. The result contains `assetKind` and public fields under `asset`. Stopping an instance retains its references. Confirm configuration changes to release bindings. Restored instances require fresh authorization.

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

Bundled MCP commands include `plugin_packages`, `plugin_instances`, `plugin_import`, `plugin_enable_package`, `plugin_disable_package`, `plugin_remove_package`, `plugin_asset_read`, `template_install_preview`, `template_install`, `plugin_install`, `plugin_configure`, `plugin_start`, `plugin_stop`, `plugin_upgrade`, `plugin_uninstall`, `plugin_invoke` and `gateway_health`. Read the MCP tool catalog for current input schemas.

Grant guide-only and direct-operation permissions independently for each command and target. Guide mode locates controls. Direct mode verifies the target and any required confirmation. Instance actions specify both server and instance. For commands that declare `requestKey`, retry with the original key and arguments.

### Bundled plugin workspaces

Select a server in Gateway, Certificate Issuance or Tunneling. Each plugin uses standalone Docker containers. Gateway currently supports Traefik. Nginx and Caddy are planned. Plugins check their own runtime health. The gateway status interface provides route details. Create a signing account first and reference it with `certificateAccountId` when installing or configuring Certificate Issuance. You can install the instance and save a request before installing a gateway. HTTP-01 requires a ready gateway on the same server. Preflight and execution both check its permissions and readiness. DNS-01 is unavailable. FRPS can remain installed on standby. Each server supports one active tunnel. Stopping a tunnel retains the FRPS container.

[Workspace commands](../../server/internal/automation/workspace-commands.json) require an explicit `target`. An empty target list grants no blanket access. Authorize each query, write and readback separately.

| Target | Command | Arguments and result |
| --- | --- | --- |
| Domain ID | `domain_servers_set` | After confirmation, replace all associated servers with the JSON array string in `serverIds`. Use `["edge_example"]` to link a server or `[]` to clear all links |
| Domain ID | `domain_dns_check` | Read each server’s `publicHost`, expected addresses and actual DNS answers. Linking a domain leaves DNS provider records and forwarding rules unchanged |
| Deployment ID | `deployment_setup` | Save `sourceKind` (`git`, `image` or `package`) and `runtimeKind` (`docker` or `swarm`) after confirmation |
| Deployment ID | `deployment_eligibility` | Supply `runtimeKind` and `phase` (`build`, `service` or `swarm`). In the Swarm phase, supply `manager` to compare cluster membership or omit it to check each candidate’s manager role |
| Deployment ID | `deployment_services_set` | Replace services with a JSON array string in `services`. Each item has a `serverId` and `serviceName`. New services get a generated `slotKey`. Keep this key when renaming a service |
| Deployment ID | `deployment_runtime_set` | Update only the supplied advanced settings. Both runtimes support `containerConfig`, `readiness`, `releaseStrategy` and `coexistenceConfirmed`. Only Swarm uses `manager` and `swarmRuntime` |

Single-host Docker runs all services on one server. Build and service hosts require SSH, Docker and a running deployment instance. Git builds also require a Jenkins builder. Manage Docker and Swarm under Servers → Runtime environments. Manage deployment instances and builders in the deployment plugin’s Servers & instances panel.

Uninstall any deployed workloads before changing runtimes. When `deployment_setup` switches a multi-host Swarm configuration to single-host Docker, it clears each service’s `serverId` and keeps service names, `slotKey` values and variable references. Read the services with `deployment_get`, then use `deployment_services_set` to assign all of them to one server before releasing. Each command requires its own permission for the same deployment.

Pass object arguments to `deployment_runtime_set` as JSON strings. For a service health check, set `readiness` to `{"path":"/ready","statusCodes":[200,204]}`. With the default `maintenance` release strategy, set `readiness` to the string `null` to clear the check. For a dual-generation release, set `releaseStrategy` to `continuous`, configure a health check and pass the string `true` for `coexistenceConfirmed` to confirm the versions can coexist. Use only unpublished HTTP ports and no persistent volumes.

For Swarm deployments, you can save services and variables before setting up the cluster. Select a `manager` from the service hosts. Set replica counts by `slotKey` in `swarmRuntime.replicas`, which defaults to one replica per service. All service hosts must belong to the manager’s cluster at release time.

Use **Configure gateway entry** from a deployment to copy reachable addresses and ports into a draft once. You can also enter a bare-metal service address directly in Gateway. `applicationId` identifies the application asset. Gateway owns the saved route. Repeat the action and save again when the address changes.

### Gateway application routes

The `target` of `gateway_routes`, `gateway_route_save`, `gateway_route_publish` and `gateway_route_delete` is an explicitly authorized gateway server ID. Guide mode locates controls. Direct writes require confirmation and a `requestKey`. Use the same arguments and key for retries. Supply a server-owned `route` ID for updates, publishing and removal. To create a draft, omit `route` and pass a JSON string as `input`.

```json
{"applicationId":"app_example","name":"Example","domainIds":["domain_example"],"rules":[{"path":"/","pathHandling":"preserve"}],"upstreams":[{"id":"web","name":"Site","protocol":"http","address":"192.0.2.8","port":8080,"weight":1}]}
```

Saving validates the application and linked domains and leaves DNS associations unchanged. Publishing verifies the gateway instance, forwarding rules and destinations. Removal withdraws the matching remote revision.

Each destination accepts `http` or `https`, a port from 1 to 65535 and a weight from 1 to 1000. After publishing or deleting, check the operation ID with `operation_get` and read back the server’s routes with `gateway_routes`.
