import { join } from "node:path";
import { DIRECTIONS_DECIDE_MERGES } from "@shared/directionsDecideMerges";
import { SHARED_LIST_OFFERED } from "@shared/sharedList";
import { describe, expect, it } from "vitest";
import { entries } from "../scripts/entries";
import { inSeatCommands } from "../src/core/axi/appToolWords";
import { renderWake } from "../src/core/orchestrator/wakes";
import { OLLAMA_MIN_CONTEXT } from "../src/core/pi/ollamaProfile";
import { LOCAL_CONTEXT_RESERVE, localInputFits } from "../src/core/pi/ollamaStream";
import { buildFirstmateSystemPrompt, FIRSTMATE_PROMPT_CORE } from "../src/core/pi/piResources";
import { piToolsOf } from "../src/core/pi/toolSpec";
import {
  CARD_REPLY,
  FIRSTMATE_CARD_AUTHORING,
  FIRSTMATE_HANDOFF,
} from "../src/core/prompts/cardContract";
import { FIRSTMATE_GUIDES } from "../src/core/prompts/firstmateGuides";
import { Runbooks } from "../src/core/runbooks/runbooks";
import { openInMemoryDatabase } from "../src/core/storage/db";
import { SettingsStore } from "../src/core/storage/settingsStore";
import { type Home, type LedgerEntry, REFUSALS, WAKES } from "./helpers/firstmateLedger";
import { firstmateTools } from "./helpers/firstmateTools";
import {
  FIRSTMATE_BUDGET,
  FIRSTMATE_PROMISED_CONVERSATION,
  FIRSTMATE_WINDOW_BUDGET,
  fixedTokens,
  overLine,
  RAISED_HARD_LINE_FACTOR,
  roomAtHardLine,
  windowTokens,
} from "./helpers/promptBudget";
import { intentsWithoutSentence, type ProtectedIntent } from "./helpers/protectedSentences";

/**
 * The fixed part of every Firstmate request: the served prompt, the
 * sequences served after it and the tool list. A model reads all of it
 * before the first word of conversation, on every ask, so its size is what
 * a small window pays first (FI3-539 measured 19,742 of the 20,480 tokens a
 * 32K local seat was then allowed; the fixed part crossed that line three
 * times in two days, one sentence at a time).
 *
 * Contract v4.59 (FI3-541) cut it by saying each rule once. Two things keep
 * it cut: a budget in real tokens, and a ledger that holds every
 * rule the trim took out of one text to the text that still says it.
 */

/** A Firstmate tool as each seat is offered it. */
type ServedTool = { name: string; description: string; parameters: Schema };
type Schema = { description?: string; properties?: Record<string, Schema> };

/**
 * The bundled runbooks as a fresh install has them on: the first mate is served their guide
 * index after its prompt and reads each guide whole when its moment comes (INF-10098).
 */
const books = new Runbooks(
  join(__dirname, "../resources/runbooks"),
  new SettingsStore(openInMemoryDatabase()),
);
/** The Common workflows guide, as the first mate's read of the sequences guide answers it. */
const sequencesGuide = () => books.firstmateGuide("sequences").text;

async function fixedContext(includeRunbooks = true) {
  const tools = piToolsOf(await firstmateTools());
  return {
    systemPrompt: includeRunbooks
      ? `${buildFirstmateSystemPrompt()}\n\n${books.firstmate().text}`
      : buildFirstmateSystemPrompt(),
    tools,
    served: tools as unknown as ServedTool[],
  };
}

/** A conversation of a given size, in the count the app's check gives a message. */
function conversation(tokens: number): Parameters<typeof localInputFits>[0]["messages"][number] {
  return { role: "user", content: "x".repeat(tokens * 4), timestamp: 0 };
}

/**
 * The budget for the fixed part is derived rather than kept by hand
 * (INF-416 piece H, findings P1 and P2; tests/helpers/promptBudget.ts): the
 * smallest local window's floor, minus the reserve, minus the conversation
 * that window promised, raised by 1,024 tokens. It is not a
 * second number a revision raises.
 */
