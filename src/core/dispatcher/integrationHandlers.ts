import type { CoreInvokeChannel, InvokeRequest, InvokeResponse } from "@shared/ipc";
import type { CoreServices } from "../coreServices";
import { SIGN_IN_RETURN_WORDS, type SignInReturns } from "../signInReturns";

type IntegrationHandlers = {
  [C in Extract<CoreInvokeChannel, `miko:integrations:${string}`>]: (
    ...args: InvokeRequest<C>
  ) => Promise<InvokeResponse<C>> | InvokeResponse<C>;
};

/** The core dispatcher validates requests and authority before these calls. */
export function integrationHandlers(
  services: Pick<
    CoreServices,
    | "integrations"
    | "integrationInbox"
    | "onepassword"
    | "integrationDiscord"
    | "cloudSandboxes"
    | "repos"
  >,
  signInReturns: SignInReturns | undefined,
  say: (text: string) => void,
): IntegrationHandlers {
  return {
    // Integrations (docs/integrations.md): Settings and app_change alike.
    "miko:integrations:list": () => services.integrations.view(),
    "miko:integrations:add": (server, how) =>
      services.integrations.add("mcp", server, how?.signIn === true, how?.attempt, how?.app),
    "miko:integrations:discord": async (request) => {
      if (request.ask === "add")
        return services.integrations.add("discord", { token: request.token });
      if (request.ask === "token")
        await services.integrationDiscord.replaceToken(request.id, request.token);
      else await services.integrationDiscord.chooseYou(request.id, request.member);
      return { view: services.integrations.changed() };
    },
    "miko:integrations:cloud": async (request) => {
      const { cloudSandboxes: cloud, repos } = services;
      if (request.ask === "add") {
        const { ask: _ask, ...account } = request;
        return services.integrations.add("cloud-sandboxes", account);
      }
      if (request.ask === "key") await cloud.setKey(request.id, request.key);
      else if (request.ask === "limits") cloud.setLimits(request.id, request.limits);
      else if (request.ask === "first") cloud.first(request.id);
      else {
        if (request.repoIds.some((id) => repos.get(id)?.kind !== "project"))
          // i18n-exempt: only a hand-made call names no project of the list
          throw new Error("No such project.");
        cloud.allow(request.ids, request.repoIds);
      }
      return { view: services.integrations.changed() };
    },
    "miko:integrations:sign-in-again": (id) => services.integrations.signInAgain(id),
    "miko:integrations:sign-in-page": (only) => services.integrations.openSignInPage(only?.attempt),
    "miko:integrations:sign-in": async (kind, consent, target) => {
      const signedIn = await services.integrations.signIn(kind, consent, target);
      // Adding the inbox turns its rule on with it (docs/integrations.md, "The inbox").
      if (kind === "inbox") services.integrationInbox.added(say);
      return signedIn;
    },
    // What a browser on the computer the person is at brought back to a
    // sign-in waiting here (docs/view.md, "A sign-in that returns to the
    // first mate's computer").
    "miko:integrations:sign-in-return": ({ id, address }) => {
      if (!signInReturns) throw new Error(SIGN_IN_RETURN_WORDS.gone);
      return signInReturns.deliver(id, address);
    },
    "miko:integrations:sign-in-cancel": (only) => {
      services.integrations.cancelSignIn(only?.attempt);
      return services.integrations.view();
    },
    "miko:integrations:inbox-link": () => {
      services.integrationInbox.link();
      return services.integrations.changed();
    },
    "miko:integrations:configure": (id, patch) =>
      "runs" in patch
        ? services.integrations.editRuns(id, patch.runs, patch.expected)
        : services.integrations.configure(id, patch),
    "miko:integrations:rule": (id, action, allowed, expected) =>
      services.integrations.setRule(id, action, allowed, expected),
    "miko:integrations:rules": (id, choice) => services.integrations.setRules(id, choice),
    "miko:integrations:group-rule": (id, effect, allowed, expected) =>
      services.integrations.setGroupRule(id, effect, allowed, expected),
    "miko:integrations:places": () => services.integrations.places(),
    "miko:integrations:forget-place": (id, action, scope) =>
      services.integrations.forgetPlace(id, action, scope),
    "miko:integrations:remove": (id) => services.integrations.remove(id),
    "miko:integrations:check": (id) => services.integrations.check(id),
    "miko:integrations:secret": (id, slot, value) =>
      services.integrations.setSecret(id, slot, value),
    "miko:integrations:client": (kind, file, target) =>
      services.integrations.keepClient(kind, file, target),
    "miko:integrations:forget-client": (kind) => services.integrations.forgetClient(kind),
    "miko:integrations:bank:prepare": () => services.integrations.bank.prepare(),
    "miko:integrations:bank:app": (input) => services.integrations.bank.saveApp(input),
    "miko:integrations:bank:aspsps": (country) => services.integrations.bank.aspsps(country),
    "miko:integrations:bank:link-start": (input) => services.integrations.bank.linkStart(input),
    "miko:integrations:bank:link-finish": (input) => services.integrations.bank.linkFinish(input),
    "miko:integrations:bank:link-cancel": (input) => services.integrations.bank.linkCancel(input),
    "miko:integrations:clickup:connect": async ({ token }) => {
      const secret = Buffer.from(token, "utf8");
      try {
        return await services.integrations.clickup.connect(secret);
      } finally {
        secret.fill(0);
      }
    },
    "miko:integrations:eboekhouden:connect": (input) =>
      services.integrations.eboekhouden.connect(input),
    "miko:integrations:onepassword:connect": async (input) => {
      if ("desktopAccount" in input) {
        await services.onepassword.connectDesktop(input.desktopAccount);
        return services.integrations.changed();
      }
      const token = Buffer.from(input.token, "utf8");
      try {
        if (input.replace) await services.onepassword.replaceToken(token);
        else await services.onepassword.connect(token);
      } finally {
        token.fill(0);
      }
      return services.integrations.changed();
    },
    "miko:integrations:onepassword:desktop": async () => services.onepassword.desktopSupport(),
    "miko:integrations:onepassword:vaults": () => services.onepassword.listVaults(),
    "miko:integrations:onepassword:items": ({ vaultId }) => services.onepassword.listItems(vaultId),
    "miko:integrations:onepassword:fields": ({ vaultId, itemId }) =>
      services.onepassword.getItemFields(vaultId, itemId),
    "miko:integrations:onepassword:resolve": ({ reference }) =>
      services.onepassword.resolveReference(reference),
    "miko:integrations:other-account": (kind, { add }) =>
      services.integrations.answerOtherAccount(kind, add),
  };
}
