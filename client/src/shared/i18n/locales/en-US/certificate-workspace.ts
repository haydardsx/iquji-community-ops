export const enUSCertificateWorkspace = {
  "certificateHandover.checking": "Verifying existing certificates and signing accounts…",
  "certificateHandover.title": "Adopt existing certificates",
  "certificateHandover.confirm": "Adopt all certificates on this gateway",
  "certificateHandover.previewFailed": "Adoption preflight failed",
  "certificateHandover.startInstance":
    "Start this certificate instance before checking existing certificates.",
  "certificateHandover.ownerChange":
    "Certificate instance {instance} on {server} will take over renewal from Traefik for all certificates below.",
  "certificateHandover.previousOwner": "Previous signing owner",
  "certificateHandover.maintenance": "Gateway maintenance window of up to 2 minutes",
  "certificateHandover.impact":
    "HTTPS access through this gateway may be briefly interrupted. The switch and any rollback share a {seconds}-second budget. Failed verification starts recovery; review its result in task logs.",
  "certificateHandover.preserve":
    "The original configuration and certificates are backed up before adoption. The original ACME account identity, certificates, and fingerprints are retained. An account without a contact email remains without one. Follow verification and recovery in the task center after confirmation.",
  "certificateAccount.emailOptional": "ACME account email (optional)",
  "certificateAccount.emailOptionalHint":
    "Let's Encrypt allows this to be empty. When adopting an existing account, keep its original contact email, or leave this empty if none was set.",
  "certificateAccount.noContactEmail": "No contact email (optional)",
  "certificateWorkspace.installInstance": "Install signing instance",
  "certificateWorkspace.chooseServer": "Select a server",
  "certificateWorkspace.chooseServerHint":
    "Select a server in the sidebar to view its associated domains, DNS records, and certificates.",
  "certificateWorkspace.otherBindings":
    "Other domains still use this certificate. Unbind them in Domains before deleting it or releasing the signer.",
  "certificateWorkspace.unissued": "No certificate",
  "certificateWorkspace.otherDomains":
    "This certificate also covers domains on other servers. Saving keeps all domains.",
  "certificateWorkspace.gridTitle": "Certificates and domains",
  "certificateWorkspace.gridCount": "{count} certificates · {domains} domains",
  "certificateWorkspace.unbound": "No certificate bound",
  "certificateWorkspace.refreshAll": "Refresh certificates and recheck DNS for all domains",
  "certificateWorkspace.count": "{count} total",
  "certificateWorkspace.domainEmptyBody":
    "Request a certificate for {name} to secure its HTTPS routes.",
  "certificateWorkspace.clearFilters": "Clear filters",
  "certificateWorkspace.viewCertificates": "View certificates",
  "certificateWorkspace.replaceBinding": "Replace binding",

  "certificateWorkspace.configured": "Configured",
  "certificateWorkspace.incomplete": "Credentials required",
  "certificateWorkspace.title": "Certificates",
  "certificateWorkspace.description":
    "Manage HTTPS certificates, signing owners, and automatic renewal.",
  "certificateWorkspace.domainsTitle": "Domains",
  "certificateWorkspace.domainsDescription": "Manage domain names and their hierarchy.",
  "certificateWorkspace.domainsEmpty": "No domain assets yet",
  "certificateWorkspace.domainsEmptyBody": "Add your first domain.",
  "certificateWorkspace.editorDescription":
    "Select associated domains and a signing instance. Save, then request issuance with HTTP-01.",
  "certificateWorkspace.noDomains": "Associate this server in Domains first.",
  "certificateWorkspace.searchDomains": "Search domains",
  "certificateWorkspace.searchCertificates": "Search name or domain",
  "certificateWorkspace.domainDetails": "Domain details",
  "certificateWorkspace.parent": "Parent domain",
  "certificateWorkspace.created": "Created",
  "certificateWorkspace.empty": "No certificates yet",
  "certificateWorkspace.emptyBody":
    "Choose an associated domain and a signing instance to request your first certificate.",
  "certificateWorkspace.noResults": "No matching certificates",
  "certificateWorkspace.noResultsBody": "Adjust the search or select all instances.",
  "certificateWorkspace.allInstances": "All signing instances",
  "certificateWorkspace.owner": "Signing instance",
  "certificateWorkspace.issuer": "Certificate authority",
  "certificateWorkspace.validity": "Validity",
  "certificateWorkspace.renewal": "Automatic renewal",
  "certificateWorkspace.renewalManaged": "Managed",
  "certificateWorkspace.renewalRetrying": "Awaiting retry",
  "certificateWorkspace.renewalPending": "Awaiting issuance",
  "certificateWorkspace.renewalStopped": "Stopped",
  "certificateWorkspace.renewalFailed": "Renewal failed",
  "certificateWorkspace.lastVerified": "Last verified",
  "certificateWorkspace.fingerprint": "Certificate fingerprint",
  "certificateWorkspace.bindings": "Domain bindings",
  "certificateWorkspace.gateways": "HTTP-01 validation entrypoint",
  "certificateWorkspace.noBindings": "No domain bindings",
  "certificateWorkspace.bind": "Bind",
  "certificateWorkspace.unbind": "Unbind",
  "certificateWorkspace.release": "Stop renewal and release owner",
  "certificateWorkspace.releaseDescription":
    "Automatic renewal will stop. The current certificate will remain valid until expiry. Remove domain and business references first.",
  "certificateWorkspace.issueDescription":
    "Run HTTP-01 validation at the configured entry points. Certificate status updates after issuance and gateway verification succeed.",
  "certificateWorkspace.boundElsewhere": "Bound to another certificate",
  "certificateWorkspace.accounts": "Signing accounts",
  "certificateWorkspace.accountsDescription":
    "Manage accounts, EAB, and runtime settings in instance configuration.",
  "certificateWorkspace.selectSecret": "Select a secret asset",
  "certificateWorkspace.boundSecret": "Bound secret asset (currently unavailable)",
  "certificateWorkspace.noSecrets":
    "No keys are available. Add EAB credentials from Keys in the sidebar first.",
  "certificateWorkspace.selectOwner": "Select a signing instance",
  "certificateWorkspace.ownerHint":
    "This instance handles issuance and automatic renewal. Configure its certificate authority and account in instance settings.",
  "certificateWorkspace.noOwner": "Install and start a signing instance on this server first.",
  "certificateWorkspace.secretHint":
    "Select EAB credentials from secret assets. Only references are stored here; secret values are never read or displayed.",
  "certificateWorkspace.gatewayPlaceholder": "Select an HTTP-01 validation entrypoint",
  "certificateWorkspace.noGateway":
    "You can save the certificate now. Install and start a gateway on the validation server before requesting HTTP-01 issuance.",
  "certificateWorkspace.unavailableOwner": "Signing instance unavailable",
  "certificateWorkspace.unavailableOwnerBody":
    "This instance no longer exists or does not belong to the certificate plugin. Select a valid instance in instance management.",
  "pluginCatalog.title": "Plugin packages",
  "pluginCatalog.description":
    "Import and manage plugin versions. Manage running instances and features in the plugin workspace.",
  "pluginCatalog.search": "Search plugin names or capabilities",
  "pluginCatalog.all": "All plugins",
  "pluginCatalog.external": "External",
  "pluginCatalog.instances": "{count} instances",
  "pluginCatalog.versions": "Available versions",
  "pluginCatalog.details": "Plugin details",
  "pluginCatalog.packageInfo": "Package information",
  "pluginCatalog.protocolLabel": "Protocol v{version}",
  "pluginCatalog.selectedVersion": "Selected version {version}",
  "pluginCatalog.unstopped": "Not stopped yet ({count})",
  "pluginCatalog.impactVersion": "Usage for version {version}",
  "pluginCatalog.itemCount": "{count} total",
  "pluginCatalog.identity": "Plugin ID",
  "pluginCatalog.dependencies": "Dependencies",
  "pluginCatalog.capabilities": "Capabilities",
  "pluginCatalog.digest": "Package digest",
  "pluginCatalog.permissions": "Declared permissions",
  "pluginCatalog.protocol": "Protocol version",
  "pluginCatalog.empty": "No matching plugins",
  "pluginCatalog.emptyBody": "Adjust the search or import a local plugin package.",
  "pluginCatalog.importDescription":
    "Select a local ZIP plugin package to validate and add to the version catalog.",
  "pluginCatalog.impact": "Disable and removal impact",
  "pluginCatalog.impact.instances": "Instances on this version",
  "pluginCatalog.impact.runningInstances": "Not stopped",
  "pluginCatalog.impact.dependents": "Dependent instances",
  "pluginCatalog.impact.activeTasks": "Active tasks",
  "pluginCatalog.impact.references": "Asset references",
  "pluginCatalog.impact.environments": "Shared environments",
  "pluginCatalog.impact.retained":
    "Remote services, environments, history and home layouts are kept. Review permissions after re-enabling.",
  "pluginCatalog.impact.blocked":
    "Finish pending tasks, release dependencies and references, then uninstall all instances of this version before removal.",
  "pluginCatalog.removeDescription":
    "Remove only this package version. Remote services, environments, history and layouts are kept.",
  "pluginCatalog.inUse": "This version is used by {count} instances",
  "pluginCatalog.healthDescription": "Monitor server CPU, memory, disk and network metrics.",
  "pluginCatalog.gatewayDescription": "Application access, forwarding plans and backend health",
  "pluginCatalog.frpsDescription": "Expose local services through remote entry points",
  "pluginCatalog.certDescription": "HTTP-01 issuance and automatic renewal",
  "pluginCatalog.externalDescription": "Plugin features in an isolated extension page",
  "certificateAccount.create": "New signing account",
  "certificateAccount.edit": "Edit signing account",
  "certificateAccount.save": "Save signing account",
  "certificateAccount.delete": "Delete signing account",
  "certificateAccount.name": "Account name",
  "certificateAccount.namePlaceholder": "For example: Production certificates",
  "certificateAccount.formHint":
    "Save the authority, contact email, and EAB secret references, then select this account when installing a certificate instance.",
  "certificateAccount.inUseHint":
    "This account is in use; only its name can change. Create another account and explicitly select it on the instance to change signing settings.",
  "certificateAccount.inUse": "In use",
  "certificateAccount.available": "Available",
  "certificateAccount.select": "Signing account",
  "certificateAccount.selectPlaceholder": "Select a saved signing account",
  "certificateAccount.unavailable": "Signing account unavailable",
  "certificateAccount.createFirst":
    "No signing accounts yet. Use the plus button beside Signing accounts in the certificate workspace, then install the certificate instance.",
  "certificateAccount.selectHint":
    "Select an account from the sidebar to view its settings, or use the plus button beside Signing accounts to create one.",
  "certificateAccount.technicalDetails": "Technical details",
  "certificateAccount.instances": "Instances using this account",
  "certificateAccount.noInstances": "No certificate instances yet",
  "certificateAccount.noInstancesHint":
    "Select this account when installing a certificate instance. The server will register and maintain an ACME account using the approved settings.",
  "certificateAccount.deleteHint":
    "Delete the signing settings for “{name}”. Issued certificates will not be revoked.",
} as const;
