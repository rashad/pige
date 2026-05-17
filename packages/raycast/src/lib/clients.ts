import type { Client } from "../../../../src/config/schema.js";

export function findClientByProjectId(clients: Client[], projectId: string): Client | undefined {
  return clients.find((c) => c.solidtimeProjectIds.includes(projectId));
}

export function displayClients(clients: Client[]): Client[] {
  return clients
    .filter((c) => c.solidtimeProjectIds.length > 0)
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" }));
}
