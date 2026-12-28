// 这里只映射内置插件的本地化文案、图标和默认顺序，卡片、数据和尺寸来自声明与只读摘要。
export const presentation = [
  {
    id: "iquops-health",
    itemKind: "instance",
    title: "home.health",
    icon: "activity",
    unit: "home.online",
  },
  {
    id: "iquops-deploy",
    title: "home.deploy",
    icon: "rocket",
    unit: "home.deploymentCount",
    itemKind: "release",
  },
  {
    id: "iquops-tinyslb",
    itemKind: "instance",
    title: "home.gateway",
    icon: "server-cog",
    unit: "home.instances",
  },
  {
    id: "iquops-cert",
    itemKind: "instance",
    title: "home.certificates",
    icon: "shield",
    unit: "home.instances",
  },
  {
    id: "iquops-frps",
    title: "home.frps",
    icon: "link",
    unit: "home.instances",
    itemKind: "tunnel",
  },
] as const;
