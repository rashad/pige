import {
  type AuthClient,
  createAuthClient,
  createOrgClient,
  type OrgClient,
} from "../../../../src/solidtime/client.js";
import type { PigeContext } from "./config.js";

export type PigeClients = {
  auth: AuthClient;
  org: OrgClient;
  memberId: string;
};

export async function getPigeClients(ctx: PigeContext): Promise<PigeClients> {
  const auth = createAuthClient({ baseUrl: ctx.config.solidtime.baseUrl, token: ctx.token });
  const org = createOrgClient({
    baseUrl: ctx.config.solidtime.baseUrl,
    token: ctx.token,
    organizationId: ctx.config.solidtime.organizationId,
  });
  const memberships = await auth.listMemberships();
  const match = memberships.find((m) => m.organization.id === ctx.config.solidtime.organizationId);
  if (!match) {
    throw new Error(
      `No Solidtime membership for org "${ctx.config.solidtime.organizationId}". Re-run \`pige config\`.`,
    );
  }
  return { auth, org, memberId: match.id };
}
