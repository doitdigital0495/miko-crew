import { browserShellMessages } from "../browserScript";
import type { Scenario } from "../mockProvider";
import { providerMessages } from "../providerRequest";

/**
 * A Pi crewmate that reads a review window through its shell (docs/axi-commands.md, "Reading a
 * review window"): a commission whose title carries this phrase reads the last day's tasks and
 * the captain's conversation in one `bash` call, then reports once both answers come back.
 * A command past the shell's limit answers with its job's receipt, `running` or `BUSY`, and
 * the last two hold the next command back (src/core/axi/appToolCommands.ts): the stand-in
 * waits for the job's wake, reads a kept answer with the bare command and reports until the
 * app answers that it has the report.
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
    const { readings, pending } = browserShellMessages(providerMessages(body));
    // Words now would be one more report on the task; the job's exit wake is the next turn.
    if (pending) return { text: "" };
    const answers = readings.filter((message) => message.role === "tool").map(({ text }) => text);
    const last = answers.at(-1);
    if (last === undefined) return run(REVIEW_WINDOW_READS);
    // The app's receipt for a report it took (src/core/orchestrator/reportIntake.ts).
    if (answers.some((answer) => answer.includes("Reported."))) return { text: "done" };
    if (/^running: |^code: BUSY$/m.test(last)) return run("infinitary-task-axi");
    return run(
      `infinitary-task-axi report --text '${REVIEW_WINDOW_SUMMARY}' --summary '${REVIEW_WINDOW_SUMMARY}'`,
    );
  };
