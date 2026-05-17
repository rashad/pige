import type { Client } from "../../../../src/config/schema.js";
import type { TimeEntry } from "../../../../src/solidtime/types.js";
import { findClientByProjectId } from "./clients.js";

export function formatISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export type WeekRange = { fromYmd: string; toYmd: string };

export function weekRangeFor(now: Date): WeekRange {
  // Monday = 1, Sunday = 0 in JS; we want Monday-based week.
  const jsDow = now.getDay(); // 0..6
  const mondayOffset = jsDow === 0 ? -6 : 1 - jsDow; // Sunday → -6 days, Monday → 0
  const monday = new Date(now);
  monday.setHours(0, 0, 0, 0);
  monday.setDate(monday.getDate() + mondayOffset);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return { fromYmd: formatISODate(monday), toYmd: formatISODate(sunday) };
}

/**
 * Sum hours per pige client for the given entries. Open-ended (running) entries
 * substitute `nowMs` for their end. Entries on unmapped projects are skipped.
 */
export function weekHoursPerClient(
  entries: TimeEntry[],
  clients: Client[],
  nowMs: number,
): Map<string, number> {
  const totals = new Map<string, number>();
  for (const e of entries) {
    const client = findClientByProjectId(clients, e.projectId);
    if (!client) continue;
    let durationSec: number;
    if (e.end === null) {
      durationSec = Math.max(0, Math.floor((nowMs - new Date(e.start).getTime()) / 1000));
    } else if (e.duration != null) {
      durationSec = e.duration;
    } else {
      durationSec = Math.max(0, Math.floor((new Date(e.end).getTime() - new Date(e.start).getTime()) / 1000));
    }
    const hours = durationSec / 3600;
    totals.set(client.id, (totals.get(client.id) ?? 0) + hours);
  }
  return totals;
}