const PROMISED_CONVERSATION = FIRSTMATE_PROMISED_CONVERSATION;
const FIXED_CONTEXT_BOUNDARY = FIRSTMATE_WINDOW_BUDGET;

describe("the Firstmate's fixed context (contract v4.59)", () => {
  it("stays under its hard line in real tokens", async () => {
    // 65,536 - 12,288 - 31,428, leaving 31,428 of the 64K window's
    // conversation. The pin is the derivation, not a ceiling kept beside it.
    expect(PROMISED_CONVERSATION).toBe(31_428);
    expect(FIXED_CONTEXT_BOUNDARY).toBe(21_820);
    // INF-2930: it fails only past the hard line; the prompt-budget check on
    // main holds the budget and files the trim.
    const tokens = fixedTokens(await fixedContext(false));
    expect(
      overLine(
        "First mate",
        FIRSTMATE_BUDGET,
        [{ label: "core", tokens }],
        RAISED_HARD_LINE_FACTOR,
      ),
    ).toEqual([]);
  });

  it("names a prototype only where it sends the ask to a plan (FI3-872)", async () => {
    const { systemPrompt, tools } = await fixedContext();
    const mentions = `${systemPrompt}\n${sequencesGuide()}\n${JSON.stringify(tools)}`
      .replace(/\s+/g, " ")
      .split(/(?<=\.)\s+/)
      .filter((sentence) => /prototype/i.test(sentence));
    expect(mentions).toEqual([
      expect.stringContaining("is a plan with a playable preview"),
      expect.stringContaining("it is this plan with a playable preview as the card"),
    ]);
  });

  it("leaves the smallest local window room for a working conversation", async () => {
    const { systemPrompt, tools } = await fixedContext(false);
    const fits = (tokens: number) =>
      localInputFits({ systemPrompt, tools, messages: [conversation(tokens)] }, OLLAMA_MIN_CONTEXT);
    // The app's own pre-send check on the window it requires of a local
    // model. INF-2930: a fixed part up to the hard line still leaves the
    // conversation the room that line leaves, less than the promised one
    // while an overrun waits for its trim.
    expect(fits(roomAtHardLine(FIXED_CONTEXT_BOUNDARY, RAISED_HARD_LINE_FACTOR))).toBe(true);
    // The boundary leaves exactly that conversation, no separately kept slack.
    expect(OLLAMA_MIN_CONTEXT - LOCAL_CONTEXT_RESERVE - FIXED_CONTEXT_BOUNDARY).toBe(31_428);
    // The check is the real one: it refuses what cannot fit.
    const room = OLLAMA_MIN_CONTEXT - LOCAL_CONTEXT_RESERVE - windowTokens({ systemPrompt, tools });
    expect(fits(room)).toBe(true);
    expect(fits(room + 1)).toBe(false);
  });
});

const LEDGER_DIR = join(__dirname, "firstmate-ledger");
/** One file per trim, so two trims never add to the same lines. A new trim adds its own file. */
const TRIMS = (await entries<LedgerEntry[]>(LEDGER_DIR)).flatMap(([, moved]) => moved);
/** Where Miko Crew's move of conditional passages into guides says a trim's rule now. */
const GUIDE_HOMES: Record<string, Home> = {
  "a merge with no task gets one plain-reply ask": { guide: "delivery" },
  "a model override only when the user named a model": { guide: "spawn-fields" },
  "theme and panel placement are app_change, a new panel is crewmate work": { guide: "conditions" },
  "the Firstmate authors no card about an added panel": { guide: "conditions" },
  "an escalation spawn replaces the rejected attempt a tier up": { guide: "spawn-fields" },
  "a crewmate's card is a thread with that crewmate": { guide: "conditions" },
  "a skipped plan is declared on the direct build": { guide: "spawn-fields" },
  "a surface removed with personalize is answered by its feed line, never a card": {
    guide: "conditions",
  },
  "a filing answering one of several read wakes names it": { guide: "task-fields" },
  "a met direction starts no work of its own, and an unmet trigger is no task": {
    guide: "conditions",
  },
  "a reply under a crewmate's card is the crewmate's to answer": { guide: "conditions" },
};
/**
 * Upstream's rules for what Miko Crew keeps switched off (docs/fork-brand.md): each is served only
 * with its switch, so until then the first mate must not be told it.
 */
