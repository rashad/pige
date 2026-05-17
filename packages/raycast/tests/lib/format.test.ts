import { describe, expect, it } from "vitest";
import type { Client } from "../../../../src/config/schema.js";
import type { TimeEntry } from "../../../../src/solidtime/types.js";
import { buildSubtitle, formatElapsed, nowIso } from "../../src/lib/format.js";

const acme: Client = {
  id: "acme",
  label: "Acme",
  color: "blue",
  targetDaysPerWeek: 5,
  solidtimeProjectIds: ["p-a1"],
};

describe("formatElapsed", () => {
  it("renders sub-hour duration as Nm", () => {
    expect(formatElapsed("2026-05-17T10:00:00Z", new Date("2026-05-17T10:25:00Z").getTime())).toBe("25m");
  });
  it("renders hour+min duration as Nh Nm", () => {
    expect(formatElapsed("2026-05-17T10:00:00Z", new Date("2026-05-17T11:23:00Z").getTime())).toBe("1h 23m");
  });
  it("clamps to 0 for negative elapsed", () => {
    expect(formatElapsed("2026-05-17T10:00:00Z", new Date("2026-05-17T09:00:00Z").getTime())).toBe("0m");
  });
});

describe("nowIso", () => {
  it("returns Y-m-d\\TH:i:s\\Z format with no millis", () => {
    const v = nowIso();
    expect(v).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  });
});

describe("buildSubtitle", () => {
  const nowMs = new Date("2026-05-17T11:23:00Z").getTime();

  it("returns Idle when no timer running", () => {
    expect(buildSubtitle(null, [acme], nowMs)).toBe("Idle");
  });

  it("returns Running: <client> · <elapsed> when timer matches a pige client", () => {
    const entry: TimeEntry = {
      id: "te-1",
      start: "2026-05-17T10:00:00Z",
      end: null,
      duration: null,
      projectId: "p-a1",
      description: "",
      billable: true,
    };
    expect(buildSubtitle(entry, [acme], nowMs)).toBe("Running: Acme · 1h 23m");
  });

  it("returns Running: (unmapped) · <elapsed> when project not in any client", () => {
    const entry: TimeEntry = {
      id: "te-1",
      start: "2026-05-17T10:00:00Z",
      end: null,
      duration: null,
      projectId: "p-unknown",
      description: "",
      billable: true,
    };
    expect(buildSubtitle(entry, [acme], nowMs)).toBe("Running: (unmapped) · 1h 23m");
  });
});
