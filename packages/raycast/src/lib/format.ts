import type { Client } from "../../../../src/config/schema.js";
import type { TimeEntry } from "../../../../src/solidtime/types.js";
import { findClientByProjectId } from "./clients.js";

export function formatElapsed(startIso: string, endMs: number): string {
  const ms = Math.max(0, endMs - new Date(startIso).getTime());
  const totalMin = Math.floor(ms / 60_000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export function nowIso(): string {
  return new Date().toISOString().replace(/\.\d+Z$/, "Z");
}

export function buildSubtitle(running: TimeEntry | null, clients: Client[], nowMs: number): string {
  if (!running) return "Idle";
  const client = findClientByProjectId(clients, running.projectId);
  const label = client?.label ?? "(unmapped)";
  const elapsed = formatElapsed(running.start, nowMs);
  return `Running: ${label} · ${elapsed}`;
}
