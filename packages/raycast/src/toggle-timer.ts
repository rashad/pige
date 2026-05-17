import { showToast, Toast } from "@raycast/api";
import { findClientByProjectId } from "./lib/clients.js";
import { loadPigeContext } from "./lib/config.js";
import { errorToToastMessage } from "./lib/errors.js";
import { formatElapsed, nowIso } from "./lib/format.js";
import { getPigeClients } from "./lib/solidtime.js";

export default async function ToggleTimer(): Promise<void> {
  try {
    const ctx = await loadPigeContext();
    const { auth, org } = await getPigeClients(ctx);

    const running = await auth.getRunningEntry();
    if (!running) {
      await showToast({ style: Toast.Style.Success, title: "No timer running" });
      return;
    }

    const endIso = nowIso();
    const stopped = await org.stopEntry({ id: running.id, endIso });

    const client = findClientByProjectId(ctx.config.clients, stopped.projectId);
    const label = client?.label ?? "(unmapped project)";
    const elapsed = formatElapsed(stopped.start, new Date(stopped.end ?? endIso).getTime());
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
