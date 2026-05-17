import type { SolidtimeMe, SolidtimeProject, TimeEntry } from "./types.js";

export class SolidtimeHttpError extends Error {
  readonly status: number;
  readonly body: string;
  readonly path: string;
  constructor(opts: { status: number; body: string; path: string }) {
    super(`Solidtime ${opts.status} on ${opts.path}: ${opts.body.slice(0, 200)}`);
    this.name = "SolidtimeHttpError";
    this.status = opts.status;
    this.body = opts.body;
    this.path = opts.path;
  }
}

export function isHttpError(e: unknown, status: number): e is SolidtimeHttpError {
  return e instanceof SolidtimeHttpError && e.status === status;
}

type RawTimeEntry = {
  id: string;
  start: string;
  end: string | null;
  duration: number | null;
  project_id: string | null;
  description: string | null;
  billable: boolean;
};

function mapEntry(raw: RawTimeEntry): TimeEntry {
  return {
    id: raw.id,
    start: raw.start,
    end: raw.end,
    duration: raw.duration,
    projectId: raw.project_id ?? "",
    description: raw.description ?? "",
    billable: raw.billable,
  };
}

export type AuthClient = {
  getMe(): Promise<SolidtimeMe>;
  listMemberships(): Promise<Array<{ id: string; organization: { id: string; name: string } }>>;
  getRunningEntry(): Promise<TimeEntry | null>;
};

export type OrgClient = {
  listProjects(): Promise<SolidtimeProject[]>;
  fetchTimeEntries(fromYmd: string, toYmd: string): Promise<TimeEntry[]>;
  startEntry(input: { memberId: string; projectId: string; startIso: string }): Promise<TimeEntry>;
  stopEntry(input: { id: string; endIso: string }): Promise<TimeEntry>;
};

type TransportOptions = {
  baseUrl: string;
  token: string;
  /** Override the 5xx-retry delay (default 500ms). Tests can pass 0. */
  retryDelayMs?: number;
};

function createTransport(opts: TransportOptions) {
  const retryDelayMs = opts.retryDelayMs ?? 500;

  async function req<T>(
    path: string,
    reqOpts?: { method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; body?: unknown },
  ): Promise<T> {
    const method = reqOpts?.method ?? "GET";
    const url = `${opts.baseUrl}${path}`;
    let attempt = 0;
    while (true) {
      attempt++;
      const init: RequestInit = {
        method,
        headers: {
          Authorization: `Bearer ${opts.token}`,
          Accept: "application/json",
          ...(reqOpts?.body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        ...(reqOpts?.body !== undefined ? { body: JSON.stringify(reqOpts.body) } : {}),
      };
      const res = await fetch(url, init);
      if (res.ok) {
        const json = (await res.json()) as { data: T };
        return json.data;
      }
      // Retry once on 5xx ONLY for GET — writes are non-idempotent.
      if (method === "GET" && res.status >= 500 && attempt < 2) {
        if (retryDelayMs > 0) await new Promise((r) => setTimeout(r, retryDelayMs));
        continue;
      }
      const body = await res.text().catch(() => "");
      throw new SolidtimeHttpError({ status: res.status, body, path });
    }
  }

  return { req };
}

export function createAuthClient(opts: TransportOptions): AuthClient {
  const { req } = createTransport(opts);
  return {
    async getMe() {
      return req<SolidtimeMe>(`/v1/users/me`);
    },
    async listMemberships() {
      const raw =
        await req<Array<{ id: string; organization: { id: string; name: string } }>>(
          `/v1/users/me/memberships`,
        );
      return raw.map((m) => ({
        id: m.id,
        organization: { id: m.organization.id, name: m.organization.name },
      }));
    },
    async getRunningEntry() {
      try {
        const raw = await req<RawTimeEntry>(`/v1/users/me/time-entries/active`);
        return mapEntry(raw);
      } catch (e) {
        if (isHttpError(e, 404)) return null;
        throw e;
      }
    },
  };
}

export function createOrgClient(opts: TransportOptions & { organizationId: string }): OrgClient {
  const { req } = createTransport(opts);
  const orgId = opts.organizationId;
  return {
    async listProjects() {
      return req<SolidtimeProject[]>(`/v1/organizations/${orgId}/projects`);
    },
    async fetchTimeEntries(fromYmd: string, toYmd: string) {
      // Solidtime requires the Y-m-d\TH:i:s\Z format (UTC), not bare dates.
      const startIso = `${fromYmd}T00:00:00Z`;
      const endIso = `${toYmd}T23:59:59Z`;
      const qs = new URLSearchParams({ start: startIso, end: endIso, per_page: "1000" }).toString();
      const raw = await req<RawTimeEntry[]>(`/v1/organizations/${orgId}/time-entries?${qs}`);
      return raw.map(mapEntry);
    },
    async startEntry(input) {
      const raw = await req<RawTimeEntry>(`/v1/organizations/${orgId}/time-entries`, {
        method: "POST",
        body: {
          member_id: input.memberId,
          project_id: input.projectId,
          start: input.startIso,
          billable: true,
          description: "",
        },
      });
      return mapEntry(raw);
    },
    async stopEntry(input) {
      const raw = await req<RawTimeEntry>(`/v1/organizations/${orgId}/time-entries/${input.id}`, {
        method: "PUT",
        body: { end: input.endIso },
      });
      return mapEntry(raw);
    },
  };
}
