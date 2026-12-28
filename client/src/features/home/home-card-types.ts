import type { HomeResource } from "@/contracts/plugins";
import type { IqujiIconName } from "@/shared/ui/ops-icon";

export type HomeCardSize = "small" | "medium" | "large";
export type HomeCardStatus = "ready" | "warning" | "error" | "unavailable";

/** 首页卡片由平台统一渲染的轻量视觉摘要。 */
export type HomeCardVisual =
  | { kind: "sparkline"; points: number[]; label?: string }
  | { kind: "bars"; points: number[]; max?: number; label?: string }
  | { kind: "progress"; value: number; max: number; label?: string };

export type HomeCardTarget = {
  page: "projects" | "servers" | "secrets" | "domains" | "plugins";
  search?: Record<string, string | undefined>;
};

export type HomeCardItem = {
  id: string;
  label: string;
  secondary?: string;
  status?: HomeCardStatus;
  target?: HomeCardTarget;
};

export type HomeCard = {
  id: string;
  owner: "platform" | "plugin";
  pluginId?: string;
  title: string;
  description?: string;
  icon: IqujiIconName;
  defaultSize: HomeCardSize;
  allowedSizes?: HomeCardSize[];
  status: HomeCardStatus;
  metric?: { value: string; label: string };
  summary?: string;
  visual?: HomeCardVisual;
  resources?: HomeResource[];
  items: HomeCardItem[];
  target?: HomeCardTarget;
};

export type HomeLayoutEntry = {
  id: string;
  visible: boolean;
  size: HomeCardSize;
};

export type HomeLayout = {
  version: 1;
  cards: HomeLayoutEntry[];
};
