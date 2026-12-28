import type { zhCNProjectDeploymentRuntime } from "../zh-CN/project-deployment-runtime";

export const enUSProjectDeploymentRuntime: {
  [K in keyof typeof zhCNProjectDeploymentRuntime]: string;
} = {
  "projects.routeWeightsTitle": "Service weights",
  "projects.routeWeightsDescription":
    "Weights apply to this entry only. Values 1 and 3 send about 25% and 75% of traffic; 0 excludes a service from this entry.",
  "projects.routeWeightLabel": "Non-negative integer; at least one service must be positive",
  "projects.routeWeightInteger": "Weight must be an integer",
  "projects.routeWeightNonNegative": "Weight cannot be negative",
  "projects.routeServiceRequired": "Select at least one service",
  "projects.routeServiceDuplicate": "Services cannot be duplicated",
  "projects.routeWeightPositive": "At least one target service weight must be greater than 0",
  "projects.routeDomainRequired": "Select at least one domain",
  "projects.routePathSlash": "Path must start with /",
  "projects.routeRewriteSlash": "Rewrite path must start with /",
  "projects.valServiceSlotRequired": "Service key is required",
  "projects.valServiceNameRequired": "Enter a service name",
  "projects.valReplicasMin": "Replicas must be at least 1",
  "projects.valVarKeyPattern":
    "Must use letters, numbers, underscores, and cannot start with a number",
  "projects.valRefRequired": "Branch, tag, or commit is required",
  "projects.valJenkinsfileRequired": "Jenkinsfile path is required",
  "projects.valSourcePathRequired": "Source path is required",
  "projects.valRepoUrlPattern": "Use an HTTPS or SSH Git address without credentials",
  "projects.valPortMin": "Port must be at least 1",
  "projects.valPortMax": "Port cannot be greater than 65535",
  "projects.valServiceSlotDuplicate": "Service key cannot be duplicated",
  "projects.valVarKeyRequired": "Variable name is required",
  "projects.valVarKeyDuplicate": "Variable name cannot be duplicated in the same scope",
  "projects.valSecretRefRequired": "Please select a secret reference",
  "projects.valConfigureServicesFirst": "Please configure services above first",
  "projects.valServiceValueRequired": "Set a variable value for at least one service",
  "projects.valServiceSecretRequired": "Please select valid service and secret reference",
  "projects.gatewayUnconfiguredPrompt":
    "Please select and save a gateway server first to forward HTTP traffic.",
  "projects.gatewayConfiguredPrompt":
    "Associated active gateway server is ready to forward application route traffic.",
};
