import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PHONE_WORDS_FIXTURE } from "./generate-messages.ts";
import { PHONE_PARTS } from "./phone-test-plan.ts";
import { SHARED, TEST_HOME_PARTS } from "./test-home-parts.ts";

// The approved phone-check cuts: explicit ownership for production files; new files
// must acquire owners rather than silently dropping out of branch coverage.
const ALL = PHONE_PARTS.map(({ name }) => name);
const family = (name: string) => ALL.filter((part) => part.split("-")[0] === name);
// The parts whose journeys open Settings and read what it draws (scripts/phone-owner-witnesses.ts finds the rest of a
// page's readers); Settings opens on a press, so its sheet is no part's launch path.
const SETTINGS = [
  "join-read", "join-activity", "join-away", "talk-drafts", "cards-swipe", "google", "settings-pages",
  "settings-community", "settings-items", "languages", "sample", "panels", "fold", "take-over", "move-reach", "push", "homes", "tailscale", "talk-compose", "rest", "big-home",
  "cards-capture",
];
const GROUPS: { parts: readonly string[]; files: readonly string[] }[] = [
  // The launch path: what every part builds, signs, starts and draws from launch through joining to Home's first card,
  // and the session it reads through. A file whose code runs only after a press, or only in one feature, names the
  // parts that drive it instead, and a break a part at distance 2 misses surfaces at the phone release's whole run.
  { parts: ALL, files: [
    "ios/MikoCrew/MikoCrew.xcodeproj/project.pbxproj",
    "ios/MikoCrew/MikoCrew.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/Package.resolved",
    "ios/MikoCrew/MikoCrew.xcodeproj/xcshareddata/xcschemes/MikoCrew.xcscheme",
    "ios/MikoCrew/MikoCrewApp/Assets.xcassets/Contents.json",
    "ios/MikoCrew/MikoCrewApp/Assets.xcassets/LaunchBackground.colorset/Contents.json",
    "ios/MikoCrew/MikoCrewApp/Fonts/JetBrainsMono.ttf",
    "ios/MikoCrew/MikoCrewApp/Fonts/SpaceGrotesk.ttf",
    "ios/MikoCrew/MikoCrewApp/MikoCrewApp.swift",
    "ios/MikoCrew/MikoCrewApp/MessageComposer.swift",
    // What every part's message box, card field and steer box takes from the photo picker, and the photos waiting in it.
    "ios/MikoCrew/MikoCrewApp/PhonePhotoPicking.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneWaitingPhotos.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhonePictureBudget.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneConversationSheet.swift",
    // What every part's strip and Conversation draw a round from, a call's turn or not (ReadOnlySession.swift).
    "ios/MikoCrew/MikoCrewApp/PhoneCallTurnViews.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneCallTurns.swift",
    // The rows under the captain's words in the conversation every part's strip opens, and on its cards.
    "ios/MikoCrew/MikoCrewApp/PhoneSentRows.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneSent.swift",
    // The conversation's rounds every part's strip reads (ReadOnlySession.swift).
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneConversation.swift",
    // Which newest message the revert icon and Edit may name on every part's strip (MessageComposer.swift).
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneTakeBack.swift",
    // Interrupt in every part's message box, and the turn it names (MessageComposer.swift).
    "ios/MikoCrew/MikoCrewApp/PhoneInterrupt.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneFirstmateTurn.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/CLibtailscale/include/tailscale.h",
    "ios/MikoCrew/MikoCrewKit/Sources/CLibtailscale/shim.c",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneTailscale.swift",
    // What the phone tells its computer of its Tailscale, which every part's welcome starts.
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneTailscaleReport.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/ReadOnlySession+Dial.swift",
    "ios/MikoCrew/MikoCrewApp/LibtailscaleBackend.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneAppearance.swift",
    // INF-6888's part 3: the chosen color theme every part's window carries.
    "ios/MikoCrew/MikoCrewApp/PhoneColorTheme.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneColorThemes.generated.swift",
    // The person's own themes the computer sends, kept for Yours, and the rule cards and panels draw them with.
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneOwnThemes.swift",
    "ios/MikoCrew/CardRuntime/themeRule.ts",
    "ios/MikoCrew/MikoCrewApp/PhoneCardBodies.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneCardRow.swift",
    // INF-5408: how far and after what rest a finger went on the card row and the deck (PhoneCardRow.swift).
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneTouchTrail.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneCardDeck.swift",
    // The Maximize card control in every card head beside a side panel (PhoneCardHead.swift).
    "ios/MikoCrew/MikoCrewApp/PhoneCardSize.swift",
    // Report in every card head and on every part's strip reply, its sheet, and what it asks the computer through the
    // session (PhoneCardHead.swift, MessageComposer.swift).
    "ios/MikoCrew/MikoCrewApp/PhoneReportSheet.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneReport.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneCardWords.generated.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneCards.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneCardPane.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneCardHead.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneCardDesk.swift",
    // The timed run's readings, which only its own switch starts (MikoCrewApp.swift).
    "ios/MikoCrew/MikoCrewApp/PhoneHoldProbe.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneCardSignals.swift",
    // The stage pager's count menu and page chords on Home's first card (PhoneCards.swift).
    "ios/MikoCrew/MikoCrewApp/PhonePagerControls.swift",
    // The model menu on a card's review buttons, which every card's foot draws (PhoneCardFoot.swift) and every card's
    // draft keeps (PhoneCardDrafts.swift).
    "ios/MikoCrew/MikoCrewApp/PhoneReviewSplit.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneReviewModels.swift",
    // Whose pull request a card is about, on the head's first line under the bar, and the question before Review
    // carefully on it (PhoneCardParts.swift, PhoneCardFoot.swift).
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneTheirs.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneStageGreeting.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneCardFoot.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneCardSections.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneCardActions.swift",
    // A bring card's tick rows sit on every card's face beside its buttons (PhoneCardFoot.swift).
    "ios/MikoCrew/MikoCrewApp/PhoneCardBring.swift",
    // Share new version sits on every card's face beside its buttons too (PhoneCardFoot.swift).
    "ios/MikoCrew/MikoCrewApp/PhoneCardNewVersions.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneNewVersion.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneFont.swift",
    // The computer's own update under every part's message box and in Settings (MessageComposer.swift).
    "ios/MikoCrew/MikoCrewApp/PhoneHomeUpdateViews.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneModel.swift",
    // INF-5265: the kept computers every part's model restores.
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneKeptMacs.swift",
    // Home's pages and the one-row bar every tab and sheet asks for (PhoneWorkspace.swift, PhoneStyle.swift).
    "ios/MikoCrew/MikoCrewApp/PhonePages.swift",
    // The rule that steps Home's bar and bottom row aside while a card is read, which every part's Home and Panels follow.
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneChrome.swift",
    // What the workspace tells that rule (PhoneWorkspace.swift).
    "ios/MikoCrew/MikoCrewApp/PhoneChromeSignals.swift",
    // What the View menu's Report and Share reach on Home (PhoneWorkspace.swift).
    "ios/MikoCrew/MikoCrewApp/PhoneHomeMenus.swift",
    // The Apple Pencil watch and placement under every part's Home and message box (PhoneWorkspace.swift).
    "ios/MikoCrew/MikoCrewApp/PhonePencilWatch.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhonePencil.swift",
    // INF-2820 piece 2: Filter in every part's top bar, and the focus every tab and the crew read.
    "ios/MikoCrew/MikoCrewApp/PhoneProjectFilter.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneProjectFocus.swift",
    // INF-8811: what the bar, Home and the Filter read of the board, which every part's Home draws.
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneHomeReadings.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneQuestionBubble.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneStyle.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneSymbol.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneTheme.generated.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneWorkspace.swift",
    "ios/MikoCrew/MikoCrewKit/Package.resolved",
    "ios/MikoCrew/MikoCrewKit/Package.swift",
    // The spelling of a channel's name, which every frame is read into and every request is written in.
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneChannel.swift",
    // The version its hello tells its computer, which every part's connection says.
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneAppVersion.swift",
    // The change names its computer's welcome lists, which the session reads at each welcome.
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneChangeNames.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneContract.generated.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneDiagnostics.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneFirstRun.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneFormats.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneFrame.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhonePushHold.swift",
    // What the session every part connects through hears, shows and sends (ReadOnlySession.swift): Activity's lines,
    // a card's in-app notice, the connection's socket and the changes a reading-only phone still sends.
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/ActivityLine.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneNotice.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneReadOnlyAsks.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneSocket.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneHomeMove.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneHomeUpdate.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneIntents.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneLook.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneSwipeToDecide.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneCrewGrouping.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneCardDeckOrder.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneCardDraw.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneCardWorded.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneMessages.generated.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneRecordRules.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneUpdate.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneWords.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/FollowReads.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/ReadOrder.generated.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/ReadOnlySession.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/ReadOnlySession+CardPresentation.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/ReadOnlySession+CardsMove.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/ReadOnlySession+Changes.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/ReadOnlySession+HomeUpdate.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/ReadOnlySession+PageReads.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/ReadOnlySession+Record.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/ReadOnlySession+Waits.swift",
    // INF-5445 piece 2: every card's draft, which the session reads at each welcome and every card on Home writes.
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneCardDrafts.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneDraftSync.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/Resources/",
    // The last turn's whole-word cut, which every part's message box draws (MessageComposer.swift).
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/WholeWords.swift",
    "ios/MikoCrew/Info.plist",
    "ios/MikoCrew/PhoneLoadClock/PhoneOrbitPace.swift",
    "ios/MikoCrew/PhoneLoadClock/PhoneWaitDeadline.swift",
    "ios/MikoCrew/Simulator.entitlements",
    "ios/MikoCrew/SimulatorTests.xcconfig",
    // INF-4794: the app's delegate owns the model every part drives, and its entitlements sign every build.
    "ios/MikoCrew/MikoCrewApp/PhonePushApp.swift",
    "ios/MikoCrew/MikoCrew.entitlements",
    // INF-7417: the Home Screen widget's record, which every connected window writes.
    "ios/MikoCrew/MikoCrewApp/PhoneGlanceWriter.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewGlance/",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneGlanceFacts.swift",
  ] },
  // What the build bundles and no part reads or draws: the license notices, the app icon, the archive's export
  // options and the Home Screen widget, which iOS draws outside the app. The smoke part's build catches a broken one.
  { parts: ["join-read"], files: [
    "ios/ExportOptions.plist",
    "ios/MikoCrew/MikoCrewApp/Assets.xcassets/AppIcon.appiconset/AppIcon.png",
    "ios/MikoCrew/MikoCrewApp/Assets.xcassets/AppIcon.appiconset/Contents.json",
    "ios/MikoCrew/MikoCrewApp/Fonts/Font-licenses.txt",
    "ios/MikoCrew/MikoCrewApp/Notices/",
    "ios/MikoCrew/MikoCrewWidget/",
    "ios/MikoCrew/MikoCrewWidget.entitlements",
    "ios/MikoCrew/SimulatorWidget.entitlements",
    "ios/MikoCrew/WidgetInfo.plist",
  ] },
  // Each language's InfoPlist.strings, the words of the permission prompts, and the Shortcuts actions'
  // Localizable.strings and AppShortcuts.strings, which iOS reads beside them. A journey presses a prompt's own
  // system button, never reads its words; the rest part runs the Shortcuts' app-hosted test and pictures the Face ID
  // prompt, and the smoke part's build compiles each file.
  { parts: ["join-read", "rest"], files: [
    "ios/MikoCrew/MikoCrewApp/ar.lproj/",
    "ios/MikoCrew/MikoCrewApp/cs.lproj/",
    "ios/MikoCrew/MikoCrewApp/de.lproj/",
    "ios/MikoCrew/MikoCrewApp/en.lproj/",
    "ios/MikoCrew/MikoCrewApp/es.lproj/",
    "ios/MikoCrew/MikoCrewApp/fr.lproj/",
    "ios/MikoCrew/MikoCrewApp/ja.lproj/",
    "ios/MikoCrew/MikoCrewApp/ko.lproj/",
    "ios/MikoCrew/MikoCrewApp/pl.lproj/",
    "ios/MikoCrew/MikoCrewApp/pt-BR.lproj/",
    "ios/MikoCrew/MikoCrewApp/ru.lproj/",
    "ios/MikoCrew/MikoCrewApp/vi.lproj/",
    "ios/MikoCrew/MikoCrewApp/zh-Hans.lproj/",
    "ios/MikoCrew/MikoCrewApp/zh-Hant.lproj/",
  ] },
  // Settings' sheet and its Theme tiles, drawn once a part presses Settings.
  { parts: SETTINGS, files: [
    "ios/MikoCrew/MikoCrewApp/PhoneSettingsSheet.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneThemeTiles.swift",
  ] },
  // INF-4794: card pushes, their Settings row and the notification part that opens each one.
  { parts: family("push"), files: [
    "ios/MikoCrew/MikoCrewApp/PhonePushSection.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhonePush.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewPush/PhonePushSeal.swift",
    "ios/MikoCrew/MikoCrewNotifications.entitlements",
    "ios/MikoCrew/MikoCrewNotifications/NotificationService.swift",
    "ios/MikoCrew/NotificationsInfo.plist",
    "ios/MikoCrew/SimulatorNotifications.entitlements",
  ] },
  // The made-up computer the first screen offers, which only the sample part opens.
  { parts: ["sample"], files: ["ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneSample.swift"] },
  // INF-9620 part 2: embedded Tailscale UI section, build script, tests, and stand-in journey.
  { parts: ["tailscale"], files: [
    "ios/MikoCrew/MikoCrewApp/PhoneTailscaleSection.swift",
    "ios/MikoCrew/MikoCrewUITests/PhoneJourney+Tailscale.swift",
    "ios/MikoCrew/MikoCrewKit/Tests/MikoCrewKitTests/PhoneTailscaleTests.swift",
    "scripts/build-phone-tailscale.sh",
  ] },
  // An open question's hold on a card that loses room, at a large text size in the swipe part.
  { parts: ["cards-swipe"], files: ["ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneQuestionHold.swift"] },
  { parts: family("cards"), files: [
    "ios/MikoCrew/CardRuntime/cardHost.ts",
    "ios/MikoCrew/CardRuntime/sha256.ts",
    "ios/MikoCrew/MikoCrewApp/CardAssets/CardHost.generated.js",
    // The catalog file both hosts read the catalog and the page's language from, loaded before either.
    "ios/MikoCrew/CardRuntime/cardCatalog.ts",
    "ios/MikoCrew/MikoCrewApp/CardAssets/CardCatalog.generated.js",
    "ios/MikoCrew/MikoCrewApp/CardAssets/jetbrainsmono-italic-cyrillic-ext.woff2",
    "ios/MikoCrew/MikoCrewApp/CardAssets/jetbrainsmono-italic-cyrillic.woff2",
    "ios/MikoCrew/MikoCrewApp/CardAssets/jetbrainsmono-italic-greek.woff2",
    "ios/MikoCrew/MikoCrewApp/CardAssets/jetbrainsmono-italic-latin-ext.woff2",
    "ios/MikoCrew/MikoCrewApp/CardAssets/jetbrainsmono-italic-latin.woff2",
    "ios/MikoCrew/MikoCrewApp/CardAssets/jetbrainsmono-italic-vietnamese.woff2",
    "ios/MikoCrew/MikoCrewApp/CardAssets/jetbrainsmono-normal-cyrillic-ext.woff2",
    "ios/MikoCrew/MikoCrewApp/CardAssets/jetbrainsmono-normal-cyrillic.woff2",
    "ios/MikoCrew/MikoCrewApp/CardAssets/jetbrainsmono-normal-greek.woff2",
    "ios/MikoCrew/MikoCrewApp/CardAssets/jetbrainsmono-normal-latin-ext.woff2",
    "ios/MikoCrew/MikoCrewApp/CardAssets/jetbrainsmono-normal-latin.woff2",
    "ios/MikoCrew/MikoCrewApp/CardAssets/jetbrainsmono-normal-vietnamese.woff2",
    "ios/MikoCrew/MikoCrewApp/CardAssets/spacegrotesk-latin-ext.woff2",
    "ios/MikoCrew/MikoCrewApp/CardAssets/spacegrotesk-latin.woff2",
    "ios/MikoCrew/MikoCrewApp/CardAssets/spacegrotesk-vietnamese.woff2",
    "ios/MikoCrew/MikoCrewApp/CardLogView.swift",
    "ios/MikoCrew/MikoCrewApp/CardMediaView.swift",
    "ios/MikoCrew/MikoCrewApp/CardWebView.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneCardCarry.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneCardNotes.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/CardValues.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneCardDeparture.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneChoiceCarry.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneLinkedWords.swift",
    // The Private sites list those words and the card bodies open plain http by.
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/ReadOnlySession+PrivateSites.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneSecretAsk.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneSecretBring.swift",
  ] },
  // Every card's bottom buttons, its browser button among them.
  { parts: [...family("cards"), "browser"], files: ["ios/MikoCrew/MikoCrewApp/PhoneCardParts.swift"] },
  // INF-5531 piece 2: the reads a card's page and a panel's page run, and the test home's live card.
  { parts: [...family("cards"), ...family("panels")], files: ["ios/MikoCrew/CardRuntime/phoneReads.ts"] },
  // INF-6926: the reveal that keeps a typing text box in view, in a card's body (the body-field part) and in a panel's
  // card on Home.
  { parts: [...family("cards"), ...family("panels"), "body-field"], files: ["ios/MikoCrew/MikoCrewApp/PhoneTypingWebView.swift"] },
  { parts: ["cards-reads"], files: ["tests/helpers/phoneCardReads.ts"] },
  // The made-up home of real size and what the big-home part sends to it and reads of the phone.
  { parts: ["big-home"], files: ["tests/helpers/phoneBigHome.ts"] },
  // A card's camera and microphone: the row, the chip, the page's own side and the test home's three cards. The call part
  // takes the microphone, which a card gives up first.
  { parts: ["cards-capture"], files: [
    "ios/MikoCrew/CardRuntime/cardCapture.ts",
    "ios/MikoCrew/MikoCrewApp/CardCaptureViews.swift",
    "tests/helpers/phoneCapture.ts",
    "tests/helpers/simulatorMicrophone.ts",
    "tests/e2e/scenarios/capture-page.html",
  ] },
  { parts: ["cards-capture", "call"], files: ["ios/MikoCrew/MikoCrewApp/CardCapture.swift"] },
  // INF-14427's share-phones part: the test home's card to share and the person who votes on its link.
  { parts: ["cards-share"], files: [
    "tests/helpers/phoneShareCard.ts", "tests/helpers/shareViewer.ts",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneCardLinks.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneShareSheet.swift", "ios/MikoCrew/MikoCrewApp/PhoneLinkInputSheet.swift",
  ] },
  // The card menu and a shared card's count sit in every card's top bar.
  { parts: ["cards-share", "cards-top-bar"], files: ["ios/MikoCrew/MikoCrewApp/PhoneCardShare.swift"] },
  // A card's sound strip: the cards-media part plays, pauses and leaves a clip, and task-files plays one from a record.
  { parts: ["cards-media", "task-files"], files: ["ios/MikoCrew/MikoCrewApp/CardSoundStrip.swift"] },
  // INF-7850 part 2: a card's file rows and their Open, read, checks and copy, which the cards-files part opens and a
  // task record's Files tab (task-files) lists.
  { parts: ["cards-files", "task-files"], files: ["ios/MikoCrew/MikoCrewApp/PhoneCardFileRows.swift"] },
  // The opening behind a card's file Open, which a task record's Files tab (task-files) also opens files through, and
  // which a panel's files.show reads and keeps its copy with.
  { parts: ["cards-files", "panels-files", "task-files"], files: [
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneCardFiles.swift",
  ] },
  { parts: family("rest"), files: [
    "ios/MikoCrew/MikoCrewApp/CharacterCatalog.swift",
    "ios/MikoCrew/MikoCrewApp/CharacterCalm.swift",
    "ios/MikoCrew/MikoCrewApp/CharacterCinch.swift",
    "ios/MikoCrew/MikoCrewApp/CharacterDisplayClock.swift",
    "ios/MikoCrew/MikoCrewApp/CharacterFlicker.swift",
    "ios/MikoCrew/MikoCrewApp/CharacterFrameMetrics.swift",
    "ios/MikoCrew/MikoCrewApp/CharacterGarnish.swift",
    "ios/MikoCrew/MikoCrewApp/CharacterMachine.swift",
    "ios/MikoCrew/MikoCrewApp/CharacterMeteors.swift",
    "ios/MikoCrew/MikoCrewApp/CharacterReply.swift",
    "ios/MikoCrew/MikoCrewApp/CharacterSky.swift",
    "ios/MikoCrew/MikoCrewApp/CharacterSupernova.swift",
    "ios/MikoCrew/MikoCrewApp/CharacterWarp.swift",
    "ios/MikoCrew/MikoCrewApp/PenBatch.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneCharacter.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneCrewGroups.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneCrewPainter.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneCrewScene.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneCrewSummary.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneCrewWeb.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneCrewWebPaint.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneFixedStars.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneFocusLight.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneLargeFleet.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneSceneCast.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneSceneCompanions.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneSceneData.generated.json",
    "ios/MikoCrew/MikoCrewApp/PhoneSceneRate.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneSceneRenderer.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneSceneRoster.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneSceneSeats.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneSceneTouches.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneSceneViewport.swift",
    "ios/MikoCrew/MikoCrewApp/ScenePen.swift",
    "ios/MikoCrew/MikoCrewApp/ScenePenGPU.swift",
    "ios/MikoCrew/MikoCrewApp/ScenePenShaders.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneSceneFacts.swift",
    // Secrets setup, exact approvals and damaged-key recovery, plus ApprovalKeyTests, run in rest.
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/ApprovalKey.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneSecrets.swift",
    // INF-7418: the Shortcuts actions, which no journey drives; PhoneShortcutSendTests, app-hosted, runs in rest.
    "ios/MikoCrew/MikoCrewApp/PhoneShortcuts.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneShortcuts.swift",
  ] },
  { parts: family("join"), files: [
    "ios/MikoCrew/MikoCrewApp/CodeScanner.swift",
    "ios/MikoCrew/MikoCrewApp/NearbyComputers.swift",
    "ios/MikoCrew/MikoCrewApp/NearbyMacs.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/JoinLink.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/JoinText.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneIdentity.swift",
  ] },
  // INF-4207 piece 9: Take over on Settings' Your computer page, the link to a computer that keeps a copy and the test
  // home's computer that keeps a copy beside it; join-activity draws the page out of reach, without a copy kept.
  // INF-5265: the homes part lists the other kept computers on it and adds one; the sample part leaves the sample from it.
  { parts: [...family("take"), ...family("join"), ...family("homes"), ...family("move"), "sample"], files: [
    "ios/MikoCrew/MikoCrewApp/PhoneComputerPage.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneTakeOverSection.swift",
  ] },
  // Outside request #386: a move's reach check answered from the phone, and Reach it at another address out of reach.
  { parts: family("move"), files: [
    "ios/MikoCrew/MikoCrewApp/PhoneReachAnother.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneMoveReach.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/ReadOnlySession+MoveReach.swift",
  ] },
  // The keys of a task's browser, whose words still being composed an app-hosted check reads (PhoneBrowserKeysTests).
  { parts: ["browser", "rest"], files: ["ios/MikoCrew/MikoCrewApp/PhoneBrowserSurface.swift"] },
  // Outside request #1382: a task's browser on the phone. Its page and rules are the kit's own tests' too.
  { parts: ["browser"], files: [
    "ios/MikoCrew/MikoCrewApp/PhoneBrowserScreen.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneBrowser.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneBrowserPage.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/ReadOnlySession+Browser.swift",
    "tests/helpers/phoneBrowser.ts",
  ] },
  { parts: family("take"), files: [
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneTakeOver.swift",
  ] },
  { parts: family("address"), files: [
    "ios/MikoCrew/MikoCrewApp/PhoneAddressSheet.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneSSHKey.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/SSHJoin.swift",
  ] },
  { parts: [...family("keyboard"), "cards-top-bar"], files: [
    "ios/MikoCrew/MikoCrewApp/PhoneHideKeyboard.swift",
  ] },
  { parts: family("google"), files: [
    "ios/MikoCrew/MikoCrewApp/PhoneGoogleSection.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneGoogle.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneSignInReturn.swift",
  ] },
  // INF-3830 pieces 2 and 3: the Panels tab, its frames and the panel order; a panel's title-row buttons and its cards on Home;
  // where a panel's point.openSettings opens Settings; the status mark by a panel's title. INF-2820 piece 2: the
  // project-filter part reads the phone's focus in a panel. The languages part opens the Batches panel and its card in
  // each language and reads their words, which the panel page takes from the language handed it at mount.
  // The big-home part draws six panels at once and rests under a working crew's updates with them opened.
  { parts: [...family("panels"), "project-filter", "languages", "big-home"], files: [
    "ios/MikoCrew/CardRuntime/panelActions.ts",
    "ios/MikoCrew/CardRuntime/panelHost.ts",
    "ios/MikoCrew/CardRuntime/panelSettling.ts",
    "ios/MikoCrew/MikoCrewApp/CardAssets/PanelHost.generated.js",
    "ios/MikoCrew/CardRuntime/cardCatalog.ts",
    "ios/MikoCrew/MikoCrewApp/CardAssets/CardCatalog.generated.js",
    "ios/MikoCrew/MikoCrewApp/PanelWebView.swift",
    "ios/MikoCrew/MikoCrewApp/PhonePanelCardPane.swift",
    "ios/MikoCrew/MikoCrewApp/PhonePanelFileStrip.swift",
    "ios/MikoCrew/MikoCrewApp/PhonePanelStatusMark.swift",
    "ios/MikoCrew/MikoCrewApp/PhonePanels.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhonePanelCards.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhonePanelHandover.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhonePanelHold.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhonePanelSaid.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhonePanelStops.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhonePanels.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneSettingsPlace.swift",
  ] },
  // INF-3563: the Settings list reads its five computer rows in the join-read part too, so what answers them is
  // both parts'; each page's own drawing is the settings parts'.
  { parts: [...family("settings"), "join-read"], files: [
    "ios/MikoCrew/MikoCrewApp/SettingsWords.generated.js",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneCommunity.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneSettings.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneSettingsWords.swift",
  ] },
  { parts: family("settings"), files: [
    "ios/MikoCrew/MikoCrewApp/PhoneAutomationPage.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneCommunityItemPage.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneCommunityPage.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneIntelligencePage.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneProjectsPage.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneRunbooksPage.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneSettingsParts.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneUsagePage.swift",
    "ios/MikoCrew/SettingsRuntime/settingsWords.ts",
  ] },
  { parts: family("pick"), files: [
    "ios/MikoCrew/MikoCrewApp/PhoneMenuTapProbe.swift",
  ] },
  // INF-9315 part files-place-phone: a task record's Files tab and the list it draws. The same record's Timeline tab
  // is pictured and pressed there too.
  { parts: ["task-files"], files: [
    "ios/MikoCrew/MikoCrewApp/PhoneTaskFiles.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneTaskTimeline.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneTaskFilesList.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneTaskTime.swift",
  ] },
  // The big-home part times Tasks and a task's record over 1,715 tasks, where the freeze it repeats was.
  { parts: [...family("talk"), "tasks-rest", ...family("task"), "big-home"], files: [
    "ios/MikoCrew/MikoCrewApp/PhoneAsks.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneTaskRecord.swift",
    // A long list's short sentence and the rows it opens to, as the record draws them.
    "ios/MikoCrew/MikoCrewApp/PhoneNamedLines.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneNamedLine.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneTasks.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneAskList.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneRowMoves.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneSessionAsks.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneTaskFacts.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneTaskList.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneWork.swift",
  ] },
  { parts: ALL, files: [
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PinnedTransport.swift",
  ] },
  { parts: [...family("cards"), ...family("panels")], files: ["scripts/generate-phone-cards.ts"] },
  // The page behind a card's or a panel's frame in its color scheme.
  { parts: [...family("cards"), ...family("panels")], files: ["ios/MikoCrew/CardRuntime/pageScheme.ts"] },
  // A held press: both the cards and panels parts draw pictures in frames that carry the rule, and both scroll their
  // frames natively under the watch that tells the frame a press moved.
  { parts: [...family("cards"), ...family("panels")], files: [
    "ios/MikoCrew/CardRuntime/pressRule.ts",
    "ios/MikoCrew/MikoCrewApp/PressMoveWatch.swift",
  ] },
  // The device's Text Size on cards and panels: the cards and panels parts draw at it, and join-read checks a card
  // grows at iOS's largest standard size.
  { parts: [...family("cards"), ...family("panels"), "join-read"], files: [
    "ios/MikoCrew/CardRuntime/textSize.ts",
    "ios/MikoCrew/MikoCrewApp/PhoneTextSize.swift",
  ] },
  // A call with the first mate: its sound, its controls, the stand-in voice the test home opens for it, and the
  // voice's moves through Home's cards and the record's tabs (PhoneCards.swift), which run only in a call.
  { parts: ["call"], files: [
    "ios/MikoCrew/MikoCrewApp/PhoneVoiceMoves.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneCallSound.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneCallViews.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneCall.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/ReadOnlySession+Call.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneCallSoundKeeper.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneCallVoice.swift",
    "tests/helpers/phoneCall.ts",
    "tests/helpers/liveVoiceHome.ts",
    "src/core/call/voiceStandIn.ts",
    "tests/e2e/scenarios/callFinished.ts",
  ] },
  { parts: family("settings"), files: ["scripts/generate-phone-settings.ts"] },
  // Every native gate runs the Swift package tests before its part. One smoke part owns their inputs; the weak-link
  // part's own package target (INF-4326) is its test code, read in affected-phone.
  { parts: ["join-read"], files: ["ios/MikoCrew/MikoCrewKit/Tests/MikoCrewKitTests/"] },
  // The test phone's identity kept in memory is shared by the package tests and the weak-link part's target.
  { parts: ["join-read", "weak-link"], files: ["ios/MikoCrew/MikoCrewKit/Tests/PhoneTestIdentity/"] },
  // What the test home loads or copies, owned by the parts whose tests use it; its shared machinery has no owner.
  ...TEST_HOME_PARTS.flatMap(({ paths, iphone }) => iphone === SHARED || iphone.length === 0 ? [] : [{ parts: iphone, files: paths }]),
  // Parts whose journeys press or read another feature's views by their identifiers
  // (scripts/phone-owner-witnesses.ts): a finished recording and a message's removal, a computer's address, a note
  // over the keyboard, the crew scene and its first mate, Settings' computer, Google, push and Tailscale rows, a
  // task's record, the Tasks list, its search and a minimized card, and Settings' Close, which goes with the sheet once a
  // call's voice moves the card under it.
  { parts: ["task-files", "talk-compose"], files: ["ios/MikoCrew/MikoCrewApp/CardMediaView.swift"] },
  { parts: ["move-reach"], files: ["ios/MikoCrew/MikoCrewApp/PhoneAddressSheet.swift"] },
  { parts: ["join-read", "talk-drafts", "cards-media", "cards-capture", "talk-compose"], files: ["ios/MikoCrew/MikoCrewApp/PhoneCallViews.swift"] },
  { parts: ["keyboard-pinned", "keyboard-scrolling"], files: ["ios/MikoCrew/MikoCrewApp/PhoneCardNotes.swift"] },
  { parts: ["join-activity", "cards-stack", "scene-drift", "call", "talk-compose"], files: [
    "ios/MikoCrew/MikoCrewApp/PhoneCharacter.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneCrewScene.swift",
  ] },
  { parts: ["talk-drafts", "panels"], files: ["ios/MikoCrew/MikoCrewApp/PhoneComputerPage.swift"] },
  { parts: ["join-read"], files: ["ios/MikoCrew/MikoCrewApp/PhoneGoogleSection.swift"] },
  { parts: ["homes"], files: ["ios/MikoCrew/MikoCrewApp/PhonePushSection.swift"] },
  { parts: ["join-read", "sample"], files: ["ios/MikoCrew/MikoCrewApp/PhoneTailscaleSection.swift"] },
  { parts: ["join-activity", "cards-merge", "panels", "rest", "big-home"], files: ["ios/MikoCrew/MikoCrewApp/PhoneTaskRecord.swift"] },
  { parts: ["join-read", "join-activity", "cards-merge", "cards-media", "project-filter", "sample", "panels", "fold", "sent-rows", "rest",
    "big-home", "call"], files: ["ios/MikoCrew/MikoCrewApp/PhoneTasks.swift"] },
  // The rest part's crew summary checks each fact row against the desktop's words: PhoneTaskFacts words the rows, and
  // PhoneWork words the lines a task carries as saved facts, such as a waiting task's status. The summary's identifiers
  // live in PhoneCrewSummary.swift, so the witness check (scripts/phone-owner-witnesses.ts) cannot find these two.
  { parts: ["rest"], files: [
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneTaskFacts.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneWork.swift",
  ] },
  { parts: ["call"], files: ["ios/MikoCrew/MikoCrewApp/PhoneSettingsSheet.swift"] },
];
export const PART_OWNERS: Record<string, readonly string[]> = Object.fromEntries(
  ALL.map((part) => [part, GROUPS.filter((group) => group.parts.includes(part)).flatMap((group) => group.files)]),
);
// INF-16773's fix 2 (the captain's "a change to the words fixture runs the Swift word test alone, with no app build or
// simulator part"): a package test fixture no part reads, with the package tests (target/suite) that read it. A change to
// one reaches no part; with only generated files that reach no part beside it, a request runs only those tests, on a
// phone Mac (affected-phone's `packageTestsAlone`). Every other request's first job runs every package test.
export const PACKAGE_TEST_FIXTURES: Readonly<Record<string, readonly string[]>> = {
  [PHONE_WORDS_FIXTURE]: ["MikoCrewKitTests/PhoneWordsTests"],
};
/** The fewest owners that make a file shared by nearly every part: an affected request runs PHONE_CORE_PARTS for it, not
 * each owner (DOP-535: on 400 requests, parts only such a file reached took 43% of the minutes and found no app bug). */
export const SHARED_FILE_OWNERS = 50;
export function phoneFileOwners(path: string): string[] {
  if (Object.hasOwn(PACKAGE_TEST_FIXTURES, path)) return [];
  return ALL.filter((part) => PART_OWNERS[part]!.some((owned) => owned.endsWith("/") ? path.startsWith(owned) : path === owned));
}
/** Test files are owned by their declaration consumers in affected-phone, never a broad app exemption. */
export function unownedPhoneFiles(paths: readonly string[]): string[] {
  return paths.filter((path) => path.startsWith("ios/") &&
    !/\/(?:MikoCrewUITests|MikoCrewTests|Tests)\//.test(path) && !phoneFileOwners(path).length);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const paths = execFileSync("git", ["ls-files", "-z", "--", "ios/"], { encoding: "utf8" }).split("\0").filter(Boolean);
  const missing = unownedPhoneFiles(paths);
  if (missing.length) { console.error(`Phone files need owning parts:\n${missing.join("\n")}`); process.exitCode = 1; }
}
