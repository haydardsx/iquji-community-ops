import { describe, expect, it } from "vitest";
import { selectedReady } from "./deployment-eligibility";

describe("部署服务器资格", () => {
  it("只有每台服务器都通过才算就绪", () =>
    expect(
      selectedReady(
        ["a", "b"],
        [
          { serverId: "a", eligible: true, reasons: [], clusterId: "", role: "" },
          { serverId: "b", eligible: false, reasons: [], clusterId: "", role: "" },
        ],
      ),
    ).toBe(false));
});
