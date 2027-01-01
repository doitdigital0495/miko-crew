import type { IntegrationView } from "@shared/integrations";
import type { IntegrationConnection } from "./binding";

/** What a row says of its connection exactly as the binding gave it, each only when there is something to say. */
export function connectionFacts(connection: IntegrationConnection): Partial<IntegrationView> {
  return {
    ...(connection.runsAt ? { runsAt: connection.runsAt } : {}),
    ...(connection.door ? { door: connection.door } : {}),
    ...(connection.onepassword ? { onepassword: connection.onepassword } : {}),
    ...(connection.signIn ? { signIn: true } : {}),
    ...(connection.firstSignIn ? { firstSignIn: true } : {}),
    ...(connection.held ? { held: connection.held } : {}),
    ...(connection.blocked ? { blocked: true } : {}),
    ...(connection.outOfCredits ? { outOfCredits: true } : {}),
    ...(connection.discord ? { discord: connection.discord } : {}),
    ...(connection.cloud ? { cloud: connection.cloud } : {}),
    ...(connection.bank ? { bank: connection.bank } : {}),
    ...(connection.clickup ? { clickup: connection.clickup } : {}),
  };
}
