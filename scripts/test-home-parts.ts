// Type queries rather than imports: the Android check reads this file, and nothing of the iPhone plan.
type AndroidPart = import("./android-test-plan.ts").AndroidPart;
type PhonePart = import("./phone-test-plan.ts").PhonePart;

/**
 * Marks a path the test home loads that no part owns: its own machinery, which every part's start or every request
 * runs, or what only a test no check runs asks for. The iPhone's chooser runs its short smoke part for it, as for any
 * phone input no part owns, and Android's every part, as for any path the Android check reads that no part owns.
 */
export const SHARED = "shared";

export type TestHomeRow = {
  /** Repository paths; one ending in "/" names every file under it. */
  paths: readonly string[];
  iphone: readonly PhonePart[] | typeof SHARED;
  android: readonly AndroidPart[] | typeof SHARED;
};

const TASK_UPDATES = [
  "task-updates-bottom",
  "task-updates-middle",
  "task-updates-finish",
  "task-updates-start",
  "task-updates-finish-middle",
  "task-updates-open-done",
  "task-updates-short",
  "task-updates-finish-short",
] as const satisfies readonly (PhonePart & AndroidPart)[];

// The parts whose tests run the crew cards' fixtures, or a fixture that puts every card away with them first.
const CREW_CARDS = {
  iphone: [
    "card-questions", "cards-reader", "languages", "task-files", "cards-top-bar", "cards-place", "fold", "cards-drafts",
    "cards-diagram", "cards-revised-scroll", "cards-run", "tasks-rest", "cards-swipe", "cards-copy", "cards-end",
    "cards-merge", "cards-stack", "cards-new-version",
  ],
  android: [
    "card-questions", "cards-reader", "languages", "task-files", "cards-top-bar", "cards-place", "cards-turn-place",
    "cards-edges", "cards-drafts", "cards-diagram", "cards-revised-scroll", "cards-run", "tasks-rest", "cards-copy",
    "cards-end", "cards-form", "cards-merge", "cards-stack", "cards-new-version", "card-body-read",
  ],
} as const satisfies Omit<TestHomeRow, "paths">;

const PANELS = { iphone: ["languages", "panels", "panels-files", "panels-folded", "project-filter"], android: ["languages", "panels", "panels-files", "panels-folded", "panel-card-read", "project-filter"] } as const satisfies Omit<TestHomeRow, "paths">;
const SCENE = { iphone: ["call", "cards-revise", "join-away", "join-read", "rest", "talk-compose"], android: ["call", "cards-revise", "join-away", "rest", "scene-tier", "talk-compose"] } as const satisfies Omit<TestHomeRow, "paths">;
const CARDS_FIXTURE = ["body-field", "cards-form", "cards-media", "talk-drafts"] as const satisfies readonly (PhonePart & AndroidPart)[];

/**
 * What the phone check's test home loads or copies, and the parts whose tests use each path: the iPhone's on an
 * affected phone.yml request (scripts/affected-phone.ts, through scripts/phone-part-owners.ts) and Android's on an
 * affected android.yml request (`journeyReach` in scripts/android-test-plan.ts). The test home is
 * tests/helpers/phoneHome.ts, the second computer it starts in a process of its own, and scripts/phone-test-home.ts,
 * which starts one for each Android journey. A part uses a path when its test calls a test home command the path
 * answers or seeds, or the path is a fixture such a command copies; a module only such paths load takes their parts.
 * An empty list means no test on that platform uses it. tests/phone-ci.test.ts walks what the test home loads at run
 * time, with the data files and fixtures it names, and refuses one with no row here.
 */
