import { describe, expect, it } from "vitest";
import type { Client } from "../../../../src/config/schema.js";
import type { TimeEntry } from "../../../../src/solidtime/types.js";
import { formatISODate, weekHoursPerClient, weekRangeFor } from "../../src/lib/aggregate.js";

const acme: Client = {
  id: "acme",
  label: "Acme",
  color: "blue",
  targetDaysPerWeek: 5,
  solidtimeProjectIds: ["p-a1"],
};
const globex: Client = {
  id: "globex",
  label: "Globex",
  color: "green",
  targetDaysPerWeek: 2,
  solidtimeProjectIds: ["p-g1"],
};

describe("weekRangeFor", () => {
  it("returns Monday-Sunday ISO bounds for a Wednesday", () => {
    // 2026-05-13 is a Wednesday in this calendar; Monday of that week is 2026-05-11.
    const r = weekRangeFor(new Date(2026, 4, 13)); // local Wed
    expect(r.fromYmd).toBe("2026-05-11");
    expect(r.toYmd).toBe("2026-05-17");
  });
  it("handles Sunday correctly (Sunday belongs to the week ending that day)", () => {
    // 2026-05-17 is the Sunday at end of week 20.
    const r = weekRangeFor(new Date(2026, 4, 17));
    expect(r.fromYmd).toBe("2026-05-11");
    expect(r.toYmd).toBe("2026-05-17");
  });
  it("handles Monday (start of week) correctly", () => {
    const r = weekRangeFor(new Date(2026, 4, 11));
    expect(r.fromYmd).toBe("2026-05-11");
    expect(r.toYmd).toBe("2026-05-17");
  });
});

describe("formatISODate", () => {
  it("formats a Date as YYYY-MM-DD in local time", () => {
    expect(formatISODate(new Date(2026, 4, 13))).toBe("2026-05-13");
  });
  it("zero-pads month and day", () => {
    expect(formatISODate(new Date(2026, 0, 5))).toBe("2026-01-05");
  });
});

describe("weekHoursPerClient", () => {
  const nowMs = new Date("2026-05-17T11:23:00Z").getTime();

  it("sums closed-entry durations grouped by client", () => {
    const entries: TimeEntry[] = [
      {
        id: "1",
        start: "2026-05-15T09:00:00Z",
        end: "2026-05-15T10:30:00Z",
        duration: 5400,
        projectId: "p-a1",
        description: "",
        billable: true,
      },
      {
        id: "2",
        start: "2026-05-15T11:00:00Z",
        end: "2026-05-15T13:00:00Z",
        duration: 7200,
        projectId: "p-a1",
        description: "",
        billable: true,
      },
      {
        id: "3",
        start: "2026-05-16T09:00:00Z",
        end: "2026-05-16T11:00:00Z",
        duration: 7200,
        projectId: "p-g1",
        description: "",
        billable: true,
      },
    ];
    const hours = weekHoursPerClient(entries, [acme, globex], nowMs);
    expect(hours.get("acme")).toBeCloseTo(3.5, 4); // 5400 + 7200 = 12600 s → 3.5 h
    expect(hours.get("globex")).toBeCloseTo(2.0, 4);
  });

  it("substitutes now for end=null on running entries", () => {
    const entries: TimeEntry[] = [
      {
        id: "1",
        start: "2026-05-17T10:00:00Z",
        end: null,
        duration: null,
        projectId: "p-a1",
        description: "",
        billable: true,
      },
    ];
    const hours = weekHoursPerClient(entries, [acme], nowMs);
    // 1h 23m = 1.3833... hours
    expect(hours.get("acme")).toBeCloseTo(83 / 60, 2);
  });

  it("ignores entries whose project is not mapped to any client", () => {
    const entries: TimeEntry[] = [
      {
        id: "1",
        start: "2026-05-15T09:00:00Z",
        end: "2026-05-15T10:00:00Z",
        duration: 3600,
        projectId: "p-unmapped",
        description: "",
        billable: true,
      },
    ];
    const hours = weekHoursPerClient(entries, [acme], nowMs);
    expect(hours.get("acme")).toBeUndefined();
  });

  it("falls back to start/end delta when duration is null", () => {
    const entries: TimeEntry[] = [
      {
        id: "1",
        start: "2026-05-15T09:00:00Z",
        end: "2026-05-15T10:00:00Z",
        duration: null,
        projectId: "p-a1",
        description: "",
        billable: true,
      },
    ];
    const hours = weekHoursPerClient(entries, [acme], nowMs);
    expect(hours.get("acme")).toBeCloseTo(1.0, 4);
  });
});
