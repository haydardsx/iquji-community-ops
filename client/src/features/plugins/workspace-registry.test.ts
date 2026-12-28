import { expect, it } from "vitest";
import { bundledWorkspaces } from "./workspace-registry";

it("插件切换菜单按产品指定顺序呈现内置工作区", () => {
  expect(bundledWorkspaces.map((item) => item.id)).toEqual([
    "iquops-health",
    "iquops-deploy",
    "iquops-tinyslb",
    "iquops-cert",
    "iquops-frps",
  ]);
});