export const TEST_HOME_PARTS: readonly TestHomeRow[] = [
  // The control server and what answers every part's requests: ports, waits, scratch folders, request bodies and the
  // scripted phone it reads the published contract with.
  { paths: [
    "tests/helpers/phoneHome.ts",
    "tests/helpers/phoneControlBody.ts",
    "tests/helpers/claimedPort.ts",
    "tests/helpers/disposableCustody.ts",
    "tests/helpers/dnsSdStandIn.ts",
    "tests/helpers/scriptedClient.ts",
    "tests/helpers/budgets.ts",
    "tests/helpers/loadClock.ts",
    "tests/helpers/scratchDirs.ts",
    "tests/helpers/runScratchFolders.ts",
    "tests/helpers/removeFolder.ts",
    "scripts/migration-list.ts",
    "scripts/moduleRunner.ts",
    "tests/helpers/phoneHomeEnv.ts",
    "tests/helpers/phoneHomeUpdate.ts",
  ], iphone: SHARED, android: SHARED },
  // The model stand-in every crewmate and first mate turn of the test home runs on, and what it loads.
  { paths: [
    "tests/e2e/mockProvider.ts",
    "tests/e2e/mockModels.ts",
    "tests/e2e/crewScripts.ts",
    "tests/e2e/providerRequest.ts",
    "tests/e2e/browserScript.ts",
    "tests/e2e/mockCardFields.ts",
    "tests/e2e/scriptedView.ts",
    "tests/e2e/servedCalls.ts",
    "tests/helpers/scriptedCalls.ts",
    "tests/helpers/contextReader.ts",
    "tests/e2e/starters.ts",
    "tests/e2e/apiWriteCases.ts",
    "tests/e2e/githubStub.ts",
    "tests/e2e/githubStubAutoMerge.ts",
    "tests/e2e/githubStubFiles.ts",
    "tests/e2e/githubStubLimits.ts",
    "tests/e2e/githubStubReads.ts",
    "tests/e2e/githubStubRuns.ts",
    "tests/e2e/githubStubTypes.ts",
    "tests/e2e/savedData.ts",
    "tests/helpers/anthropicDialect.ts",
    "tests/helpers/completionCard.ts",
    "tests/fixtures/forge/measurement.zip",
  ], iphone: SHARED, android: SHARED },
  // Built on every start, and no part's test calls its command.
  { paths: ["tests/helpers/phoneBackgroundWaits.ts"], iphone: SHARED, android: SHARED },
  // The device gates never run the local test home (INF-827); every Android journey starts its own through it.
  { paths: ["scripts/phone-test-home.ts"], iphone: [], android: SHARED },
  // The removal the join-away part and the app-hosted tests start from, and the weak-link part's removal check (INF-6476).
  { paths: ["tests/helpers/phoneRemove.ts"], iphone: ["join-away", "rest", "weak-link"], android: ["join-away", "weak-link"] },
  { paths: ["tests/helpers/phoneAskedCards.ts"], iphone: ["cards-stack"], android: ["cards-stack"] },
  { paths: ["tests/helpers/phoneBigHome.ts"], iphone: ["big-home"], android: ["big-home"] },
  { paths: ["tests/helpers/phoneNotesFixture.ts"], iphone: ["cards-notes"], android: ["cards-notes"] },
  { paths: ["tests/helpers/phoneHomeControls.ts"], iphone: SHARED, android: SHARED },
  { paths: ["tests/e2e/scenarios/callFinished.ts"], iphone: ["call"], android: ["call"] },
  { paths: ["tests/helpers/phoneCardFiles.ts"], iphone: ["cards-files", "task-files", "cards-merge", "panels", "rest", "talk-compose"], android: ["cards-files", "cards-merge", "panels"] },
  { paths: ["tests/helpers/phoneCardReads.ts", "tests/helpers/sqlProcessBundle.ts"], iphone: ["cards-reads"], android: ["cards-reads"] },
  { paths: ["tests/helpers/phoneCarried.ts"], iphone: ["cards-carried"], android: ["cards-carried"] },
  // The catch-up check's board and away traffic (PhoneCatchUpTests, in the rest part); the weak-link part cleans up after it.
  { paths: ["tests/helpers/phoneCatchUp.ts"], iphone: ["rest", "weak-link"], android: ["weak-link"] },
  // The crew cards' fixtures, and the revising card they answer, which no test raises now.
  { paths: ["tests/helpers/phoneCrewCards.ts", "tests/helpers/phoneRevisingCard.ts", "tests/helpers/authorStory.ts", "tests/e2e/demoFixtures.ts", "tests/helpers/gifFixture.ts", "tests/fixtures/demo/moving-box.gif"], ...CREW_CARDS },
  // The Google sign-in stand-in, and the MCP stand-ins it serves, one of which also asks the crew cards' Google question.
  { paths: [
    "tests/helpers/phoneGoogle.ts",
    "tests/helpers/googleStandIn.ts",
    "tests/helpers/calendarStandIn.ts",
    "tests/helpers/docsSheetsMcpStandIn.ts",
    "tests/helpers/driveMcpStandIn.ts",
  ], iphone: ["google"], android: ["google"] },
  { paths: ["tests/helpers/googleMcpStandIn.ts"], iphone: [...CREW_CARDS.iphone, "google"], android: [...CREW_CARDS.android, "google"] },
  // The App Store pictures' launch world, which only the store test asks for: scripts/app-store-pictures.ts runs that
  // test on a person's Mac and no check does, so the iPhone's check starts a test home that builds it, and no Android
  // test asks for it.
  { paths: [
    "tests/helpers/phoneLaunchWorld.ts",
    "tests/helpers/launchMap.ts",
    "tests/helpers/launchOrderPage.ts",
    "tests/helpers/launchWords.ts",
    "tests/helpers/launchWords/",
    "tests/fixtures/app-store/launch/",
  ], iphone: SHARED, android: [] },
  { paths: ["tests/helpers/phoneMoveCard.ts"], iphone: ["languages"], android: ["languages"] },
  { paths: ["tests/helpers/phoneMoveReach.ts"], iphone: ["move-reach"], android: ["move-reach"] },
  { paths: ["tests/helpers/phoneNewCards.ts"], iphone: ["cards-stack", "cards-new"], android: ["cards-stack", "cards-new", "keys"] },
  // The panel controls and the frame library they build each panel's page with.
  { paths: [
    "tests/helpers/phonePanels.ts",
    "scripts/frame-lib.ts",
    "scripts/ascii-source.ts",
    "scripts/bundle-catalog-fence.ts",
    "scripts/github-errors.ts",
  ], ...PANELS },
  // Phone generators the frame library loads: Android's check reads them for every part already.
  { paths: ["scripts/generate-messages.ts", "scripts/phone-android.ts"], iphone: PANELS.iphone, android: SHARED },
  // The fixture panels the panel controls copy: panels seeds every phone-panels fixture and the runbook's reading
  // list, project-filter the tally and the reading list, and panels-files the reports panel.
  { paths: ["tests/fixtures/phone-panels/"], iphone: ["panels"], android: ["panels"] },
  { paths: ["tests/fixtures/phone-panels/phone-tally/", "tests/fixtures/panel-cards/reading-list/"], iphone: ["panels", "project-filter"], android: ["panels", "project-filter"] },
  // The stand-in panels whose headers the phone shows collapsed (INF-19387).
  { paths: ["tests/fixtures/phone-panels/phone-survey/", "tests/fixtures/phone-panels/phone-runners/"], iphone: ["panels", "panels-folded"], android: ["panels", "panels-folded"] },
  { paths: ["tests/fixtures/panel-files/reports/"], iphone: ["panels-files"], android: ["panels-files"] },
  { paths: ["tests/helpers/phoneProjectFilter.ts"], iphone: ["project-filter", "project-filter-cards", "cards-end"], android: ["project-filter", "project-filter-cards", "cards-end"] },
  { paths: ["tests/helpers/phonePushRelay.ts"], iphone: ["push", "homes"], android: ["push", "push-doze"] },
  // The recordings a journey starts just before the motion it keeps.
  { paths: ["tests/helpers/phoneRecordings.ts"], iphone: ["cards-form", "cards-media", "join-activity", "rest"], android: [] },
  // INF-6865 and INF-18817: the part's long card, and its approval card a waiting call joins while it is read.
  { paths: ["tests/helpers/phoneRevisedCard.ts", "tests/helpers/phoneApprovalCard.ts", "tests/e2e/scenarios/clubDesk.ts"],
    iphone: ["cards-revised-scroll"], android: ["cards-revised-scroll"] },
  { paths: ["tests/helpers/phoneDraftCard.ts"], iphone: ["cards-drafts"], android: ["cards-drafts"] },
  { paths: ["tests/helpers/phoneEndedCards.ts"], iphone: ["cards-stack"], android: ["cards-stack"] },
  { paths: ["tests/helpers/phoneNewVersion.ts"], iphone: ["cards-new-version"], android: ["cards-new-version"] },
  // A card's camera and microphone, and the page that asks for them.
  { paths: ["tests/helpers/phoneCapture.ts", "tests/helpers/simulatorMicrophone.ts", "tests/e2e/virtualMac.ts"],
    iphone: ["cards-capture"], android: ["cards-capture"] },
  // The task browser's Google Chrome, local site and scripted crewmate, and the older home three parts ask for.
  { paths: ["tests/helpers/phoneBrowser.ts", "tests/helpers/axiProcessBuild.ts"], iphone: ["browser", "cards-carried", "settings-items"], android: ["browser", "cards-carried", "settings-items"] },
  // The talk parts' task and its tags, and the Backlog row for a long press and a swipe.
  { paths: ["tests/helpers/phoneRowMoves.ts", "tests/helpers/earlierWork.ts", "tests/e2e/scenarios/interruptFirstmate.ts"], iphone: ["fold", "rest", "talk-compose", "talk-drafts", "talk-tasks"],
    android: ["card-questions", "cards-files", "panels", "panels-files", "sent-rows", "shortcuts", "talk-compose", "talk-drafts", "talk-tasks", "task-files"] },
  { paths: ["tests/helpers/phoneRunCard.ts"], iphone: ["cards-run"], android: ["cards-run"] },
  // The native scene's readings, and the delivery facts it seeds beside the panel controls.
  { paths: ["tests/helpers/phoneScene.ts"], ...SCENE },
  { paths: ["tests/helpers/taskDelivery.ts"], iphone: [...SCENE.iphone, ...PANELS.iphone], android: [...SCENE.android, ...PANELS.android] },
  { paths: ["tests/helpers/phoneSceneDrift.ts"], iphone: ["scene-drift"], android: ["scene-drift", "scene-tier"] },
  // The second computer, which the test home starts in a process of its own.
  { paths: ["tests/helpers/phoneSecondHome.ts", "tests/helpers/phoneSecondHomeProcess.ts"], iphone: ["homes"], android: ["homes"] },
  { paths: ["tests/helpers/phoneSecretAsk.ts"], iphone: ["cards-secret"], android: ["cards-secret"] },
  // Android checks Secrets approvals in a part of its own; the iPhone in its rest part.
  { paths: ["tests/helpers/phoneSecretBrings.ts"], iphone: ["cards-secret-bring", "rest"], android: ["cards-secret-bring", "secrets-approvals"] },
  { paths: ["tests/helpers/phoneSecretUses.ts", "tests/helpers/phoneSecretsElsewhere.ts"], iphone: ["rest"], android: ["secrets-approvals"] },
  { paths: ["tests/helpers/phoneSentRows.ts"], iphone: ["cards-files", "sent-rows"], android: ["sent-rows"] },
  // The Settings pages' accounts, rules and usage, and the appearance commands beside them: the panels part turns the
  // music on, and the join-read part saves and removes an own theme (INF-7024).
  { paths: [
    "tests/helpers/phoneSettings.ts",
    "tests/e2e/accountFixtures.ts",
    "tests/e2e/projectSeed.ts",
    "tests/e2e/quotaFixtures.ts",
    "tests/e2e/homeFixtures.ts",
    "tests/helpers/findableListings.ts",
    "tests/e2e/listedItems.ts",
    "tests/fixtures/personal-skills/tokyo-clock/",
    "tests/fixtures/panel-pictures/",
  ], iphone: ["settings-pages", "settings-items", "panels", "panels-files", "join-read", "homes", "cards-new-version"], android: ["settings-pages", "settings-items", "homes", "panels", "cards-new-version"] },
  { paths: ["tests/helpers/phoneSsh.ts", "tests/helpers/sshServer.ts"], iphone: ["address"], android: ["address", "address-android-10"] },
  { paths: ["tests/helpers/phoneSwipeFixture.ts"], iphone: ["cards-swipe"], android: ["cards-swipe"] },
  { paths: ["tests/helpers/phoneTakeOver.ts"], iphone: ["take-over"], android: ["take-over"] },
  // The talk parts' writes, which the test home records on every request (`TALK_WRITES`) and the talk parts read back,
  // as the project filter's sent message and the merge card's question runs do.
  { paths: ["tests/helpers/phoneTalk.ts"],
    iphone: ["cards-merge", "cards-run", "cards-secret", "fold", "homes", "move-reach", "project-filter", "push", "rest", "sent-rows",
      "talk-compose", "talk-drafts", "talk-tasks"],
    android: ["card-questions", "cards-files", "panels", "panels-files", "project-filter", "rest", "sent-rows", "shortcuts", "talk-compose", "talk-drafts", "talk-tasks", "task-files"] },
  { paths: ["tests/helpers/phoneTaskFixtures.ts"], iphone: TASK_UPDATES, android: TASK_UPDATES },
  // A task record's files: its clips and sound.
  { paths: [
    "tests/helpers/phoneTaskFiles.ts",
    "tests/helpers/mp4Fixture.ts",
    "tests/fixtures/demo/moving-box-sound.mp4",
    "tests/fixtures/sound/tone.m4a",
  ], iphone: ["task-files"], android: ["task-files"] },
  // The cards fixture's clip and sound; the clip is a task record's file too.
  { paths: ["tests/fixtures/sound/tone.wav"], iphone: CARDS_FIXTURE, android: CARDS_FIXTURE },
  { paths: ["tests/fixtures/demo/moving-box.mp4", "tests/e2e/pictureFixtures.ts"], iphone: [...CARDS_FIXTURE, "task-files"], android: [...CARDS_FIXTURE, "task-files"] },
  { paths: ["tests/helpers/phoneTasksRest.ts"], iphone: ["tasks-rest"], android: ["tasks-rest"] },
  { paths: ["tests/helpers/replyReading.ts"], iphone: ["cards-media", "talk-compose"], android: ["cards-media", "talk-compose"] },
  { paths: ["tests/helpers/architectureMap.ts", "tests/helpers/architectureMap.json"], iphone: ["cards-diagram"], android: ["cards-diagram"] },
  // The choice card of the cards fixture: its stall, its relayed media and the library card it adds.
  { paths: [
    "tests/helpers/phoneChoiceCard.ts",
    "tests/helpers/cardLibraryFixture.ts",
    "tests/e2e/scenarios/cardWebRtc.ts",
    "tests/e2e/stunStandIn.ts",
  ], iphone: CARDS_FIXTURE, android: CARDS_FIXTURE },
  // A call with the first mate: the stand-in voice the test home opens for it.
  { paths: ["tests/helpers/phoneCall.ts", "tests/helpers/liveVoiceHome.ts", "tests/helpers/planCard.ts"], iphone: ["call", "cards-capture"], android: ["call", "cards-capture"] },
  { paths: ["tests/helpers/phoneCompareCard.ts"], iphone: ["cards-diagram"], android: ["cards-diagram"] },
  // The cards whose font arrives late, and the font.
  { paths: ["tests/helpers/phoneLateFontCards.ts", "tests/helpers/fontFixture.ts", "tests/fixtures/fonts/fredoka-latin.woff2"],
    iphone: ["cards-swipe", "cards-new"], android: ["cards-swipe", "cards-new", "cards-form"] },
  // The heavy cards and the full list, which the iPhone's fold part asks for, and Android's weak-link part for the heavy ones.
  { paths: ["tests/helpers/phoneHeavyCards.ts", "tests/helpers/phoneFullList.ts"], iphone: ["fold"], android: ["weak-link"] },
  // The card to share, and the person who votes on its link at the stand-in share page.
  { paths: ["tests/helpers/phoneShareCard.ts", "tests/helpers/shareViewer.ts", "tests/helpers/openedPreview.ts", "tests/share-page/standIn.ts", "tests/fixtures/pictures/link-preview.jpg"],
    iphone: ["cards-share"], android: ["cards-share"] },
  // The notes tool the secret uses publish.
  { paths: ["tests/helpers/mcpStandIn.ts"], iphone: ["rest"], android: ["secrets-approvals"] },
];

const names = (path: string, owned: string) => owned.endsWith("/") ? path.startsWith(owned) : path === owned;

/**
 * The parts on one platform whose tests use a path the test home loads or copies: every row naming it counts, and any
 * that shares it makes it `SHARED`. Undefined for a path no row names.
 */
export function testHomeParts(path: string, platform: "iphone" | "android"): readonly string[] | typeof SHARED | undefined {
  const rows = TEST_HOME_PARTS.filter((row) => row.paths.some((owned) => names(path, owned)));
  if (rows.length === 0) return undefined;
  if (rows.some((row) => row[platform] === SHARED)) return SHARED;
  return [...new Set(rows.flatMap((row) => row[platform] as readonly string[]))];
}
