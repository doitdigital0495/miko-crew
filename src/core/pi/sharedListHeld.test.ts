import { settingsPlaceRefusal } from "@shared/settingsPlaces";
import { offerSharedList } from "@shared/sharedList";
import { afterEach, describe, expect, it } from "vitest";
import { offeredChanges } from "../connection/contractChanges";
import { appReadList } from "./appReads";
import { createInstallPluginTool } from "./pluginTools";

// docs/fork-brand.md, "What Miko Crew holds back": with no public list of
// shared panels and runbooks, no agent is told of one and no other device
// hears there is one.

afterEach(() => offerSharedList(false));

/** What the first mate reads and another device hears, as this home stands. */
function told() {
  const tool = createInstallPluginTool({
    isCaptainTurn: () => true,
    install: async () => "",
  });
  return {
    tool: /listed/.test(JSON.stringify([tool.description, tool.parameters])),
    read: appReadList().includes("listings"),
    place: settingsPlaceRefusal("community", "community-runbooks") === null,
    welcome: offeredChanges().includes("shared-list"),
  };
}

describe("the public list Miko Crew does not have", () => {
  it("is named to no agent and no device", () => {
    expect(told()).toEqual({ tool: false, read: false, place: false, welcome: false });
  });

  it("is refused as a place to add from", async () => {
    const asked: unknown[] = [];
    const tool = createInstallPluginTool({
      isCaptainTurn: () => true,
      install: async (request) => {
        asked.push(request);
        return "";
      },
    });
    const answer = await tool.run({ from: "listed", spec: "tokyo-clock", evidence: "add it" });
    expect(answer.text).toBe('Unknown source "listed". Use npm, git or path.');
    expect(asked).toEqual([]);
  });

  it("is named everywhere once a home has one", () => {
    offerSharedList(true);
    expect(told()).toEqual({ tool: true, read: true, place: true, welcome: true });
  });
});
