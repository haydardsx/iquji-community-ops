# Third-party deployment provider example

[简体中文](README.zh-CN.md)

The `example-publisher` plugin uses the public [Go SDK](../../../server/pkg/pluginsdk) and [plugin protocol](../../../resources/plugins/README.md). It records releases in the instance’s own data directory without pulling application images or creating application containers. It can run alongside other deployment providers or on its own with the bundled deployment plugin disabled.

- [manifest.json](manifest.json) declares permissions to read an application, record releases and query the instance. It also defines the workspace, actions and a home card fixed at the large size. The sample image digest is for offline validation only.
- [template.json](template.json) can be imported directly into the template library. It explicitly selects the provider and action and contains no local identifiers or credentials.
- [bindings.json](bindings.json) illustrates installation parameters with fictional IDs. Keep these bindings separate from the template.
- [main.go](main.go) calls `host.asset.read` to verify the bound application. It uses the request ID and deployment ID to prevent duplicate records. During installation, bind `origin` to the application and authorize `service` to query the current instance.
- [ui/index.html](ui/index.html) uses the isolated message bridge. The host asks for confirmation before each operation. After submission, use the operation ID to look up the result.

## Run local checks

Run both commands from the Community repository root. The tests use temporary directories, a test database and controlled test doubles. They require no Docker installation, image registry or live server.

```sh
go -C server test ../examples/plugins/deployment/main.go ../examples/plugins/deployment/main_test.go
go -C server test ./internal/application -run '^TestTemplatePublicProvider'
```

The first command exercises the SDK’s JSON-RPC endpoint. It checks start and stop behavior, permissions, retries, reloading the release catalog and the home summary. The second covers package and template imports, preview, confirmation, Worker execution and operation lookup. It uses test doubles for remote container execution and metric collection.

## Connect to a test environment

1. Under **Servers → Runtime environments**, verify Docker and the Swarm manager role on the authorized server. Confirm any installation or maintenance the test environment needs separately.
2. Replace the registry below with one you can push to. Build and push the image from the Community repository root. Before running the packaging command, set `IMAGE` to the full image reference with the SHA-256 digest returned by the push. The ZIP contains no image layers.

```sh
docker build -f examples/plugins/deployment/Dockerfile -t registry.example.com/publisher:1.0.0 .
docker push registry.example.com/publisher:1.0.0
python3 examples/plugins/deployment/package.py --image "$IMAGE" --output publisher.zip
```

3. Import the ZIP under **Manage plugin packages**, then import [template.json](template.json) into the template library. If the package is missing or disabled, the preview reports a missing dependency. Import or enable the package before continuing.
4. Select an existing application and a runtime server. In [bindings.json](bindings.json), replace both occurrences of `asset_one` with the same application ID and both occurrences of `server_one` with the same server ID. In the desktop app, paste only the `hostBindings` array into the new instance’s host bindings field. When reusing an instance, check its application binding and permissions first. The template cannot reauthorize it for you.
5. Review the server, plugin version, configuration, permissions and bindings in the preview. Confirm the operation and check the operation record. You can also record a release manually in the instance workspace. When reusing a deployment ID, keep the same application ID and release name.
6. Add the **发布器实例** (Publisher instance) card to your home layout. The card uses `host.instance.query` to identify the current instance and server. It shows memory usage relative to the container’s cgroup limit and network totals from the container’s network namespace. Missing samples appear as placeholders. These readings describe the instance only.

## Local MCP

Use `plugin_packages` and `plugin_instances` to check the actions, version and instance. Guide-only mode can only point to controls. Direct operation requires `template_install_preview` and `template_install` for the selected application, `plugin_install` and `plugin_invoke` for the selected server, and `plugin_asset_read` for the exact target, such as `application:asset_one`. Replace the sample ID with the actual application ID.

- Call `template_install_preview` with `target` (application ID), `template` (`example-release`) and `input` (a JSON string containing the installation parameters).
- After reviewing the preview, add the returned `revision` to the same input. Pass a unique `requestKey` to `template_install` and reuse it when retrying the same request. To resume a failed operation, include the original operation ID as `resumeOperationId`, then preview and confirm again.
- To call `plugin_invoke` directly, specify the selected server and instance. For the `publish` action, pass `arguments` as a JSON string containing only `applicationId`, `deploymentId` and `name`. Use the returned operation ID with an authorized `operation_get` call to check the result.

The example stores release records in the instance’s `catalog.json`. Save any records you need before confirming instance cleanup and package removal separately. Back up the remote instance data separately from the instance configuration in the Ops backup.
