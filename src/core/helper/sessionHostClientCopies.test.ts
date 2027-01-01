import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { claudeConversation, writeConversation } from "../../../tests/helpers/savedConversation";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { placed, sessionHostHooks, TASK } from "../../../tests/helpers/sessionHostWorld";
import { ClientCopies } from "../tasks/clientCopies";

sessionHostHooks();

const SESSION = "5f0d7a52-9d8e-4a51-9a57-0c4a8a1f2b10";

describe("a computer that runs work, asked to clean a closed task's files", () => {
  // The ask: "On every computer, Miko Crew itself removes the agent program's
  // own copy of a closed task's conversation 7 days after the task closed".
  it("removes the client's copy it holds whole, also when the order was answered before", async () => {
    const client = scratchDir("client-folder-");
    const at = await placed({
      clientCopies: new ClientCopies({
        folders: () => [client],
        terminalFolder: client,
        log: () => {},
      }),
    });
    const project = join(client, "projects", "-work");
    const copy = join(project, `${SESSION}.jsonl`);
    const plant = () => {
      mkdirSync(project, { recursive: true });
      writeFileSync(copy, claudeConversation(SESSION, 2));
    };
    await at.order("miko:session:open", [
      { orderId: "open:1", task: TASK, stay: 1, spec: at.spec },
    ]);
    const record = join(at.dataDir, "tasks", TASK, "sessions", `${SESSION}.jsonl`);
    writeConversation(record, claudeConversation(SESSION, 2));
    plant();
    await at.order("miko:session:close", [{ orderId: "close:1", task: TASK, stay: 1 }]);
    expect(existsSync(copy)).toBe(true);

    const order = [{ orderId: `clean-files:${TASK}:1`, task: TASK, stay: 1 }];
    await at.order("miko:session:clean-files", order);
    expect(existsSync(copy)).toBe(false);
    expect(existsSync(record)).toBe(true);

    plant();
    await at.order("miko:session:clean-files", order);
    expect(existsSync(copy)).toBe(false);
  });
});
