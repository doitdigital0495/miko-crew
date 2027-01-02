import { describe, expect, it } from "vitest";
import { diffOf } from "./crewTranscript";

describe("a diff drawn from an edit's own arguments", () => {
  it("keeps two lines of what it kept around what it took out and put in", () => {
    const before = ["a", "b", "c", "old", "d", "e", "f"].join("\n");
    const after = ["a", "b", "c", "new one", "new two", "d", "e", "f"].join("\n");
    expect(diffOf("Edit", { file_path: "x", old_string: before, new_string: after })).toEqual({
      added: 2,
      removed: 1,
      more: 0,
      lines: [
        { kind: "context", text: "b" },
        { kind: "context", text: "c" },
        { kind: "removed", text: "old" },
        { kind: "added", text: "new one" },
        { kind: "added", text: "new two" },
        { kind: "context", text: "d" },
        { kind: "context", text: "e" },
      ],
    });
  });

  it("reads several edits as hunks apart, a Pi edit's own words, and a new file as its lines", () => {
    const multi = diffOf("MultiEdit", {
      file_path: "x",
      edits: [
        { old_string: "one", new_string: "1" },
        { old_string: "two", new_string: "2" },
      ],
    });
    expect(multi?.lines.map((line) => line.kind)).toEqual([
      "removed",
      "added",
      "gap",
      "removed",
      "added",
    ]);
    expect(diffOf("edit", { path: "x", edits: [{ oldText: "a", newText: "b" }] })).toMatchObject({
      added: 1,
      removed: 1,
    });
    expect(diffOf("Write", { file_path: "x", content: "line 1\nline 2\n" })).toMatchObject({
      added: 2,
      removed: 0,
    });
    expect(diffOf("Read", { file_path: "x" })).toBeUndefined();
  });

  it("bounds a long one and counts what it left out", () => {
    const content = Array.from({ length: 100 }, (_, index) => `line ${index}`).join("\n");
    const diff = diffOf("Write", { file_path: "x", content });
    expect(diff?.lines).toHaveLength(80);
    expect(diff?.more).toBe(20);
    expect(diff?.added).toBe(100);
  });
});
