import type { SecretAsset, SecretTag, Server } from "@/contracts/types";

/** Dev 页面专用的虚构密钥数据，不写入服务端数据库。 */
export const DEV_SECRET_PREVIEW_ID = "secret_dev_ui_preview";
export const DEV_SECRET_PREVIEW_TAG_ID = "secret_tag_dev_ui_preview";
export const DEV_SECRET_PREVIEW_SERVER_ID = "server_dev_ui_preview";
export const DEV_SECRET_PREVIEW_ASSETS_QUERY_KEY = ["secrets", "assets", "dev-ui-preview"] as const;
export const DEV_SECRET_PREVIEW_TAGS_QUERY_KEY = ["secrets", "tags", "dev-ui-preview"] as const;
export const DEV_SECRET_PREVIEW_SERVERS_QUERY_KEY = [
  "servers",
  "assets",
  "dev-ui-preview",
] as const;

const previewCreatedAt = "2026-12-24T08:00:00.000Z";

let previewAsset: SecretAsset = {
  id: DEV_SECRET_PREVIEW_ID,
  assetType: "ssh_key",
  materialKind: "ssh_private_key",
  purpose: "deployment",
  name: "界面演示密钥",
  description: "仅供 Dev 预览密钥详情抽屉，保存内容只存在当前浏览器内存。",
  secretRef: "secret://dev-ui-preview/ssh-deploy",
  maskedSummary: "SSH key **** 8c099b10",
  fingerprint: "8c099b10de48",
  materialStatus: "available",
  tagIds: [DEV_SECRET_PREVIEW_TAG_ID],
  rotatedAt: "2026-12-24T08:00:00.000Z",
  createdAt: previewCreatedAt,
  updatedAt: previewCreatedAt,
};

export const DEV_SECRET_PREVIEW_TAG: SecretTag = {
  id: DEV_SECRET_PREVIEW_TAG_ID,
  name: "Dev 演示 / SSH",
  createdAt: previewCreatedAt,
  updatedAt: previewCreatedAt,
};

export const DEV_SECRET_PREVIEW_SERVER: Server = {
  id: DEV_SECRET_PREVIEW_SERVER_ID,
  name: "界面演示节点",
  publicHost: "preview.example.test",
  privateHost: "192.0.2.42",
  port: 22,
  sshUser: "deploy-preview",
  environment: "Dev 预览",
  status: "ready",
  secretAssetIds: [DEV_SECRET_PREVIEW_ID],
  createdAt: previewCreatedAt,
  updatedAt: previewCreatedAt,
};

export function isDevSecretPreviewId(id: string) {
  return import.meta.env.DEV && id === DEV_SECRET_PREVIEW_ID;
}

export function getDevSecretPreviewAsset() {
  return previewAsset;
}

export function mergeDevSecretPreviewAssets(items: SecretAsset[]) {
  if (!import.meta.env.DEV) return items;
  return [previewAsset, ...items.filter((item) => item.id !== DEV_SECRET_PREVIEW_ID)];
}

export function mergeDevSecretPreviewTags(items: SecretTag[]) {
  if (!import.meta.env.DEV) return items;
  return [DEV_SECRET_PREVIEW_TAG, ...items.filter((item) => item.id !== DEV_SECRET_PREVIEW_TAG_ID)];
}

export function mergeDevSecretPreviewServers(items: Server[]) {
  if (!import.meta.env.DEV) return items;
  return [
    DEV_SECRET_PREVIEW_SERVER,
    ...items.filter((item) => item.id !== DEV_SECRET_PREVIEW_SERVER_ID),
  ];
}

export function updateDevSecretPreview(input: {
  name?: string;
  description?: string;
  tagIds?: string[];
}) {
  if (!import.meta.env.DEV) return undefined;
  previewAsset = {
    ...previewAsset,
    ...(input.name === undefined ? {} : { name: input.name }),
    ...(input.description === undefined ? {} : { description: input.description }),
    ...(input.tagIds === undefined ? {} : { tagIds: input.tagIds }),
    updatedAt: new Date().toISOString(),
  };
  return previewAsset;
}
