# iQuji Ops

[简体中文](README.zh-CN.md) · [Download](https://github.com/haydardsx/iquji-community-ops/releases) · [Changelog](CHANGELOG.md) · [Report an issue](https://github.com/haydardsx/iquji-community-ops/issues)

iQuji Ops is a desktop workspace for deploying and operating services on Linux servers over SSH. Organize your assets, publish applications through plugins, manage HTTPS entrances and tunnels, and follow runtime metrics and operation logs. English and Simplified Chinese interfaces are included. Original content is available under [CC BY-NC-ND 4.0](LICENSE).

![Current OPS home dashboard with three fictional servers, resource usage and monitoring agent status](resources/screenshots/monitoring.png)

Screenshots show the current application with isolated, fictional data. Example addresses are not live services.

## Install and update

Choose an installer from [GitHub Releases](https://github.com/haydardsx/iquji-community-ops/releases). Each release includes `SHA256SUMS` and GitHub build provenance.

| Platform | Installer |
| --- | --- |
| macOS, Apple silicon | `macos-arm64.dmg` |
| macOS, Intel | `macos-x64.dmg` |
| Windows, x64 | `windows-x64.exe` (NSIS; requires WebView2) |
| Linux, amd64 | `linux-amd64.deb` for Debian-compatible systems with WebKitGTK 4.1; built and tested on Ubuntu 24.04 |

Official packages are built from a version tag on native GitHub-hosted runners and verified on each target platform. macOS packages use an ad-hoc signature without Apple notarization; Windows packages do not have an Authenticode signature. Check the corresponding release notes for installation requirements.

In **Settings → General**, use **Check for updates** to compare your version with the latest stable GitHub release. When an update is available, the download button opens its release page in your browser. OPS does not automatically replace the application or upload workspace data during this check.

## Your assets and workflows

The main navigation is **Home, Secrets, Projects, Domains, Servers, Plugins**, with **Application templates** and **Settings** at the bottom.

- **Secrets** stores reusable credentials with editable tags. Bind a secret to a server or application where it is needed.
- **Projects** contains application definitions and deployment summaries. An application can have separately configured deployments.
- **Domains** manages domain assets and their hierarchy. Certificate accounts and certificate operations live in the certificate plugin.
- **Servers** manages SSH connections, platform information, shared environment summaries and installed plugin instances.
- **Plugins** provides separate workspaces for deployment, gateway, tunneling, certificates and server monitoring.

![Application asset page with its project tree, editable information and deployment summary](resources/screenshots/projects.png)

Docker and Swarm are shared server and cluster resources. Plugins reuse their approved capabilities; removing a plugin does not grant permission to remove another application's resources. Shared environment details have one management location, accessible from the server and plugin instance views.

## Deploy an application

1. Add a Linux server in **Servers**, bind its SSH credential and verify the host fingerprint.
2. Open **Application templates** to choose a template and plugin combination, or create an application in **Projects**. Select the target servers and review the installation work before confirming.
3. In **Plugins → Application deployment**, select the application in the left tree. Configure its source, service slots, runtime inputs and deployment placement. **Servers & instances** manages its deployment instance and optional **Jenkins builder**.
4. Build from Git or deploy an image/package, then inspect **Runtime Service**, generations and logs. Configure HTTP/HTTPS routes in **Plugins → Gateway**.

![Deployment plugin showing application selection, placement, runtime service slots and healthy replicas](resources/screenshots/application-runtime.png)

Continuous releases create a new generation, wait for readiness, switch gateway traffic and keep the previous generation running. This applies to gateway-served HTTP/HTTPS applications in one Swarm cluster that have a readiness check and allow old and new versions to coexist. Existing connections can continue on the retained generation. Clean it up explicitly when appropriate; cleanup can interrupt remaining connections, and a pending old generation blocks the next generation release.

Use maintenance releases for exclusive published ports, single-writer storage or incompatible data migrations. Gateway host failover and cross-cluster scheduling are not included.

## Plugins and access

| Plugin | Responsibility |
| --- | --- |
| Application deployment | Sources, Jenkins builds, deployments, rollback and retained generations |
| Gateway | Application routes, domain redirects, backend readiness and traffic switching |
| Tunneling | FRPS instances, local-service mappings and HTTP probe requests |
| Certificates | ACME accounts, HTTP-01 issuance, renewal and certificate delivery |
| Server monitoring | Independent monitoring agents for CPU, memory, disk and network metrics |

Use the plugin switcher at the top of the left sidebar. Its list follows that plugin's objects: applications and service slots, routes, tunnels, domains/accounts or servers. **Servers & instances** manages where each plugin runs. **Manage packages** at the bottom imports external plugin packages. See the [plugin SDK and installable example](resources/plugins/README.md).

![Gateway plugin with project and route navigation, gateway binding and HTTPS route status](resources/screenshots/gateway.png)

The gateway currently uses Traefik as its forwarding scheme. nginx, Caddy and Cloud SLB are reserved options and are not implemented. Other plugins request routes through the gateway interface. For example, the deployment plugin configures its Jenkins entrance through a gateway instance on that server; it does not install a second forwarding stack.

The certificate plugin supports Let's Encrypt, its staging directory, ZeroSSL and custom HTTPS ACME directories with optional EAB. ZeroSSL requires EAB. Buypass remains visible as discontinued and cannot issue new certificates. HTTP-01 requires public port 80 to reach the configured challenge responder; wildcard issuance, DNS-01 and manual certificate upload are not implemented. Gateway readiness and certificate renewal continue on the server when the desktop is closed.

![Tunneling plugin with a frontend preview and webhook probe exposed through two example HTTPS addresses](resources/screenshots/tunnels.png)

## Application templates

The built-in catalog includes **Demo backend**, **Demo frontend**, **PMail** and **Gitea**. Templates combine application configuration with plugin requirements and server bindings. Import and export them as JSON from the dedicated **Application templates** page. Updating a template does not rewrite existing deployments.

![Current template catalog with installation actions and JSON import/export controls](resources/screenshots/application-templates.png)

The two demo repositories are independent MIT-licensed projects: [backend](https://github.com/haydardsx/demo_deploy_backend) and [frontend](https://github.com/haydardsx/demo_deploy_frontend).

## Existing servers and backups

Add an existing host, bind SSH credentials and verify its fingerprint. Under the server's **Actions → Managed deployments**, inspect discovered services, volumes and routes before adopting a deployment. Connect a Swarm manager to read cluster inventory, and the gateway server when it is separate. Discovery alone does not take ownership of an existing environment.

Local OPS data defaults to `~/.iquji-ops`. In **Settings → Backup & Maintenance**, preview the selected resources before export. Secret material requires an encryption passphrase. During restoration, choose the scopes and review conflicts before applying changes. Keep a backup before updating or moving to another computer.

## Local MCP

In **Settings → MCP Settings**, create a client with a **Guide only**, **Read only**, **Daily operations** or **Custom** permission template. A template fills the draft; you can still change individual commands and target scopes before saving. Guidance and direct execution remain separate permissions. Destructive operations and confirmation exemptions are not silently granted by a preset.

The bundled MCP interface covers asset queries, plugin lifecycle/actions, gateway health, certificates, deployments and update checking. Read the command catalog for input schemas. Server operations can be scoped to server IDs; deployment actions can be scoped to their deployment targets. Revocation, confirmations and idempotency remain enforced.

For example, authorize tutorial commands for `project-create`, then use the executable and environment from the client's connection configuration:

```sh
iquops-mcp call tutorial_start '{"target":"project-create"}'
iquops-mcp call tutorial_hint '{"target":"project-create","step":"name","message":"Enter a project name here."}'
```

## Built with iQuji Community Web

[UI and release checks](CONTRIBUTING.md#client-ui)

The React client uses nine MIT-licensed npm packages from [iQuji Community Web](https://github.com/haydardsx/iquji-community-web). Check the exact versions in the [client lockfile](client/bun.lock).

| Package | Where it is used |
| --- | --- |
| [`web-component`](https://www.npmjs.com/package/@iquji-community/web-component) | Desktop workbench, forms, dialogs and tables |
| [`web-editor`](https://www.npmjs.com/package/@iquji-community/web-editor) | Command, JSON and tunnel configuration editors |
| [`web-i18n`](https://www.npmjs.com/package/@iquji-community/web-i18n) | English and Simplified Chinese |
| [`web-icons`](https://www.npmjs.com/package/@iquji-community/web-icons) | Navigation and action icons |
| [`web-motion`](https://www.npmjs.com/package/@iquji-community/web-motion) | Interface transitions |
| [`web-network`](https://www.npmjs.com/package/@iquji-community/web-network) | HTTP requests and the terminal channel |
| [`web-query`](https://www.npmjs.com/package/@iquji-community/web-query) | Server state and query caching |
| [`web-terminal`](https://www.npmjs.com/package/@iquji-community/web-terminal) | Server and container terminals and their styles |
| [`web-theme`](https://www.npmjs.com/package/@iquji-community/web-theme) | Light, dark and system themes |

## Build for personal use

The Tauri desktop app starts a local Go API and worker. The API serves the web client. A separate Go monitoring agent reports metrics from managed servers.

Install Bun 1.3.14, Node 26, Go 1.26.11 and Rust 1.97.1 with `rust-docs`. Native prerequisites include Xcode Command Line Tools on macOS, the MSVC build tools and WebView2 on Windows, and WebKitGTK 4.1 development libraries on Linux. The [desktop workflow](.github/workflows/desktop.yml) lists the build dependencies for each platform.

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
