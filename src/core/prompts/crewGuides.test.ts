import { expect, it } from "vitest";
import { renderAppToolMentions } from "../axi/appToolWords";
import {
  buildCrewmateSystemPrompt,
  type CrewmateBackend,
  type CrewmateProcedureFacts,
} from "../pi/piResources";
import {
  CREW_GUIDE_NAMES,
  type CrewGuideName,
  crewGuideText,
  crewmateFoldersNote,
} from "./crewGuides";

// Intent: INF-16001's approved plan, answer `rules` ("Move them, with a guard against half
// fixes"): the rules for writing cards, recording demos, keychain work and evidence
// move to a guide a builder opens, and no setup loses one. Four rules:
// 1. A crewmate's prompt names a guide it can open, or carries that guide's whole text: never
//    both, and never neither.
// 2. A guide a crewmate opens names that task's own folders.
// 3. The pronoun, language, time and computer-name rules cover reports, replies, commits and comments too, so
//    every prompt carries them once, whichever guides it can open.
// 4. Only a builder's short prompt names the consent guide: every other carries its rules whole.

/** Words from the start, the middle and the end of each guide's rules, typed from the text. */
const RULES: Record<CrewGuideName, string[]> = {
  cards: [
    "CARD AUTHORING A decision asks each question in its finding or section",
    "opens with four headed sections in order: Why",
    "open it with your image-reading tool and look twice",
    "name it by its absolute path in your evidence folder",
  ],
  consent: [
    "Before anything sensitive or costly - the captain's sign-ins or accounts",
    "Ask each consent for the rest of this task, saying so",
    "When the captain's own words ask you to run a program",
    "Your outcome note names the steps that ran under their ask.",
  ],
  demos: [
    "H.264 MP4 (yuv420p, -movflags +faststart)",
    "once-playing GIF (-loop -1, max 10 s",
    "the captain hears a clip only by pressing Listen",
  ],
  evidence: [
    "A week after your task closes, the app removes this folder",
    "Keep one copy of each download",
    "never force-detach a volume",
  ],
  keychain: [
    "under a scratch HOME with stand-in security and codesign commands",
    "a scratch HOME alone does not isolate the keychain search list",
  ],
};

const WRITING = [
  "Say they for any person, the captain included, whose pronouns are not stated",
  "Write times on cards, replies and reports in the captain's context-named local time zone (9:05 AM), never UTC alone, and the text in their context-named language unless they ask otherwise; quotes keep theirs.",
  "Name a computer there by its own name, never this computer or here,",
  "A change story is the exception: it is read where the project lives, so it carries no clock time or time zone.",
  "Commits, pull requests, change stories, code, comments and documents keep the project's own language.",
];

const BACKENDS: (CrewmateBackend | undefined)[] = [undefined, "pi", "claude", "antigravity"];
const PROCEDURES: (CrewmateProcedureFacts | undefined)[] = [
  undefined,
  ...(["direct-pr", "queue-pr", "local-only", "none"] as const).flatMap((delivery) =>
    (["standard", "reviewed", "quick", "none"] as const).map((rigor) => ({ delivery, rigor })),
  ),
];

function promptOf(setup: {
  backend: CrewmateBackend | undefined;
  procedure: CrewmateProcedureFacts | undefined;
  cardFiles: boolean;
  runbooks?: string;
  opens: boolean;
}): string {
  return buildCrewmateSystemPrompt(
    setup.backend,
    true,
    true,
    setup.procedure,
    { workers: [], ...(setup.cardFiles ? {} : { cardFiles: false as const }) },
    true,
    true,
    setup.runbooks,
    "use",
    true,
    { name: "English (en)" },
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    setup.opens,
  );
}

