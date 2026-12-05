import type { SecretAsset, Server } from "@/contracts/types";

export type SecretDeletePreview = {
  usage: {
    servers: string[];
    gitApplications: string[];
    registryApplications?: string[];
    applicationVariables: string[];
  };
  blocked: boolean;
};

export function materialLabel(materialStatus?: string, t?: (key: any) => string): string {
  if (materialStatus === "pending") return t ? t("secrets.materialPending") : "等待执行";
  return materialStatus === "available"
    ? t
      ? t("secrets.materialAvailable")
      : "材料就绪"
    : t
      ? t("secrets.materialMissing")
      : "材料缺失";
}

export function materialTone(materialStatus?: string): "success" | "warning" {
  return materialStatus === "available" ? "success" : "warning";
}

/** 关联服务器名称，按服务器绑定关系反查，不依赖凭据自身字段。 */
export function linkedServers(assetId: string, servers: Server[]): string[] {
  return servers
    .filter((server) => server.secretAssetIds?.includes(assetId))
    .map((server) => server.name);
}

/** 只新增绑定可用 SSH 材料；已绑定的缺失材料仍展示，允许主动解除。 */
export function bindableSshAssets(assets: SecretAsset[], boundIds: string[] = []): SecretAsset[] {
  return assets.filter(
    (asset) =>
      secretSupports(asset, "ssh_key") &&
      (asset.materialStatus === "available" || boundIds.includes(asset.id)),
  );
}

export function filterByQuery(
  assets: SecretAsset[],
  query: string,
  servers: Server[],
): SecretAsset[] {
  const keyword = query.trim().toLowerCase();
  if (!keyword) return assets;
  return assets.filter((asset) => {
    const haystack = [
      asset.name,
      asset.description ?? "",
      asset.secretRef ?? "",
      asset.maskedSummary ?? "",
      ...linkedServers(asset.id, servers),
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(keyword);
  });
}

/**
 * 删除确认文案：先说明将自动解除的引用，再列出阻断项。
 */
export function describeDeleteImpact(
  preview: SecretDeletePreview,
  name: string,
  t?: (key: string, params?: Record<string, string | number>) => string,
): string {
  const lines: string[] = [];
  const separator = t ? ", " : "、";
  if (preview.usage.servers.length > 0) {
    lines.push(
      t
        ? t("secrets.deleteImpactServers", {
            count: preview.usage.servers.length,
            servers: preview.usage.servers.join(separator),
          })
        : `将从 ${preview.usage.servers.length} 台服务器解绑：${preview.usage.servers.join("、")}`,
    );
  }
  if (preview.usage.gitApplications.length > 0) {
    lines.push(
      t
        ? t("secrets.deleteImpactGit", {
            count: preview.usage.gitApplications.length,
            apps: preview.usage.gitApplications.join(separator),
          })
        : `将清除 ${preview.usage.gitApplications.length} 个应用的 Git 认证：${preview.usage.gitApplications.join("、")}`,
    );
  }
  if (preview.usage.registryApplications?.length) {
    const apps = preview.usage.registryApplications.join(separator);
    lines.push(t ? t("secrets.registryUsage", { apps }) : `镜像推送仍引用该凭据：${apps}`);
  }
  if (preview.usage.applicationVariables.length > 0) {
    lines.push(
      t
        ? t("secrets.deleteImpactVars", {
            vars: preview.usage.applicationVariables.join(separator),
          })
        : `应用变量仍引用该凭据：${preview.usage.applicationVariables.join("、")}`,
    );
  }
  if (lines.length === 0) {
    lines.push(
      t ? t("secrets.deleteImpactNone") : "当前没有服务器、Git 认证或环境配置引用该凭据。",
    );
  }
  const head = preview.blocked
    ? t
      ? t("secrets.deleteImpactBlocked", { name })
      : `「${name}」仍被运行配置引用，请先解除引用后再删除。`
    : t
      ? t("secrets.deleteImpactDesc", { name })
      : `删除「${name}」后不可恢复，受控存储中的密钥材料会同步清除。`;
  return [head, ...lines].join("\n");
}

/** 标签只用于组织；使用位置按材料格式提供候选。 */
export function secretSupports(
  asset: SecretAsset,
  use: "ssh_key" | "git_token" | "registry_secret" | "application_secret",
) {
  const ssh = asset.assetType === "ssh_key" || asset.materialKind === "ssh_private_key";
  if (use === "ssh_key") return ssh;
  return use === "application_secret" || !ssh;
}
