import * as m from "@shared/i18n/messages.generated";
import type { FrameBridgeApi } from "@shared/plugins/bridge";
import { buildPanelDocument } from "@shared/plugins/frameDocument";
import { afterEach, expect, test, vi } from "vitest";
import { startPanel } from "../../src/renderer/src/frameRealm/runtime";

/**
 * "panels dont work on my android app": a phone or a window of an older
 * version writes the panel's document and installs the bridge in the names it
 * had, and runs the computer's newer panel library in it (`@shared/codeNames`,
 * docs/ui-plugins.md, "The frame realm"). The panel draws there too, and a
 * page that cannot start says so.
 */

/** The names the bridge script of each version installs on the page. */
const PEERS = [
  { version: "Firstmate 3000", document: "fm", bridges: ["fm"] },
  { version: "Infinitary", document: "inf", bridges: ["fm", "inf"] },
  { version: "Miko Crew", document: "miko", bridges: ["fm", "inf", "miko"] },
] as const;

/** The document as a version that spelled its code names `spelling` wrote it. */
function panelDocument(spelling: string): Document {
  const html = buildPanelDocument({
    csp: "default-src 'none'",
    theme: "dark",
    title: "Subscription usage",
    style: "",
    importMap: "{}",
    config: {
      id: "weekly-model-usage",
      reads: ["quota.snapshot"],
      sql: ["v_usage_v1"],
      module: "app-frame://panel-1/panel.mjs",
    },
    bootIntegrity: "sha256-boot",
  });
  return new DOMParser().parseFromString(
    html.replaceAll("miko-panel-", `${spelling}-panel-`),
    "text/html",
  );
}

function bridge(): FrameBridgeApi {
  return {
    theme: "dark",
    state: {},
    onTheme: () => () => {},
    onState: () => () => {},
    onStore: () => () => {},
    subscribe: () => ({ ready: Promise.resolve(), unsubscribe: async () => {} }),
    action: async () => {},
  } as unknown as FrameBridgeApi;
}

/** Puts one bridge on the page under each of these names, and under no other. */
function install(names: readonly string[]): void {
  const api = bridge();
  for (const name of ["fm", "inf", "miko"])
    vi.stubGlobal(name, names.includes(name) ? api : undefined);
}

const load = async () => ({ default: () => <p>Seats used: 3</p> });

afterEach(() => vi.unstubAllGlobals());

test.each(PEERS)("a panel draws in the document $version writes", async (peer) => {
  install(peer.bridges);
  const doc = panelDocument(peer.document);
  await startPanel(doc, undefined, load);
  await expect.poll(() => doc.body.textContent?.trim()).toBe("Seats used: 3");
});

test.each([
  { missing: "the bridge", bridges: [], document: "miko" },
  { missing: "the root", bridges: ["miko"], document: "unknown" },
])("a page without $missing says the panel stopped", async (page) => {
  install(page.bridges);
  const doc = panelDocument(page.document);
  await startPanel(doc, undefined, load);
  expect(doc.body.textContent?.trim()).toBe(m.panelStoppedLine());
});