it("names a guide or carries its whole text in every setup, never both and never neither", () => {
  let cases = 0;
  for (const backend of BACKENDS)
    for (const procedure of PROCEDURES)
      for (const cardFiles of [true, false])
        for (const opens of [true, false])
          for (const runbooks of [undefined, "# A runbook\n\nEnd."]) {
            cases++;
            // The served runbooks reach the prompt with their tools already named (`Runbooks.crew`).
            const prompt = promptOf({
              backend,
              procedure,
              cardFiles,
              opens,
              ...(runbooks ? { runbooks: renderAppToolMentions(runbooks) } : {}),
            });
            for (const rule of WRITING)
              expect(prompt.split(rule).length - 1, `${rule} opens=${opens}`).toBe(1);
            for (const name of CREW_GUIDE_NAMES) {
              const at = `${name} ${JSON.stringify({ backend, procedure, cardFiles, opens, runbooks: !!runbooks })}`;
              const named = prompt.includes(`infinitary-task-axi guide ${name}\``);
              const carried = RULES[name].filter((rule) => prompt.includes(rule));
              const opened = opens && name !== "consent";
              expect(named, at).toBe(opened);
              expect(carried, at).toEqual(opened ? [] : RULES[name]);
            }
          }
  // 4 runtimes, 17 procedures, and 2 each of card files, guides and runbooks.
  expect(cases).toBe(4 * 17 * 2 * 2 * 2);
});

it("answers each guide with its rules and the task's own folders", () => {
  const folders = {
    evidenceDir: "/tasks/meter/evidence",
    tempDir: "/tasks/meter/temp",
    cardBodiesDir: "/tasks/meter/card-bodies",
  };
  for (const name of CREW_GUIDE_NAMES) {
    const text = crewGuideText(name, { folders });
    for (const rule of RULES[name]) expect(text, name).toContain(rule);
    expect(text, name).not.toContain("{{tool:");
    expect(text, name).not.toContain("[your evidence folder]");
  }
  expect(crewGuideText("cards", { folders })).toContain('src="/tasks/meter/evidence/poster.png"');
  expect(crewGuideText("demos", { folders })).toContain(
    "With DIR your evidence folder's absolute path",
  );
  for (const folder of Object.values(folders))
    expect(crewGuideText("evidence", { folders })).toContain(folder);
  expect(crewmateFoldersNote(folders)).toBe(
    "Your evidence folder is /tasks/meter/evidence (create if missing).\nYour temporary folder is /tasks/meter/temp (the app creates it).\nYour card body folder is /tasks/meter/card-bodies (create it if it is missing), outside your working copy.",
  );
});

// Intent: the captain's approved short text for builders, whose plan puts "how to ask, and what a
// yes covers" and the card rules in guides: whatever the short prompt leaves out is one guide away.
it("leads a builder from its short prompt to every guide and the rules only those now hold", () => {
  const opened = new Set<CrewGuideName>();
  const read = (text: string) => {
    for (const name of CREW_GUIDE_NAMES)
      if (text.includes(`infinitary-task-axi guide ${name}\``) && !opened.has(name)) {
        opened.add(name);
        read(crewGuideText(name, { builder: true }));
      }
  };
  const prompt = promptOf({
    backend: "claude",
    procedure: { delivery: "queue-pr", rigor: "standard", builder: true },
    cardFiles: true,
    runbooks: "# A runbook\n\nEnd.",
    opens: true,
  });
  read(prompt);
  expect([...opened].sort()).toEqual(["cards", "consent", "demos", "evidence", "keychain"]);
  // Their work comes with no card to write or consent to ask, so the prompt itself names these.
  for (const words of [
    "infinitary-task-axi guide keychain`",
    "infinitary-task-axi guide evidence`",
    "never the whole disk or your home folder",
  ])
    expect(prompt).toContain(words);
  expect(prompt).toContain("# A runbook\n\nEnd.");

  const cards = crewGuideText("cards", { builder: true });
  for (const rule of [
    ...WRITING,
    "seek a way needing nothing from them",
    "Every option must be one the captain would seriously consider",
    "Never steer an unstarted builder or closed planner",
  ])
    expect(cards, rule).toContain(rule);
  expect(crewGuideText("evidence", { builder: true })).toContain(
    "never the whole disk or your home folder",
  );
});
