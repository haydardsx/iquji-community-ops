import { describe, expect, it } from "vitest";
import type { Deployment } from "@/contracts/deployments";
import type { ProjectWorkspace } from "@/contracts/types";
import type { DeploymentCandidate } from "./DeploymentCandidateRow";
import { deploymentOwnership, unmanagedDeployments } from "./deployment-inventory";

const createdAt = "2026-01-01T00:00:00Z";
const updatedAt = createdAt;
const workspace: ProjectWorkspace = {
  project: { id: "project_local", name: "本地项目", createdAt, updatedAt },
  applications: [
    { id: "application_local", name: "本地应用", projectId: "project_local", createdAt, updatedAt },
  ],
};
const deployment: Deployment = {
  id: "deployment_local",
  deploymentId: "deployment_local",
  applicationId: "application_local",
  name: "正式环境",
  projectId: "project_local",
  createdAt,
  updatedAt,
};
const remote: DeploymentCandidate = {
  applicationId: "deployment_remote",
  parentApplicationId: "application_remote",
  projectId: "project_remote",
  revision: "revision_example",
  importState: "create",
};

describe("未纳管部署的共同判定", () => {
  it("本地项目或部署未就绪时不把缓存清单当成未纳管数据", () => {
    expect(deploymentOwnership(undefined, [workspace])).toBeUndefined();
    expect(deploymentOwnership([deployment], undefined)).toBeUndefined();
    expect(unmanagedDeployments([remote], undefined)).toEqual([]);
    expect(unmanagedDeployments([remote], deploymentOwnership([], []))).toEqual([remote]);
  });

  it("排除本地部署、已有应用和远端已纳管状态，保留真实未纳管项", () => {
    const ownership = deploymentOwnership([deployment], [workspace]);
    const conflict = { ...remote, applicationId: "deployment_conflict", importState: "conflict" };
    const legacy = { ...remote, applicationId: "deployment_legacy", importState: "legacy" };
    const candidates = [
      remote,
      conflict,
      legacy,
      { ...remote, applicationId: "" },
      { ...remote, applicationId: deployment.id, importState: "conflict" },
      {
        ...remote,
        parentApplicationId: "application_local",
        projectId: "project_local",
        importState: "conflict",
      },
      { ...remote, applicationId: "deployment_managed", importState: "managed" },
      { ...remote, applicationId: "deployment_update", importState: "update" },
    ];
    expect(unmanagedDeployments(candidates, ownership)).toEqual([remote, conflict, legacy]);
  });

  it("本地已有应用不因远端项目不同或缺失而重新出现在未纳管清单", () => {
    const owned = {
      ...remote,
      parentApplicationId: "application_local",
      importState: "conflict",
    };
    const candidates = [
      owned,
      { ...owned, projectId: undefined },
      { ...owned, importState: "create" },
      { ...owned, applicationId: "application_local", parentApplicationId: undefined },
    ];
    expect(
      unmanagedDeployments(candidates, deploymentOwnership([deployment], [workspace])),
    ).toEqual([]);
  });
});
