import type { Scenario } from "../mockProvider";
import { providerMessages } from "../providerRequest";

/**
 * A Pi crewmate that reads a review window through its shell (docs/axi-commands.md, "Reading a
 * review window"): a commission whose title carries this phrase reads the last day's tasks and
 * the captain's conversation in one `bash` call, then reports once both answers come back.
 * A command slower than the shell's limit answers `running` and holds the next command back
 * (src/core/axi/appToolCommands.ts), so the stand-in reads the kept answer with the bare
 * command and reports again when its report was held back.
 */
export const REVIEW_WINDOW_MARKER = "through the review window reads";
// No apostrophe: the report command quotes it in single quotes for the shell.
export const REVIEW_WINDOW_SUMMARY = "Read the tasks and conversation of the last day.";
export const REVIEW_WINDOW_READS =
  "infinitary-task-axi tasks --since 1; infinitary-task-axi conversation --since 1";

const run = (command: string) => ({ calls: [{ name: "bash" as const, args: { command } }] });

export const crewReviewWindow: Scenario =
  () =>
  ({ body, isFirstmate, wantsStream, anthropicMessages }) => {
    if (isFirstmate || !wantsStream || anthropicMessages) return undefined;
    if (!body.includes(REVIEW_WINDOW_MARKER)) return undefined;
    const answer = providerMessages(body).findLast((message) => message.role === "tool")?.text;
    if (answer === undefined) return run(REVIEW_WINDOW_READS);
    if (/^running: /m.test(answer) || /^code: BUSY$/m.test(answer))
      return run("infinitary-task-axi");
    if (
      !body.includes(`--summary '${REVIEW_WINDOW_SUMMARY}'`) ||
      answer.includes("so this report was not run")
    )
      return run(
        `infinitary-task-axi report --text '${REVIEW_WINDOW_SUMMARY}' --summary '${REVIEW_WINDOW_SUMMARY}'`,
      );
    return { text: "done" };
  };