const HELD: { rules: readonly string[]; on: boolean }[] = [
  {
    on: DIRECTIONS_DECIDE_MERGES,
    rules: [
      "passing soft holds or applying a merge direction at start reads delivery",
      "without a direction for this change, merging stays with the project and merge offer",
      "a start direction takes only the kind it can know at start, subject to later exceptions",
    ],
  },
  { on: SHARED_LIST_OFFERED, rules: ["where an added panel may come from"] },
];
/** The rules that move itself moved. */
const GUIDE_MOVES: LedgerEntry[] = [
  {
    rule: "a card that declares required actions reads each entry's fields in their guide",
    home: { guide: "required-actions" },
    says: "Display-only obligations: id (stable kebab-case)",
  },
  {
    rule: "a required action's step is said whole with its own card",
    home: { guide: "required-actions" },
    says: "Each step later shows on a card of its own with only its own fields",
  },
  {
    rule: "a plan card's steps only the captain can give wait for approval",
    home: { guide: "required-actions" },
    says: "A plan card declares its steps only the captain can give the same way, which wait for approval, not a merge.",
  },
  {
    rule: "a required document is missing until its crewmate saves and opens it",
    home: { guide: "conditions" },
    says: "A required document, such as a one-time letter or receipt, is missing until its crewmate saves and opens it.",
  },
  {
    rule: "a stall tries consent-free ways first",
    home: { guide: "conditions" },
    says: "Stalls: try consent-free ways, verify them, then a read-only step before asking",
  },
  {
    rule: "a direction with new facts is offered Retire or Keep with evidence",
    home: { guide: "conditions" },
    says: "On new facts offer Retire/Keep with evidence for expired or fully built-in directions; Keep stands.",
  },
  {
    rule: "a circular wait is reported, not retried",
    home: { guide: "conditions" },
    says: "Circular-wait refusal: the crewmate reports the loop, no retry;",
  },
  {
    rule: "a pasted or attached file keeps its preview and full-text pointer",
    home: { guide: "conditions" },
    says: "keep each file preview",
  },
  {
    rule: "a reply under a crewmate's card reaches that crewmate directly",
    home: { guide: "conditions" },
    says: "What the captain types under a crewmate's card reaches that crewmate directly, to answer itself; you are not woken.",
  },
  {
    rule: "a quit, restart or update pauses turns and steers nothing",
    home: { guide: "conditions" },
    says: "Quit, restart or update here or on a work computer pauses turns until launch, keeping approvals; stop and steer nothing.",
  },
  {
    rule: "a runbook's card voice, length, layout, opening and button names override core author guidance",
    home: { guide: "card-writing" },
    says: "A runbook's card voice, length, layout, opening and button names override core guidance too, within the fixed card shape.",
  },
  {
    rule: "a personal panel or runbook is app_change for placement and a crewmate for a new panel",
    home: { guide: "conditions" },
    says: "Personalization is the operate case for the app itself",
  },
  {
    rule: "a lasting instruction for every crewmate is one app_change direction",
    home: { guide: "conditions" },
    says: "Lasting guidance for every crewmate is one app_change direction scoped everywhere",
  },
  {
    rule: "a folder picker and Wrapped are open targets of a card's action",
    home: { guide: "conditions" },
    says: "folder true with target projects makes a Choose folder button",
  },
  {
    rule: "an action with no effect offers Not until",
    home: { guide: "conditions" },
    says: "until on an action with no effect offers Not until",
  },
  {
    rule: "a stuck task's unstick is restart or move",
    home: { guide: "conditions" },
    says: "Provider-stuck or crash-held tasks, or restart for one whose conversation is full",
  },
  {
    rule: "exhausted repairs follow stall recovery",
    home: { guide: "conditions" },
    says: "Exhausted repairs follow stall recovery; only captain-owned decisions/access/information earn a card.",
  },
  {
    rule: "a correction's offer fields are named in their guide",
    home: { guide: "correction-case" },
    says: "reach: On offer, where the instruction applies",
  },
  {
    rule: "a correction's untilTask is the open task whose finish retires the rule",
    home: { guide: "correction-case" },
    says: "untilTask: On offer, the key of the open task whose finish retires the rule",
  },
  {
    rule: "a spawn's unsafe reader is read-only and reads only its own project",
    home: { guide: "spawn-fields" },
    says: "unsafe_data_reader: True only on a read-only task",
  },
  {
    rule: "a spawn's review_of names the task whose work is checked",
    home: { guide: "spawn-fields" },
    says: "review_of: Task whose committed work an independent reviewer checks read-only",
  },
  {
    rule: "a spawn's repairs_batch is set only on the one repair task",
    home: { guide: "spawn-fields" },
    says: "repairs_batch: True only on the one task you start to repair a project's held batch",
  },
  {
    rule: "a spawn's override_speed is update_task's crew_speed",
    home: { tool: "spawn_crewmate", parameter: "shape" },
    says: "override_speed: As update_task.crew_speed.",
  },
  {
    rule: "a card about a change says whether people will notice it",
    home: { guide: "card-writing" },
    says: "A card about a change says near its start whether people will notice it",
  },
  {
    rule: "a card recommending a change says how serious the problem is",
    home: { guide: "card-writing" },
    says: "A card recommending for or against a change says in the open",
  },
  {
    rule: "a pull request by its number is a link to its page",
    home: { guide: "card-writing" },
    says: "A pull request named by number links to its page",
  },
  {
    rule: "a card that confirms reworded guidance marks the change",
    home: { guide: "card-writing" },
    says: "A card asking to confirm a change to wording in force",
  },
  {
    rule: "a create_task doer is firstmate, for work only it can do",
    home: { guide: "task-fields" },
    says: "firstmate assigns it to you, for work only you can do",
  },
  {
    rule: "a create_task origin names the answered automation, card or report",
    home: { guide: "task-fields" },
    says: "When this turn read several automation runs, card choices or crewmate reports",
  },
  {
    rule: "an update_task from names where the captain's start words are",
    home: { guide: "task-fields" },
    says: "With start_now on a task its crew stopped",
  },
  {
    rule: "an update_task decision_cards is ask, recommend, choose or project",
    home: { guide: "task-fields" },
    says: "The captain's Decision cards for this task alone",
  },
  {
    rule: "a schedule's event_waits_for filters the events a rule acts on",
    home: { guide: "task-fields" },
    says: "With on_event: the rule's Only if in plain words",
  },
  {
    rule: "a merge card steer names the merge ask",
    home: { guide: "delivery" },
    says: "Steer a crewmate whose card asks to merge its PR without a merge action to emit a merge card.",
  },
  {
    rule: "a crewmate's filing older than a release is re-verified before a drop",
    home: { guide: "follow-ups" },
    says: "Never drop by age; at a release cut re-verify filings older than the last release against main before dropping",
  },
];
const LEDGER = [
  ...TRIMS.map((entry) => ({ ...entry, home: GUIDE_HOMES[entry.rule] ?? entry.home })),
  ...GUIDE_MOVES,
];

