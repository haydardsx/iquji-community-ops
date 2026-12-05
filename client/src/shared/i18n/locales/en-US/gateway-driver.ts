export const enUSGatewayDriver = {
  "gatewayDriver.componentDetails": "Components & versions",
  "gatewayDriver.supported": "Supported",
  "gatewayDriver.configure": "Configure complete driver",
  "gatewayDriver.changePlan": "Change forwarding solution",
  "gatewayDriver.changePlanShort": "Change",
  "gatewayDriver.configurePlan": "Configure forwarding solution",
  "gatewayDriver.configureImpact":
    "Verify and configure the complete Traefik driver, installing it if missing. Existing entry points, ports, certificates and data are preserved. Changes to an existing static configuration require a separate maintenance operation.",
  "gatewayDriver.installImpact":
    "Installing the instance prepares the complete Traefik driver. Existing entry points are verified before adoption; shared container resources are reused without rebuilding the cluster.",
  "gatewayDriver.title": "Gateway solution",
  "gatewayDriver.description":
    "The gateway coordinates routes; its ingress driver forwards traffic.",
  "gatewayDriver.singleNode": "Single-node gateway",
  "gatewayDriver.singleNodeHint":
    "Use this server as the entry point and reach application nodes over the same Swarm network.",
  "gatewayDriver.cloudHint": "Cloud load balancer integration is not implemented in this version.",
  "gatewayDriver.extendedOptions": "Additional drivers & load balancers",
  "gatewayDriver.available": "Available",
  "gatewayDriver.planned": "Not implemented",
  "gatewayDriver.atomicHint":
    "Manage the driver as part of the complete gateway. Swarm is a shared dependency; individual ingress removal and cluster departure are not available here.",
  "gatewayDriver.runtime": "Current environment",
  "gatewayDriver.runtimeHint":
    "These facts come from server probes. An installed component may still require gateway adoption.",
  "gatewayDriver.registered": "Instance registered",
  "gatewayDriver.detected": "Detected",
  "gatewayDriver.unavailable": "Not ready",
  "gatewayDriver.unverified": "Not verified",
  "gatewayDriver.adoptionHint":
    "Adoption verifies and reuses the existing entry point, ports and certificates. Static configuration changes require a separate maintenance operation.",
  "gatewayDriver.installHint":
    "Gateway installation prepares the Traefik driver together with the instance. Existing entry points are verified and never deleted and recreated.",
  "gatewayDriver.clusterRequired": "A ready Swarm manager is required",
  "gatewayDriver.clusterRequiredHint":
    "Verify Docker and Swarm first. Existing clusters are never initialized or rebuilt here; cluster migration and maintenance are separate operations.",
  "gatewayDriver.adopt": "Adopt existing gateway",
  "gatewayDriver.install": "Install gateway and driver",
  "gatewayDriver.managedHint":
    "This instance manages its ingress driver. Instance actions check dependencies and business references. Uninstalling the instance preserves existing ingress services and certificate files.",
} as const;
