import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const at = (turn: number) => new Date(Date.UTC(2026, 11, 13, 9, 0, turn)).toISOString();

/** A tool's output as a build prints it: lines that repeat a shape and never each other. */
function output(turn: number): string {
  return Array.from(
    { length: 400 },
    (_, line) =>
      `src/core/part${(turn * 31 + line * 7) % 997}.ts(${line},${turn}): checked in ${(turn * line) % 89} ms`,
  ).join("\n");
}

/** A Claude client's transcript of `turns` turns, as its app's copy holds it: about 23 KB each. */
export function claudeConversation(sessionId: string, turns: number, said = ""): string {
  const lines: unknown[] = [];
  for (let turn = 0; turn < turns; turn += 1) {
    const base = { sessionId, timestamp: at(turn), isSidechain: false };
    lines.push(
      {
        ...base,
        type: "user",
        uuid: `u-${turn}`,
        message: { role: "user", content: `Check part ${turn}, café ✓ ${said}` },
      },
      {
        ...base,
        type: "assistant",
        uuid: `a-${turn}`,
        parentUuid: `u-${turn}`,
        message: {
          id: `msg_${turn}`,
          role: "assistant",
          model: "claude-opus-5-6",
          content: [
            { type: "text", text: `I check part ${turn}.` },
            {
              type: "tool_use",
              id: `toolu_${turn}`,
              name: "Bash",
              input: { command: "pnpm check" },
            },
          ],
          usage: { input_tokens: 12, output_tokens: 40 },
        },
      },
      {
        ...base,
        type: "user",
        uuid: `r-${turn}`,
        parentUuid: `a-${turn}`,
        message: {
          role: "user",
          content: [{ type: "tool_result", tool_use_id: `toolu_${turn}`, content: output(turn) }],
        },
      },
    );
  }
  return `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`;
}

/** A Pi session of `turns` turns, as Pi writes it. */
export function piConversation(sessionId: string, turns: number): string {
  const lines: unknown[] = [
    { type: "session", version: 3, id: sessionId, timestamp: at(0), cwd: "/work/shop" },
  ];
  for (let turn = 0; turn < turns; turn += 1)
    lines.push(
      {
        type: "message",
        id: `u${turn}`,
        timestamp: at(turn),
        message: { role: "user", content: [{ type: "text", text: `Check part ${turn}` }] },
      },
      {
        type: "message",
        id: `r${turn}`,
        parentId: `u${turn}`,
        timestamp: at(turn),
        message: { role: "toolResult", content: [{ type: "text", text: output(turn) }] },
      },
    );
  return `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`;
}

export function writeConversation(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text, { mode: 0o600 });
}