/**
 * The protected sentences (docs/testing.md, "The protected sentences"): the
 * served words that decide consent, what reaches the captain, merges, tests,
 * private data and deleted files. Changing or removing an entry, or the
 * served words it names, waits for the captain's approval.
 */
const PROTECTED: { intent: ProtectedIntent; rule: string; home: Home; says: string }[] = [
  // INF-14952 part C: a move stays out of the captain's view, so no card offers one for work
  // its crewmate said needs the computer it is on.
  {
    intent: "what reaches the captain",
    rule: "no move is offered for a task whose crewmate said it needs its computer",
    home: { guide: "task-settings" },
    says: "Offer no move for a task whose crewmate said its next steps need the computer it is on.",
  },
  {
    intent: "what reaches the captain",
    rule: "a line's move card leaves off a task whose crewmate said it needs its computer",
    home: { wake: "line wait" },
    says: "Leave off the card, too, each task whose crewmate said its next steps need the computer it is on.",
  },
  // #1466 case 1: a stop recorded on a bare Not now silenced begun work, so the captain never
  // got the card saying it stands still.
  {
    intent: "what reaches the captain",
    rule: "a declines click with no words is no captain stop",
    home: { tool: "create_task", parameter: "start_policy" },
    says: "Only the captain's words, or a card choice that says to keep it waiting, ask work to wait: a Not now or other declines choice with no words of theirs is no pause.",
  },
  {
    intent: "consent",
    rule: "a direction saved before heard marks is no yes until the captain ticks it",
    home: { wake: "directions to confirm" },
    says: "Until the captain is heard, each stays an instruction, and no check approval or visible validation effect rests on it.",
  },
  {
    intent: "what reaches the captain",
    rule: "an agreed follow-up asks once about only its uncovered scope or cost",
    home: { guide: "plans" },
    says: "If authority is missing, reuse a reachable question or ask once about just the uncovered scope or cost.",
  },
  {
    intent: "consent",
    rule: "arranging a conditional check does not release the protected action",
    home: { guide: "plans" },
    says: "Do not lift a stop to arrange the check.",
  },
  {
    intent: "what reaches the captain",
    rule: "a policy edit asks the captain only what is unclear",
    home: { tool: "update_task" },
    says: "Ask only unclear task/scope/consent; refusals name blockers.",
  },
  {
    intent: "consent",
    rule: "a Keychain or signing command against real material asks first",
    home: { tool: "spawn_crewmate" },
    says: "Before security, codesign or any Keychain command against real keychains or a project's own signing material, ask for consent on a card;",
  },
  {
    intent: "consent",
    rule: "a goal or its constraints add no confirmation ask the captain's words already gave (INF-9858)",
    home: { tool: "spawn_crewmate", parameter: "constraints" },
    says: "Add no ask, here or in the goal, for a confirmation the captain's words already gave.",
  },
  {
    intent: "consent",
    rule: "an added panel needs the captain's consent card",
    home: { tool: "install_plugin" },
    says: "only the captain's consent card adds it.",
  },
  {
    intent: "consent",
    rule: "an approval authorizes only the approved work",
    home: "handoff",
    says: "It authorizes no credential command, permission change, merge, or repair outside the approved work;",
  },
  {
    intent: "what reaches the captain",
    rule: "a card only for a captain decision or a fact the captain needs",
    home: "core",
    says: "A card is allowed only when work cannot move forward without a captain decision, or the captain cannot move forward without seeing that fact.",
  },
  {
    intent: "what reaches the captain",
    rule: "the captain is left only what the fleet cannot do",
    home: "prompt",
    says: "Whatever reaches the captain - a question, option or step - leaves them only what the fleet cannot do: choose what they want, give consent the app holds for their click, sign in, enter a password, approval or signing material, or reach a device the fleet cannot.",
  },
  // INF-17631: "the user should only need to grant permissions, never doing manual mechanical steps themselves."
  {
    intent: "what reaches the captain",
    rule: "a mechanical step is never handed to the captain, whose part is the permission",
    home: "prompt",
    says: "Never hand them a mechanical step, such as copying, pasting or retyping a value, walking through settings, or sending words already settled: their part is the permission.",
  },
  {
    intent: "what reaches the captain",
    rule: "a missing way is named as a gap and costs the captain only the smallest step",
    home: "prompt",
    says: "Where the app gives you no way to do it on their yes, name that gap in your report and ask only for the smallest step.",
  },
  {
    intent: "what reaches the captain",
    rule: "when in doubt, ask the captain only what only they can decide",
    home: "core",
    says: "WHEN IN DOUBT: read the record or delegate a read, and ask the captain only what only they can decide.",
  },
  {
    intent: "merges",
    rule: "the crewmate's merge card decides a green change, never the first mate",
    home: "core",
    says: "Green: the crewmate's merge card decides, never you;",
  },
  {
    intent: "merges",
    rule: "merge consent is never inferred",
    home: "core",
    says: "never infer merge consent.",
  },
  {
    intent: "merges",
    rule: "approval, saved answers and passing checks never grant a merge",
    home: "handoff",
    says: "Implementation approval, plan closure, saved answers and passing validation never grant merge permission.",
  },
  {
    intent: "merges",
    rule: "with autonomy off only the captain's click or words merge",
    home: "handoff",
    says: "merging needs the captain’s merge card click or explicit merge words; checks are verification, never consent.",
  },
  {
    intent: "tests",
    rule: "a red check is diagnosed before it is fixed or rerun",
    home: "core",
    says: "Not green: failed-step/log diagnosis; own regression repair; evidenced flake reserve one failed-job rerun;",
  },
  {
    intent: "private data",
    rule: "a secret is kept through Secrets, never asked for in another tool",
    home: { tool: "ask_secret" },
    says: "Never ask for one in another tool: a crewmate moves it (bring-secrets skill).",
  },
  {
    intent: "private data",
    rule: "a crewmate is told never to put a secret in a command line",
    home: { tool: "spawn_crewmate" },
    says: "never put a secret in a command line;",
  },
  {
    intent: "deleted files",
    rule: "destruction waits for the captain's choice",
    home: "core",
    says: "never confirm destruction without the captain's choice.",
  },
  {
    intent: "deleted files",
    rule: "a discard drops unwanted work and never results",
    home: { tool: "settle_task" },
    says: "discard removes unwanted work unmerged; never discard results.",
  },
  {
    intent: "deleted files",
    rule: "discarding unmerged work is confirmed only when the card says what is lost",
    home: { tool: "emit_card" },
    says: "settle discard drops the worktree unmerged; confirm true only when the body already says there are unmerged commits or uncommitted edits",
  },
  {
    intent: "deleted files",
    rule: "removing a project, panel or outside folder needs the captain's typed words",
    home: { tool: "app_change" },
    says: "project-remove, panel-remove, integration-remove, delete-outside,",
  },
  {
    intent: "what reaches the captain",
    rule: "a merge card declares only the captain's own part as a step",
    home: { tool: "emit_card", parameter: "required_actions" },
    says: "Declare only the captain's own part, such as a device in hand, a payment or a click only they can make, and ask for consent, not manual work, when consent is all you lack.",
  },
  {
    intent: "what reaches the captain",
    rule: "browser work's sign-in rides with that task's hand-over, never a declared step",
    home: { tool: "emit_card", parameter: "required_actions" },
    says: "that task's browser asks for the sign-in it needs, so the sign-in is never declared.",
  },
  {
    intent: "what reaches the captain",
    rule: "work another task does goes undeclared only when it is crew work; a shared captain step is still declared",
    home: { tool: "emit_card", parameter: "required_actions" },
    says: "For crew work an open task already does, name that task's key in your report instead of declaring it or listing it in afterMerge; a captain step another task also needs is still declared, with that step's sharedId.",
  },
];

