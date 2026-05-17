import { describe, expect, it } from "vitest";
import type { Client } from "../../../../src/config/schema.js";
import { displayClients, findClientByProjectId } from "../../src/lib/clients.js";

const acme: Client = {
  id: "acme",
  label: "Acme",
  color: "blue",
  targetDaysPerWeek: 5,
  solidtimeProjectIds: ["p-a1", "p-a2"],
};
const globex: Client = {
  id: "globex",
  label: "Globex",
  color: "green",
  targetDaysPerWeek: 2,
  solidtimeProjectIds: ["p-g1"],
};
const empty: Client = {
  id: "empty",
  label: "Empty",
  color: "pink",
  targetDaysPerWeek: 1,
  solidtimeProjectIds: [],
};

describe("findClientByProjectId", () => {
  it("returns the client whose array contains the project id", () => {
    expect(findClientByProjectId([acme, globex], "p-a2")).toBe(acme);
    expect(findClientByProjectId([acme, globex], "p-g1")).toBe(globex);
  });
  it("returns undefined when no client owns the project", () => {
    expect(findClientByProjectId([acme, globex], "p-unknown")).toBeUndefined();
  });
});

describe("displayClients", () => {
  it("filters out clients with no mapped projects", () => {
    expect(displayClients([acme, empty, globex])).toEqual([acme, globex]);
  });
  it("sorts alphabetically by label, case-insensitive", () => {
    expect(displayClients([globex, acme]).map((c) => c.label)).toEqual(["Acme", "Globex"]);
  });
});
