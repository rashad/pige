import { isHttpError, SolidtimeHttpError } from "../../../../src/solidtime/client.js";
import { MissingPigeConfigError } from "./config.js";

export function errorToToastMessage(e: unknown): string {
  if (e instanceof MissingPigeConfigError) return e.message;
  if (e instanceof SolidtimeHttpError) {
    if (isHttpError(e, 401) || isHttpError(e, 403)) {
      return "Solidtime rejected the token. Re-run `pige config`.";
    }
    if (isHttpError(e, 404)) return "Timer already stopped or removed.";
    if (e.status === 422) return e.body.slice(0, 200);
    if (e.status >= 500) return "Solidtime server error — please retry.";
    return e.message;
  }
  // Network failures from undici/Node show up as TypeError("fetch failed")
  // or with an undici cause property.
  if (e instanceof TypeError && /fetch/i.test(e.message)) {
    return "Can't reach Solidtime. Check your connection.";
  }
  return e instanceof Error ? e.message : String(e);
}
