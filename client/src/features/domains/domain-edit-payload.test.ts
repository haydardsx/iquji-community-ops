import { describe, expect, it } from "vitest";
import { domainUpdateInput } from "./domain-edit-payload";

const original = {
  name: "app.example.test",
  parentDomainId: "",
  serverIds: ["server-one"],
};

describe("域名编辑请求", () => {
  it("只改服务器关联时只提交 serverIds", () => {
    expect(domainUpdateInput({ ...original, serverIds: ["server-two"] }, original)).toEqual({
      serverIds: ["server-two"],
    });
  });

  it("服务器关联未变时不把 serverIds 带入资料更新", () => {
    expect(domainUpdateInput({ ...original, name: "www.example.test" }, original)).toEqual({
      name: "www.example.test",
      parentDomainId: "",
    });
  });

  it("资料与服务器同时变化时提交两类字段", () => {
    expect(
      domainUpdateInput(
        { name: "www.example.test", parentDomainId: "", serverIds: ["server-two"] },
        original,
      ),
    ).toEqual({ name: "www.example.test", parentDomainId: "", serverIds: ["server-two"] });
  });

  it("仅服务器顺序变化视为同一组关联", () => {
    expect(
      domainUpdateInput(
        { ...original, serverIds: ["server-two", "server-one"] },
        {
          ...original,
          serverIds: ["server-one", "server-two"],
        },
      ),
    ).not.toHaveProperty("serverIds");
  });
});
