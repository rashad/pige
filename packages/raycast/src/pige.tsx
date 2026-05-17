import {
  Action,
  ActionPanel,
  Color,
  environment,
  Icon,
  LaunchType,
  List,
  showToast,
  Toast,
  updateCommandMetadata,
} from "@raycast/api";
import { type JSX, useEffect, useState } from "react";
import type { Client } from "../../../src/config/schema.js";
import type { TimeEntry } from "../../../src/solidtime/types.js";
import { weekHoursPerClient, weekRangeFor } from "./lib/aggregate.js";
import { displayClients, findClientByProjectId } from "./lib/clients.js";
import { paletteToRaycast } from "./lib/colors.js";
import { loadPigeContext, type PigeContext } from "./lib/config.js";
import { errorToToastMessage } from "./lib/errors.js";
import { buildSubtitle, formatElapsed, nowIso } from "./lib/format.js";
import { getPigeClients, type PigeClients } from "./lib/solidtime.js";

type LoadedState = {
  ctx: PigeContext;
  clients: PigeClients;
  running: TimeEntry | null;
  weekHours: Map<string, number>;
};

async function refreshSubtitle(): Promise<void> {
  try {
    const ctx = await loadPigeContext();
    const clients = await getPigeClients(ctx);
    const running = await clients.auth.getRunningEntry();
    await updateCommandMetadata({ subtitle: buildSubtitle(running, ctx.config.clients, Date.now()) });
  } catch {
    // Background runs must not throw.
  }
}

function PigeCommandInner(): JSX.Element {
  const [loading, setLoading] = useState(true);
  const [state, setState] = useState<LoadedState | null>(null);
  const [, setTick] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 60_000);
    return () => clearInterval(id);
  }, []);

  async function refresh(): Promise<void> {
    setLoading(true);
    try {
      const ctx = await loadPigeContext();
      const clients = await getPigeClients(ctx);
      const week = weekRangeFor(new Date());
      const [running, entries] = await Promise.all([
        clients.auth.getRunningEntry(),
        clients.org.fetchTimeEntries(week.fromYmd, week.toYmd),
      ]);
      const weekHours = weekHoursPerClient(entries, ctx.config.clients, Date.now());
      setState({ ctx, clients, running, weekHours });
      await updateCommandMetadata({ subtitle: buildSubtitle(running, ctx.config.clients, Date.now()) });
    } catch (e) {
      await showToast({ style: Toast.Style.Failure, title: "Pige", message: errorToToastMessage(e) });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function startFor(client: Client): Promise<void> {
    if (!state) return;
    const firstProjectId = client.solidtimeProjectIds[0];
    if (!firstProjectId) {
      await showToast({ style: Toast.Style.Failure, title: `${client.label} has no project mapped` });
      return;
    }
    try {
      if (state.running) {
        await state.clients.org.stopEntry({ id: state.running.id, endIso: nowIso() });
      }
      await state.clients.org.startEntry({
        memberId: state.clients.memberId,
        projectId: firstProjectId,
        startIso: nowIso(),
      });
      await showToast({ style: Toast.Style.Success, title: `Started: ${client.label}` });
      await refresh();
    } catch (e) {
      await showToast({ style: Toast.Style.Failure, title: "Pige", message: errorToToastMessage(e) });
    }
  }

  async function stopCurrent(): Promise<void> {
    if (!state?.running) return;
    try {
      await state.clients.org.stopEntry({ id: state.running.id, endIso: nowIso() });
      await showToast({ style: Toast.Style.Success, title: "Stopped" });
      await refresh();
    } catch (e) {
      await showToast({ style: Toast.Style.Failure, title: "Pige", message: errorToToastMessage(e) });
    }
  }

  const visibleClients = state ? displayClients(state.ctx.config.clients) : [];
  const runningClient = state?.running
    ? findClientByProjectId(state.ctx.config.clients, state.running.projectId)
    : undefined;
  const runningTitle = state?.running
    ? `${runningClient?.label ?? "(unmapped project)"} · ${formatElapsed(state.running.start, Date.now())}`
    : "No timer running";
  const hoursPerDay = state?.ctx.config.conversion.hoursPerDay ?? 7;

  return (
    <List isLoading={loading} searchBarPlaceholder="Search clients…">
      <List.Section title="Current timer">
        <List.Item
          icon={state?.running ? { source: Icon.Play, tintColor: Color.Green } : Icon.Pause}
          title={runningTitle}
          actions={
            state?.running ? (
              <ActionPanel>
                <Action title="Stop" icon={Icon.Stop} onAction={stopCurrent} />
                <Action title="Refresh" icon={Icon.ArrowClockwise} onAction={refresh} />
              </ActionPanel>
            ) : (
              <ActionPanel>
                <Action title="Refresh" icon={Icon.ArrowClockwise} onAction={refresh} />
              </ActionPanel>
            )
          }
        />
      </List.Section>
      <List.Section title="This week">
        {visibleClients.map((c) => {
          const isCurrent = runningClient?.id === c.id;
          const actionTitle = state?.running
            ? isCurrent
              ? "Already running"
              : `Switch to ${c.label}`
            : `Start ${c.label}`;
          const days = (state?.weekHours.get(c.id) ?? 0) / hoursPerDay;
          const progress = `${days.toFixed(1)} / ${c.targetDaysPerWeek} d`;
          return (
            <List.Item
              key={c.id}
              icon={{ source: Icon.Circle, tintColor: paletteToRaycast(c.color) }}
              title={c.label}
              accessories={[{ text: progress }]}
              actions={
                <ActionPanel>
                  <Action
                    title={actionTitle}
                    icon={state?.running ? Icon.Switch : Icon.Play}
                    onAction={isCurrent ? undefined : () => startFor(c)}
                  />
                  <Action.CopyToClipboard
                    title="Copy First Project ID"
                    content={c.solidtimeProjectIds[0] ?? ""}
                  />
                  <Action title="Refresh" icon={Icon.ArrowClockwise} onAction={refresh} />
                </ActionPanel>
              }
            />
          );
        })}
      </List.Section>
    </List>
  );
}

export default function PigeCommand(): JSX.Element | null {
  if (environment.launchType === LaunchType.Background) {
    void refreshSubtitle();
    return null;
  }
  return <PigeCommandInner />;
}
