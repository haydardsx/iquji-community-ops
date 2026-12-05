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
  "certificateWorkspace.count": "{count} certificates",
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
  "certificateWorkspace.domainsDescription":
    "Manage domain assets used by application routes, tunnels, and certificates.",
  "certificateWorkspace.domainsEmpty": "No domain assets yet",
  "certificateWorkspace.domainsEmptyBody":
    "Add a domain, then use plugins to configure routes, tunnel mappings, or certificates.",
  "certificateWorkspace.editorDescription":
    "Choose domains, a signing instance, and validation gateways. Save, then request issuance using HTTP-01.",
  "certificateWorkspace.noDomains": "Add domain assets from Domains in the sidebar first.",
  "certificateWorkspace.searchDomains": "Search domains",
  "certificateWorkspace.searchCertificates": "Search name or domain",
  "certificateWorkspace.domainDetails": "Domain details",
  "certificateWorkspace.parent": "Parent domain",
  "certificateWorkspace.created": "Created",
  "certificateWorkspace.empty": "No certificates yet",
  "certificateWorkspace.emptyBody":
    "Add a domain asset, then request a certificate with a signing instance.",
  "certificateWorkspace.noResults": "No matching certificates",
  "certificateWorkspace.noResultsBody": "Adjust the search or select all instances.",
  "certificateWorkspace.allInstances": "All signing instances",
  "certificateWorkspace.legacy": "Existing signing method",
  "certificateWorkspace.owner": "Signing owner",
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
  "certificateWorkspace.gateways": "Validation and distribution gateways",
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
  "certificateWorkspace.noOwner":
    "No certificate instance is available. Install and start the certificate plugin first.",
  "certificateWorkspace.secretHint":
    "Select EAB credentials from secret assets. Only references are stored here; secret values are never read or displayed.",
  "certificateWorkspace.gatewayPlaceholder": "Select available gateways",
  "certificateWorkspace.noGateway":
    "No Gateway gateway is available. Install a gateway instance first.",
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
  "pluginCatalog.removeDescription":
    "Remove only the selected package version. Packages with running instances or dependents cannot be removed.",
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
  "certificateAccount.legacy": "Keep existing signing settings",
  "certificateAccount.legacyShort": "Existing settings",
  "certificateAccount.unavailable": "Signing account unavailable",
  "certificateAccount.createFirst":
    "No signing accounts yet. Use the plus button beside Signing accounts in the certificate workspace, then install the certificate instance.",
  "certificateAccount.installHint":
    "Manage the authority and EAB settings on the account page. An account switch applies to this instance only after confirmation.",
  "certificateAccount.selectHint":
    "Select an account from the sidebar to view its settings, or use the plus button beside Signing accounts to create one.",
  "certificateAccount.technicalDetails": "Technical details",
  "certificateAccount.eabCredentials": "EAB credentials",
  "certificateAccount.instances": "Instances using this account",
  "certificateAccount.noInstances": "No certificate instances yet",
  "certificateAccount.noInstancesHint":
    "Select this account when installing a certificate instance. The server will register and maintain an ACME account using the approved settings.",
  "certificateAccount.deleteHint":
    "Delete the signing settings for “{name}”. Issued certificates will not be revoked.",
} as const;
