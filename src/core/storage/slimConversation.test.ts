import { statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { claudeConversation, writeConversation } from "../../../tests/helpers/savedConversation";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { packConversation, readKept } from "./packedSession";
import { slimConversation } from "./slimConversation";

/**
 * The ask (INA-792): "Slim the oldest: keep all words, drop tool output and
 * pictures", and "show that the words stay byte for byte".
 */

const OUTPUT = "[Tool output removed to save disk space]";
const PICTURE = "[Picture removed to save disk space]";
const at = "2026-12-13T09:00:00.000Z";
const PIXELS = "iVBORw0KGgoAAAANSUhEUg".repeat(200);
const PRINTED = "src/core/part.ts(3,1): checked in 4 ms\n".repeat(200);
// Escapes, accents and an astral character: what a re-spelled line would change.
const SAID = 'Check "part"\t1 — café ✓ 🧪 \u2028';
const ARGS = { command: "pnpm check  --all", note: { type: "image", data: "an argument" } };

const claudeUser = (content: unknown) => ({
  type: "user",
  uuid: "u1",
  timestamp: at,
  message: { role: "user", content },
});
const claudeAssistant = (content: unknown[]) => ({
  type: "assistant",
  uuid: "a1",
  timestamp: at,
  message: { id: "msg_1", role: "assistant", content },
});
const claudeResult = (content: unknown, extra: object = {}) => ({
  ...claudeUser([{ type: "tool_result", tool_use_id: "toolu_1", content, is_error: false }]),
  uuid: "r1",
  ...extra,
});
const call = { type: "tool_use", id: "toolu_1", name: "Bash", input: ARGS };
const said = { type: "text", text: SAID };
const picture = {
  type: "image",
  source: { type: "base64", media_type: "image/png", data: PIXELS },
};

const piMessage = (message: object) => ({
  type: "message",
  id: "p1",
  parentId: "p0",
  timestamp: at,
  message,
});

/** Each line as its client writes it, beside the line that must be left. */
const LINES: [string, string][] = (
  [
    [claudeUser([said, picture]), claudeUser([said, { type: "text", text: PICTURE }])],
    [
      claudeAssistant([{ type: "thinking", thinking: PRINTED, signature: "c2ln" }, said, call]),
      claudeAssistant([said, call]),
    ],
    [
      claudeResult([{ type: "text", text: PRINTED }, picture], {
        toolUseResult: { stdout: PRINTED },
      }),
      claudeResult(OUTPUT),
    ],
    [
      piMessage({
        role: "assistant",
        content: [
          { type: "thinking", thinking: PRINTED, thinkingSignature: "c2ln" },
          said,
          { type: "toolCall", id: "call_9|fc_77", name: "bash", arguments: ARGS },
        ],
      }),
      piMessage({
        role: "assistant",
        content: [said, { type: "toolCall", id: "call_9", name: "bash", arguments: ARGS }],
      }),
    ],
    [
      piMessage({
        role: "toolResult",
        toolCallId: "call_9|fc_77",
        toolName: "bash",
        content: [{ type: "text", text: PRINTED }],
        details: { output: PRINTED },
        isError: false,
      }),
      piMessage({
        role: "toolResult",
        toolCallId: "call_9",
        toolName: "bash",
        content: [{ type: "text", text: OUTPUT }],
        isError: false,
      }),
    ],
  ] as const
).map(([before, after]) => [JSON.stringify(before), JSON.stringify(after)]);

// Not spelled as `JSON.stringify` writes it, so rewriting it would respell its words.
const RESPELLED = `{"type": "user", "message": {"role": "user", "content": "caf\\u00e9 ${"x".repeat(100)}"}}`;

describe("slimming a packed conversation", () => {
  it("keeps every word and call as written and drops output, pictures and thinking", async () => {
    const file = join(scratchDir("slim-conversation-"), "one.jsonl");
    const turns = claudeConversation("b0cd136b", 20);
    writeConversation(
      file,
      `${turns}${[...LINES.map(([before]) => before), RESPELLED].join("\n")}\n`,
    );
    await packConversation(file, () => true);
    const packed = statSync(`${file}.zst`);

    const result = await slimConversation(file, () => true);

    const lines = readKept(file).toString("utf8").split("\n");
    expect(lines.slice(-2 - LINES.length, -2)).toEqual(LINES.map(([, after]) => after));
    expect(lines.at(-2)).toBe(RESPELLED);
    // Nothing of the build's output is left, and what was said in those turns is.
    expect(lines.join("\n")).not.toContain("checked in");
    expect(lines.join("\n")).toContain("Check part 19, café ✓ ");
    expect(result?.after).toBeLessThan(packed.size);
    expect(statSync(`${file}.zst`).size).toBe(result?.after);
    expect(statSync(`${file}.zst`).mtimeMs).toBe(packed.mtimeMs);
  });

  it("leaves a conversation that is not packed as it is", async () => {
    const file = join(scratchDir("slim-conversation-"), "one.jsonl");
    const text = claudeConversation("b0cd136b", 20);
    writeConversation(file, text);
    expect(await slimConversation(file, () => true)).toBeUndefined();
    expect(readKept(file).toString("utf8")).toBe(text);
  });
});