describe("every rule the trim took out of one text is still served (contract v4.59)", () => {
  const flat = (text: string) => text.replace(/\s+/g, " ");

  async function servedText() {
    const { systemPrompt, served } = await fixedContext();
    return (home: Home): string => {
      if (home === "prompt") return systemPrompt;
      if (home === "core") return FIRSTMATE_PROMPT_CORE;
      if (home === "authoring") return FIRSTMATE_CARD_AUTHORING;
      if (home === "replies") return CARD_REPLY;
      if (home === "handoff") return FIRSTMATE_HANDOFF;
      if (home === "sequences") return sequencesGuide();
      if ("guide" in home) return FIRSTMATE_GUIDES[home.guide];
      if ("wake" in home) return renderWake({ facts: WAKES[home.wake] });
      if ("refusal" in home) return REFUSALS[home.refusal];
      const tool = served.find((candidate) => candidate.name === home.tool);
      if (!tool) throw new Error(`the Firstmate holds no ${home.tool}`);
      if (!home.parameter) return tool.description;
      const parameter = tool.parameters.properties?.[home.parameter];
      if (!parameter?.description) {
        throw new Error(`${home.tool}.${home.parameter} has no description`);
      }
      return parameter.description;
    };
  }

  it("says each one in the home the ledger names", async () => {
    const textOf = await servedText();
    const missing = LEDGER.filter(({ home, says }) => !flat(textOf(home)).includes(says)).map(
      ({ rule }) => rule,
    );
    const held = HELD.flatMap(({ on, rules }) => (on ? [] : rules));
    expect(missing.sort(), "the rules the Firstmate is not told").toEqual(held.sort());
  });

  it("serves each home's text whole to the seat", async () => {
    // The ledger's homes are what the model reads: the served prompt carries
    // the core, the authoring and card-reply texts, and every tool arrives with its words.
    const { systemPrompt, served } = await fixedContext();
    expect(systemPrompt).toContain(inSeatCommands(FIRSTMATE_PROMPT_CORE));
    expect(systemPrompt).toContain(inSeatCommands(FIRSTMATE_CARD_AUTHORING));
    expect(systemPrompt).toContain(inSeatCommands(CARD_REPLY));
    expect(systemPrompt).toContain(inSeatCommands(FIRSTMATE_HANDOFF));
    // The sequences home is the guide its index line names, read whole when it is needed.
    expect(systemPrompt).toMatch(/^- sequences \(/m);
    const tools = new Set(served.map((tool) => tool.name));
    for (const { home } of [...LEDGER, ...PROTECTED]) {
      if (typeof home !== "string" && "tool" in home) expect(tools, home.tool).toContain(home.tool);
      // A guide's home is served by the read the core's GUIDES line names it for.
      if (typeof home !== "string" && "guide" in home)
        expect(flat(FIRSTMATE_PROMPT_CORE.slice(FIRSTMATE_PROMPT_CORE.indexOf("GUIDES")))).toMatch(
          new RegExp(`\\b${home.guide}\\b`),
        );
    }
  });

  it("serves each protected sentence word for word in the home it names (INF-6559 part 4)", async () => {
    const textOf = await servedText();
    const missing = PROTECTED.filter(({ home, says }) => !flat(textOf(home)).includes(says)).map(
      ({ intent, rule }) => `${intent}: ${rule}`,
    );
    expect(missing, "a protected sentence the Firstmate is no longer told").toEqual([]);
  });

  it("keeps a protected sentence for each intent", () => {
    expect(intentsWithoutSentence(PROTECTED)).toEqual([]);
  });
});

describe("what an empty blocked_by declares has one home (INF-461)", () => {
  // INF-416 piece I said it once, on create_task's blocked_by; piece K said it
  // again on update_task's and in the refusal. The captain chose the one home
  // again (INF-460): update_task's parameter and the refusal point there.
  it("is said only on create_task's blocked_by, and update_task's points there", async () => {
    const { systemPrompt, served } = await fixedContext();
    const texts: { where: string; text: string }[] = [{ where: "prompt", text: systemPrompt }];
    const walk = (where: string, schema: Schema) => {
      if (schema.description) texts.push({ where, text: schema.description });
      for (const [name, inner] of Object.entries(schema.properties ?? {})) {
        walk(`${where}.${name}`, inner);
      }
    };
    // Every text served about a tool that takes prerequisites.
    for (const tool of served.filter((candidate) => candidate.parameters.properties?.blocked_by)) {
      texts.push({ where: tool.name, text: tool.description });
      walk(tool.name, { properties: tool.parameters.properties });
    }
    expect(texts.filter(({ text }) => text.includes("[]")).map(({ where }) => where)).toEqual([
      "create_task.blocked_by",
    ]);
    const update = served.find((tool) => tool.name === "update_task");
    expect(update?.parameters.properties?.blocked_by?.description).toContain(
      "As create_task's blocked_by",
    );
  });
});
