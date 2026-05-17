import { describe, expect, it } from "vitest";
import { SolidtimeHttpError } from "../../../../src/solidtime/client.js";
import { MissingPigeConfigError } from "../../src/lib/config.js";
import { errorToToastMessage } from "../../src/lib/errors.js";

describe("errorToToastMessage", () => {
  it("401 → token rejected", () => {
    const e = new SolidtimeHttpError({ status: 401, body: "", path: "/x" });
    expect(errorToToastMessage(e)).toBe("Solidtime rejected the token. Re-run `pige config`.");
  });
  it("403 → token rejected", () => {
    const e = new SolidtimeHttpError({ status: 403, body: "", path: "/x" });
    expect(errorToToastMessage(e)).toBe("Solidtime rejected the token. Re-run `pige config`.");
  });
  it("404 → already stopped/removed", () => {
    const e = new SolidtimeHttpError({ status: 404, body: "", path: "/x" });
    expect(errorToToastMessage(e)).toBe("Timer already stopped or removed.");
  });
  it("422 → uses the body (truncated to 200 chars)", () => {
    const long = "a".repeat(500);
    const e = new SolidtimeHttpError({ status: 422, body: long, path: "/x" });
    const msg = errorToToastMessage(e);
    expect(msg.length).toBeLessThanOrEqual(200);
    expect(msg.startsWith("a")).toBe(true);
  });
  it("5xx → server error", () => {
    const e = new SolidtimeHttpError({ status: 503, body: "", path: "/x" });
    expect(errorToToastMessage(e)).toBe("Solidtime server error — please retry.");
  });
  it("MissingPigeConfigError → setup hint", () => {
    expect(errorToToastMessage(new MissingPigeConfigError())).toContain("Configure pige first");
  });
  it("network-ish Error → connectivity hint", () => {
    expect(errorToToastMessage(new TypeError("fetch failed"))).toBe(
      "Can't reach Solidtime. Check your connection.",
    );
  });
  it("unknown Error → its message", () => {
    expect(errorToToastMessage(new Error("weird"))).toBe("weird");
  });
});
