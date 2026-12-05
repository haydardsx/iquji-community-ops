import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "@/test/render";
import { DeploymentPluginConfig } from "./DeploymentPluginConfig";
import { GatewayDriverConfig } from "./GatewayDriverConfig";

type Choice = {
  value?: string;
  disabled?: boolean;
  checked?: boolean;
  label: ReactNode;
  "data-ops-guide-field"?: string;
  onChange?: (event: { target: { checked: boolean } }) => void;
};
const choices = vi.hoisted(() => new Map<string, Choice>());
vi.mock("@iquji-community/web-component", async (original) => {
  const choice = (props: Choice) => {
    choices.set(props.value ?? props["data-ops-guide-field"] ?? "runtime", props);
    return <span>{props.label}</span>;
  };
  return {
    ...(await original<typeof import("@iquji-community/web-component")>()),
    IqujiRadio: choice,
    IqujiCheckbox: choice,
  };
});
beforeEach(() => choices.clear());

it("模板仍可组合构建能力，写入既有 role 合同", () => {
  const onConfig = vi.fn();
  renderToStaticMarkup(<DeploymentPluginConfig config='{"role":"runtime"}' onConfig={onConfig} />);
  choices.get("plugin.deploymentRole")?.onChange?.({ target: { checked: true } });
  expect(JSON.parse(onConfig.mock.lastCall?.[0])).toEqual({ role: "build" });
});

it("仅 Traefik 可进入配置，预留方案既不可选也不能写入请求草稿", () => {
  const onConfig = vi.fn();
  renderToStaticMarkup(<GatewayDriverConfig config="{}" onConfig={onConfig} />);
  expect(choices.get("traefik")).toMatchObject({ disabled: false, checked: true });
  for (const id of ["nginx", "caddy", "cloud-slb"]) {
    expect(choices.get(id)?.disabled).toBe(true);
    choices.get(id)?.onChange?.({ target: { checked: true } });
  }
  expect(onConfig).not.toHaveBeenCalled();
  choices.get("traefik")?.onChange?.({ target: { checked: true } });
  expect(JSON.parse(onConfig.mock.lastCall?.[0])).toEqual({ driver: "traefik" });
});
