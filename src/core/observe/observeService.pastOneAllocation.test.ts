import { statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FIRSTMATE_SESSION_ID } from "@shared/firstmateSession";
import { afterEach, expect, it, vi } from "vitest";
import { ALLOCATION_LIMIT, limitAllocations } from "../../../tests/helpers/allocationLimit";
import { liveHeap } from "../../../tests/helpers/liveHeap";
import { longSession } from "../../../tests/helpers/longSession";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { openInMemoryDatabase } from "../storage/db";
import { SettingsStore } from "../storage/settingsStore";
import { TaskService } from "../tasks/taskService";
import { RepoRegistry } from "../workspace/repoRegistry";
import { ObserveService } from "./observeService";

afterEach(() => {
  vi.restoreAllMocks();
});

const said = (text: string) =>
  `${JSON.stringify({
    type: "assistant",
    isSidechain: false,
    sessionId: "5a1d2c3e-0f00-4bcd-8e11-2a6f0c9d7b10",
    uuid: text,
    timestamp: "2026-12-29T10:00:00.000Z",
    message: { id: text, role: "assistant", content: [{ type: "text", text }] },
  })}\n`;

// INA-729: a transcript over 2 GiB showed as missing or unreadable, since it was read in one buffer.
it("shows a conversation larger than one allocation can hold", async () => {
  const root = scratchDir("miko-crew-observe-past-allocation-");
  const file = join(root, "session.jsonl");
  const half = longSession(
    Math.ceil((ALLOCATION_LIMIT * 0.75) / Buffer.byteLength(longSession(1))),
  );
  writeFileSync(file, [said("The first words."), half, said("Halfway."), half].join(""));
  // The client is still writing the newline of the last one.
  writeFileSync(file, said("The last words.").trimEnd(), { flag: "a" });
  expect(statSync(file).size).toBeGreaterThan(ALLOCATION_LIMIT);
  const db = openInMemoryDatabase();
  const settings = new SettingsStore(db);
  settings.setFirstmateSessionFile(file);
  const service = new ObserveService({
    enabled: true,
    db,
    tasks: new TaskService({ db, strict: true }),
    settings,
    repos: new RepoRegistry(db, join(root, "fleet-unused")),
  });
  try {
    const before = await liveHeap();
    limitAllocations();
    const detail = await service.detail(FIRSTMATE_SESSION_ID);
    vi.restoreAllMocks();

    expect(detail.transcriptNote).toBeNull();
    const mine = ["The first words.", "Halfway.", "The last words."];
    expect(detail.turns.map((turn) => turn.text).filter((text) => mine.includes(text))).toEqual(
      mine,
    );
    expect(detail.turns.at(-1)?.text).toBe("The last words.");
    // The shown turns are kept, never the whole of each tool answer they show the start of.
    expect((await liveHeap()) - before).toBeLessThan(statSync(file).size / 4);
  } finally {
    db.close();
  }
});
