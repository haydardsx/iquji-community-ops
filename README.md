# iQuji Ops

[简体中文](README.zh-CN.md) · [Download stable release](https://github.com/haydardsx/iquji-community-ops/releases/latest) · [Changelog](CHANGELOG.md) · [Plugin development](docs/plugins/README.md) · [Report an issue](https://github.com/haydardsx/iquji-community-ops/issues)

iQuji Ops is a desktop workspace for managing Linux servers over SSH. Put projects, domains, secrets and servers next to plugin cards for deployments, gateways and TLS certificates. Select an item on a card to open the corresponding asset or plugin.

![iQuji Ops 1.0.0 home with four asset cards above deployments, gateways and certificates](resources/screenshots/home-en.png)

[View the Chinese interface](resources/screenshots/home-zh.png) · Screenshots use fictional data in an isolated workspace. This guide covers **1.0.0**. Check the version on the release page before downloading. Earlier versions have different navigation and home layouts.

## Customize your workspace

- Choose **Customize home** in the upper right to drag cards into order, resize them or hide them. Ops saves your layout on this computer.
- Move the full-width **Server health** card to the top and select a host to check CPU, memory, disk and network traffic.
- Press `⌘K` or `Ctrl+K` to find a page, project or server.

## Install and update

Choose an installer from [GitHub Releases](https://github.com/haydardsx/iquji-community-ops/releases). Each release includes `SHA256SUMS` and GitHub build provenance.

| Platform | Installer |
| --- | --- |
| macOS 13 or later, Apple silicon | `macos-arm64.dmg` |
| macOS 13 or later, Intel | `macos-x64.dmg` |
| Windows, x64 | `windows-x64.exe` (NSIS) |
| Linux, amd64 | `linux-amd64.deb` for Debian-compatible systems with GTK 4 and X11 or XWayland |

Official packages are built from a version tag on native GitHub-hosted runners and verified on each target platform. macOS packages use an ad-hoc signature without Apple notarization; Windows packages do not have an Authenticode signature. Check the corresponding release notes for installation requirements.

In **Settings → General**, use **Check for updates** to compare your version with the latest stable GitHub release. When an update is available, the download button opens its release page in your browser. OPS does not automatically replace the application or upload workspace data during this check.

## Your assets and workflows

The main navigation is **Home, Secrets, Projects, Domains, Servers, Plugins**, with **Application templates** and **Settings** at the bottom.

- **Secrets** stores reusable credentials with editable tags. Bind a secret to a server or application where it is needed.
- **Projects** manages application profiles and project membership. Each application can have several independently configured deployments in a plugin workspace.
- **Domains** manages domain names, their hierarchy and target servers. Ops checks DNS against each server’s public address. Linking a server leaves DNS records and proxy rules unchanged.
- **Servers** manages host details, SSH credentials, fingerprints, connections and terminal sessions.
- **Plugins** provides workspaces for Deployment, Gateway, Tunneling, Certificate Issuance and Server Monitoring.

Use **Servers → Runtime environments** to manage Docker and Swarm. Review versions, shared usage and conflicts before maintenance. Package details show instances, dependencies, tasks and references for the selected version. Disabling or removing a package preserves history, layout preferences and remote resources. Review instance permissions when enabling it again.

## Deploy an application

1. Add a Linux server in **Servers**, bind its SSH credential and verify the host fingerprint.
2. In **Projects**, use the + button on the project row to create an application. To apply a template, select the application in **Application templates**, then review the provider, version, target servers, bindings and permissions before confirming.
3. In **Plugins → Deployment**, click + on an application row or open an existing deployment. Choose the source and deployment mode in **Deployment plan**. Select Docker for a single host or Swarm for a cluster. Bare-metal deployment and Kubernetes are currently unsupported.
4. Save the plan and complete **Source configuration**. In **Deployment configuration**, choose servers, add services and configure variables. Build and service hosts need SSH, Docker and a running deployment instance. Git builds also need a Jenkins builder. Install instances and builders under **Servers & instances**.
5. Expand **Advanced settings**. Open the container drawer to configure ports, volumes and commands. Set a service health check and release strategy as needed. For Swarm, select a manager, check cluster membership, then configure replicas and networking. Single-host Docker runs all services on one server without Swarm.
6. Build from Git or deploy an image or package. Open **Runtime and logs** to check service status, generations and logs, start or stop services, or roll back a release.

![Deployment workspace with the project tree, deployment plan, services and variables](resources/screenshots/deployment-en.png)

[View the deployment workspace in Chinese](resources/screenshots/deployment-zh.png)

Single-host Docker and Swarm both support maintenance and dual-generation releases. For a dual-generation release, configure a service health check and confirm the versions can coexist and data migrations are backward compatible. Ops checks the HTTP response of each new replica and retains the previous generation. Deployments and rollbacks leave gateway entries unchanged. Switch traffic manually and verify live traffic before cleaning up the previous generation. Cleanup can interrupt connections, and a retained generation blocks the next release.

Service health checks require `nsenter` and `curl` on the service hosts. For Git releases, the minimum managed Jenkins bundle is v18 on single-host Docker and v17 on Swarm. Service health checks, dual-generation releases and maintenance of existing generation-specific containers require v19 or later.

Use maintenance releases for persistent volumes, directly published ports, non-HTTP ports or incompatible data migrations. Gateway host failover and cross-cluster scheduling are not included.

## Plugins and access

| Plugin | Responsibility |
| --- | --- |
| Deployment | Source, runtime, target servers, releases, health checks, logs and rollback for each deployment |
| Gateway | Application entries, domain redirects, paths, destinations and traffic weights |
| Tunneling | FRPS instances, local-service mappings and HTTP probe requests |
| Certificate Issuance | ACME accounts, HTTP-01 validation, issuance, renewal and distribution |
| Server monitoring | Independent monitoring agents for CPU, memory, disk and network metrics |

Use the switcher at the top of the sidebar. **Servers & instances** belongs to Deployment. In Gateway, Tunneling and Certificate Issuance, select a server on the left to install or manage its instance on the right. These three plugins run in standalone Docker containers and work without Swarm. Import external plugins through **Manage packages** at the bottom. See the [plugin SDK and installable example](docs/plugins/README.md).

### Configure an application entry

1. Link the domain to the gateway server in **Domains**. If the DNS check reports a mismatch, review the suggested A or AAAA records at your DNS provider.
2. In **Gateway**, select that server and install the gateway instance. Traefik is available now. Nginx and Caddy are planned. Read-only access allows periodic health checks. Route details come from the gateway status interface.
3. Choose **Add application entry**. Select the application and linked domains, then set the path, destination address and port. You can enter a bare-metal service directly. Weights distribute traffic across destinations. For an existing deployment, **Configure gateway entry** copies its verified HTTP addresses and ports into a draft once.
4. Review the draft, choose **Save draft**, then **Publish to gateway**. When a deployment address changes, copy the targets again or edit them manually, then save and publish.

For example, `api.example.com` resolves to the gateway server at `192.0.2.10`. The backend runs at `192.0.2.20:8080`. Link the domain to the first server and configure the gateway to forward requests to the second.

### Certificate issuance and tunneling

The **Certificate Issuance** sidebar lists saved signing accounts. Create an account, select a server and install the signing instance. The server view shows only linked domains, their DNS results and certificate status. You can install the instance and save a request before installing a gateway. HTTP-01 issuance requires a ready gateway on the same server and a validation endpoint reachable on public port 80. Choose Let's Encrypt, ZeroSSL or a custom HTTPS ACME directory. ZeroSSL requires EAB. Wildcard issuance, DNS-01 and manual certificate uploads are currently unsupported.

In **Tunneling**, select a server and install its FRPS instance to create tunnels. Instance status and tunnel activity appear separately. Each server supports one active tunnel at a time. Stopping a tunnel leaves the FRPS container installed.

## Application templates

The built-in catalog includes **Demo backend**, **Demo frontend**, **PMail** and **Gitea**. Templates combine application configuration with plugin requirements and server bindings. Import and export them as JSON from the dedicated **Application templates** page. Updating a template does not rewrite existing deployments.

The two demo repositories are independent MIT-licensed projects: [backend](https://github.com/haydardsx/demo_deploy_backend) and [frontend](https://github.com/haydardsx/demo_deploy_frontend).

## Existing servers and backups

Verify the SSH connection and host fingerprint. In **Plugins → Deployment**, click **Server inventory** at the top of the sidebar and select an authorized host. The read-only scan lists deployments that Ops does not yet manage. A Swarm manager supplies the full inventory. Review services, volumes, conflicts and missing settings before confirming a single deployment. Legacy adoption may add ownership labels. Manage gateways, routes and certificates separately in their plugin workspaces.

Local OPS data defaults to `~/.iquji-ops`. In **Settings → Backup & Maintenance**, preview the selected resources before export. Secret material requires an encryption passphrase. During restoration, choose the scopes and review conflicts before applying changes. Keep a backup before updating or moving to another computer.

## Appearance and language

Open **Settings → Appearance** to switch between English and Simplified Chinese. Choose Default style, Hand-drawn, Neumorphism, Cyberpunk or Glassmorphism. Each style works in light mode, dark mode or with the system setting.

![Appearance settings showing five themes with light and dark previews](resources/screenshots/appearance-en.png)

[View appearance settings in Chinese](resources/screenshots/appearance-zh.png)

## Local MCP

In **Settings → MCP Settings**, create a client with a **Guide only**, **Read only**, **Daily operations** or **Custom** permission template. A template fills the draft; you can still change individual commands and target scopes before saving. Guidance and direct execution remain separate permissions. Destructive operations and confirmation exemptions are not silently granted by a preset.

The bundled MCP interface covers asset queries, plugin lifecycle/actions, gateway health, certificates, deployments and update checking. Read the command catalog for input schemas. Server operations can be scoped to server IDs; deployment actions can be scoped to their deployment targets. Revocation, confirmations and idempotency remain enforced. Adoption also requires explicit `plugin_asset_read` grants for the owning project and application. See the [external deployment provider example](examples/plugins/deployment/README.md).

For example, authorize tutorial commands for `project-create`, then use the executable and environment from the client's connection configuration:

```sh
iquops-mcp call tutorial_start '{"target":"project-create"}'
iquops-mcp call tutorial_hint '{"target":"project-create","step":"name","message":"Enter a project name here."}'
```

## Built with iQuji Community Web

The React client uses nine MIT-licensed npm packages from [iQuji Community Web](https://github.com/haydardsx/iquji-community-web). The lockfile pins all nine to `1.1.1`.

| Package | Where it is used |
| --- | --- |
| [`web-component`](https://www.npmjs.com/package/@iquji-community/web-component) | Desktop workbench, forms, dialogs and tables |
| [`web-editor`](https://www.npmjs.com/package/@iquji-community/web-editor) | Command, JSON and tunnel configuration editors |
| [`web-i18n`](https://www.npmjs.com/package/@iquji-community/web-i18n) | English and Simplified Chinese |
| [`web-icons`](https://www.npmjs.com/package/@iquji-community/web-icons) | Navigation and action icons |
| [`web-motion`](https://www.npmjs.com/package/@iquji-community/web-motion) | Interface transitions |
| [`web-network`](https://www.npmjs.com/package/@iquji-community/web-network) | HTTP requests |
| [`web-query`](https://www.npmjs.com/package/@iquji-community/web-query) | Server state and query caching |
| [`web-terminal`](https://www.npmjs.com/package/@iquji-community/web-terminal) | Server and container terminals, connections and styles |
| [`web-theme`](https://www.npmjs.com/package/@iquji-community/web-theme) | Light, dark and system themes |

## Build for personal use

The desktop app uses Tauri 3 with a bundled Chromium Embedded Framework (CEF). It starts a local Go API and worker. The API serves the web client. A separate Go monitoring agent reports metrics from managed servers.

Install Bun 1.3.14, Node 26, Go 1.26.11, Rust 1.97.1 with `rust-docs`, CMake and Ninja. Native prerequisites include Xcode Command Line Tools on macOS, MSVC build tools on Windows, and GTK 4 and X11 development libraries plus pkg-config on Linux. The first build downloads the CEF distribution specified by the lockfile. Use `bun run --cwd client desktop:dev` for development so the Tauri CLI can assemble the app bundle with CEF helpers on macOS.

```sh
bun install --cwd client --frozen-lockfile
bun run --cwd client check
go -C server test ./...
go -C agent test ./...
bun run --cwd client desktop:build
```

For a personal build using local runtime files, set `IQUOPS_FRP_ARCHIVE` to the target's frp 0.69.1 release archive. Set `IQUOPS_JENKINS_PLUGINS_DIR` to a directory containing the locked plugins named `<plugin ID>.jpi`. The build verifies their SHA-256 digests. [Jenkins plugin lockfile](server/resources/runtime/managed/jenkins/plugins.lock)

## License

iQuji Ops’s authorized original content is licensed under **Creative Commons Attribution-NonCommercial-NoDerivatives 4.0 International (CC BY-NC-ND 4.0)**. You may share the unadapted material for noncommercial purposes with attribution and the required notices. The license permits producing and reproducing adapted material for noncommercial purposes, but does not permit sharing it. Commercial use or sharing adapted material requires separate permission. Third-party components retain their own licenses; earlier grants remain in effect. The full license governs. [License](LICENSE) · [Attribution and scope](NOTICE) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Contribution guide](CONTRIBUTING.md)
