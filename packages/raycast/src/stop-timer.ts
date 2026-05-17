import { showToast, Toast } from "@raycast/api";
import { findClientByProjectId } from "./lib/clients.js";
import { loadPigeContext } from "./lib/config.js";
import { errorToToastMessage } from "./lib/errors.js";
import { getPigeClients } from "./lib/solidtime.js";

function formatElapsed(startIso: string, endIso: string): string {
  const ms = new Date(endIso).getTime() - new Date(startIso).getTime();
  const totalMin = Math.max(0, Math.floor(ms / 60_000));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export default async function StopTimer(): Promise<void> {
  try {
    const ctx = await loadPigeContext();
    const { auth, org } = await getPigeClients(ctx);

    const running = await auth.getRunningEntry();
    if (!running) {
      await showToast({ style: Toast.Style.Success, title: "No timer running" });
      return;
    }

    const nowIso = new Date().toISOString().replace(/\.\d+Z$/, "Z");
    const stopped = await org.stopEntry({ id: running.id, endIso: nowIso });

    const client = findClientByProjectId(ctx.config.clients, stopped.projectId);
    const label = client?.label ?? "(unmapped project)";
    const elapsed = formatElapsed(stopped.start, stopped.end ?? nowIso);
    await showToast({
      style: Toast.Style.Success,
      title: `Stopped: ${label} (${elapsed})`,
    });
  } catch (e) {
    await showToast({
      style: Toast.Style.Failure,
      title: "Pige",
      message: errorToToastMessage(e),
    });
  }
}
