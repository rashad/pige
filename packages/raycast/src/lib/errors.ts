import { SolidtimeHttpError } from "../../../../src/solidtime/client.js";
import { MissingPigeConfigError } from "./config.js";

export function errorToToastMessage(e: unknown): string {
  if (e instanceof MissingPigeConfigError) return e.message;
  if (e instanceof SolidtimeHttpError) {
    if (e.status === 401 || e.status === 403) {
      return "Solidtime rejected the token. Re-run `pige config`.";
    }
    if (e.status === 404) return "Timer already stopped or removed.";
    if (e.status === 422) return e.body.slice(0, 200);
    if (e.status >= 500) return "Solidtime server error — please retry.";
    return e.message;
  }
  if (e instanceof TypeError && /fetch/i.test(e.message)) {
    return "Can't reach Solidtime. Check your connection.";
  }
  return e instanceof Error ? e.message : String(e);
}
