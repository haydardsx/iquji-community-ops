import type { IqujiIconName } from "@iquji-community/web-icons";

export type HomeCardSize = "small" | "medium" | "large";
export type HomeCardStatus = "ready" | "warning" | "error" | "unavailable";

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
  status: HomeCardStatus;
  metric?: { value: string; label: string };
  summary?: string;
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
