import { getToolStateChanges, toToolDeclaration } from "@earendil-works/pi-ai";
import { createReadTool } from "@earendil-works/pi-coding-agent";
import { describe, expect, it } from "vitest";

// Intent: INA-626, six writing crewmates within the latency bar. Every request
// compares each tool with what the conversation declared, so
// patches/@earendil-works__pi-ai compares the two without serializing them.
// The model must still hear of every changed definition, and of nothing else.
const read = () => createReadTool(process.cwd(), {});
// What the conversation holds: the declaration as it was read back from disk.
const declared = () => JSON.parse(JSON.stringify(toToolDeclaration(read())));
const unchanged = { toolsAdded: [], toolsRemoved: [] };

describe("the patched comparison of declared tools", () => {
  it("declares nothing for the same tool built again", () => {
    expect(getToolStateChanges([declared()], [read()])).toEqual(unchanged);
  });

  it("reads a key holding undefined as absent, as the declaration's JSON does", () => {
    const tool = read();
    const parameters = { ...tool.parameters, title: undefined };
    expect(getToolStateChanges([declared()], [{ ...tool, parameters }])).toEqual(unchanged);
  });

  it("declares a schema changed deep inside, also one changed in place", () => {
    const tool = read();
    const previous = declared();
    const parameters = structuredClone(tool.parameters);
    const current = [{ ...tool, parameters }];
    expect(getToolStateChanges([previous], current)).toEqual(unchanged);
    const { properties } = parameters as unknown as {
      properties: { path: { description: string } };
    };
    properties.path.description = "A file inside the working copy";

    const changes = getToolStateChanges([previous], current);
    expect(changes.toolsRemoved).toEqual([{ name: "read" }]);
    expect(changes.toolsAdded.map((added) => added.name)).toEqual(["read"]);
  });

  it("declares a property gone from the schema", () => {
    const previous = declared();
    delete previous.parameters.properties.limit;
    expect(getToolStateChanges([previous], [read()]).toolsRemoved).toEqual([{ name: "read" }]);
  });
});
