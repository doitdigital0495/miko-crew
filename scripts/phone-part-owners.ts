import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PHONE_PARTS } from "./phone-test-plan.ts";
import { SHARED, TEST_HOME_PARTS } from "./test-home-parts.ts";

// The approved phone-check cuts: explicit ownership for production files; new files
// must acquire owners rather than silently dropping out of branch coverage.
const ALL = PHONE_PARTS.map(({ name }) => name);
const family = (name: string) => ALL.filter((part) => part.split("-")[0] === name);
const GROUPS: { parts: readonly string[]; files: readonly string[] }[] = [
  { parts: ALL, files: [
    "ios/ExportOptions.plist",
    "ios/MikoCrew/MikoCrew.xcodeproj/project.pbxproj",
    "ios/MikoCrew/MikoCrew.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/Package.resolved",
    "ios/MikoCrew/MikoCrew.xcodeproj/xcshareddata/xcschemes/MikoCrew.xcscheme",
    "ios/MikoCrew/MikoCrewApp/Assets.xcassets/AppIcon.appiconset/AppIcon.png",
    "ios/MikoCrew/MikoCrewApp/Assets.xcassets/AppIcon.appiconset/Contents.json",
    "ios/MikoCrew/MikoCrewApp/Assets.xcassets/Contents.json",
    "ios/MikoCrew/MikoCrewApp/Assets.xcassets/LaunchBackground.colorset/Contents.json",
    "ios/MikoCrew/MikoCrewApp/Fonts/Font-licenses.txt",
    "ios/MikoCrew/MikoCrewApp/Fonts/JetBrainsMono.ttf",
    "ios/MikoCrew/MikoCrewApp/Fonts/SpaceGrotesk.ttf",
    // Each language's InfoPlist.strings, the words of the permission prompts every part can raise, and the Shortcuts
    // actions' Localizable.strings and AppShortcuts.strings, which iOS reads beside them.
    "ios/MikoCrew/MikoCrewApp/ar.lproj/",
    "ios/MikoCrew/MikoCrewApp/de.lproj/",
    "ios/MikoCrew/MikoCrewApp/en.lproj/",
    "ios/MikoCrew/MikoCrewApp/es.lproj/",
    "ios/MikoCrew/MikoCrewApp/fr.lproj/",
    "ios/MikoCrew/MikoCrewApp/ja.lproj/",
    "ios/MikoCrew/MikoCrewApp/ko.lproj/",
    "ios/MikoCrew/MikoCrewApp/pt-BR.lproj/",
    "ios/MikoCrew/MikoCrewApp/ru.lproj/",
    "ios/MikoCrew/MikoCrewApp/vi.lproj/",
    "ios/MikoCrew/MikoCrewApp/zh-Hans.lproj/",
    "ios/MikoCrew/MikoCrewApp/zh-Hant.lproj/",
    "ios/MikoCrew/MikoCrewApp/MikoCrewApp.swift",
    "ios/MikoCrew/MikoCrewApp/MessageComposer.swift",
    // What every part's message box, card field and steer box takes from the photo picker, and its chips.
    "ios/MikoCrew/MikoCrewApp/PhonePhotoPicking.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhonePictureBudget.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneConversationSheet.swift",
    // The rows under the captain's words in the conversation every part's strip opens, and on its cards.
    "ios/MikoCrew/MikoCrewApp/PhoneSentRows.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneSent.swift",
    // The conversation's rounds every part's strip reads (ReadOnlySession.swift).
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneConversation.swift",
    // Which newest message the revert icon and Edit may name on every part's strip (MessageComposer.swift).
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneTakeBack.swift",
    "ios/MikoCrew/MikoCrewApp/Notices/swift-asn1-LICENSE.txt",
    "ios/MikoCrew/MikoCrewApp/Notices/swift-asn1-NOTICE.txt",
    "ios/MikoCrew/MikoCrewApp/Notices/swift-certificates-LICENSE.txt",
    "ios/MikoCrew/MikoCrewApp/Notices/swift-certificates-NOTICE.txt",
    "ios/MikoCrew/MikoCrewApp/Notices/swift-crypto-LICENSE.txt",
    "ios/MikoCrew/MikoCrewApp/Notices/swift-crypto-NOTICE.txt",
    "ios/MikoCrew/MikoCrewApp/Notices/libtailscale-LICENSE.txt",
    "ios/MikoCrew/MikoCrewApp/Notices/libtailscale-NOTICE.txt",
    "ios/MikoCrew/MikoCrewKit/Sources/CLibtailscale/include/tailscale.h",
    "ios/MikoCrew/MikoCrewKit/Sources/CLibtailscale/shim.c",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneTailscale.swift",
    // What the phone tells its computer of its Tailscale, which every part's welcome starts.
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneTailscaleReport.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/ReadOnlySession+Dial.swift",
    "ios/MikoCrew/MikoCrewApp/LibtailscaleBackend.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneAppearance.swift",
    // INF-6888's part 3: the chosen color theme every part's window carries, and the Theme tiles in Settings.
    "ios/MikoCrew/MikoCrewApp/PhoneColorTheme.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneThemeTiles.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneColorThemes.generated.swift",
    // The person's own themes the computer sends, kept for Yours, and the rule cards and panels draw them with.
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneOwnThemes.swift",
    "ios/MikoCrew/CardRuntime/themeRule.ts",
    "ios/MikoCrew/MikoCrewApp/PhoneCardBodies.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneCardRow.swift",
    // INF-5408: how far and after what rest a finger went on the card row and the deck (PhoneCardRow.swift).
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneTouchTrail.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneCardDeck.swift",
    // The Maximize card control in every card head beside a side panel (PhoneCards.swift).
    "ios/MikoCrew/MikoCrewApp/PhoneCardSize.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneCardWords.generated.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneCards.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneStageGreeting.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneCardFoot.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneCardActions.swift",
    // A bring card's tick rows sit on every card's face beside its buttons (PhoneCardFoot.swift).
    "ios/MikoCrew/MikoCrewApp/PhoneCardBring.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneFont.swift",
    // The computer's own update under every part's message box and in Settings (MessageComposer.swift).
    "ios/MikoCrew/MikoCrewApp/PhoneHomeUpdateViews.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneModel.swift",
    // INF-5265: the kept computers every part's model restores.
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneKeptMacs.swift",
    // Home's pages and the one-row bar every tab and sheet asks for (PhoneWorkspace.swift, PhoneStyle.swift).
    "ios/MikoCrew/MikoCrewApp/PhonePages.swift",
    // The Apple Pencil watch and placement under every part's Home and message box (PhoneWorkspace.swift).
    "ios/MikoCrew/MikoCrewApp/PhonePencilWatch.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhonePencil.swift",
    // INF-2820 piece 2: Filter in every part's top bar, and the focus every tab and the crew read.
    "ios/MikoCrew/MikoCrewApp/PhoneProjectFilter.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneProjectFocus.swift",
    // INF-8811: what the bar, Home and the Filter read of the board, which every part's Home draws.
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneHomeReadings.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneQuestionBubble.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneSettingsSheet.swift",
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
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneCardDeckOrder.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneMessages.generated.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneRecordRules.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneUpdate.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneWords.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/ReadOnlySession.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/ReadOnlySession+Intents.swift",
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
    // INF-7417: the Home Screen widget's record, which every connected window writes, and the widget part every build
    // embeds; no part draws the widget itself, which iOS draws on the Home Screen.
    "ios/MikoCrew/MikoCrewApp/PhoneGlanceWriter.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewGlance/",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneGlanceFacts.swift",
    "ios/MikoCrew/MikoCrewWidget/",
    "ios/MikoCrew/MikoCrewWidget.entitlements",
    "ios/MikoCrew/SimulatorWidget.entitlements",
    "ios/MikoCrew/WidgetInfo.plist",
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
  { parts: family("cards"), files: [
    "ios/MikoCrew/CardRuntime/cardHost.ts",
    "ios/MikoCrew/MikoCrewApp/CardAssets/CardHost.generated.js",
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
    "ios/MikoCrew/MikoCrewApp/PhoneCardParts.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/CardValues.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneCardDeparture.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneChoiceCarry.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneLinkedWords.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneSecretAsk.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneSecretBring.swift",
  ] },
  // INF-5531 piece 2: the reads a card's page and a panel's page run, and the test home's live card.
  { parts: [...family("cards"), ...family("panels")], files: ["ios/MikoCrew/CardRuntime/phoneReads.ts"] },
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
    "ios/MikoCrew/MikoCrewApp/PhoneFixedStars.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneFocusLight.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneLargeFleet.swift",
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
  { parts: family("take"), files: [
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneTakeOver.swift",
  ] },
  { parts: family("address"), files: [
    "ios/MikoCrew/MikoCrewApp/PhoneAddressSheet.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneSSHKey.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/SSHJoin.swift",
  ] },
  { parts: family("keyboard"), files: [
    "ios/MikoCrew/MikoCrewApp/PhoneHideKeyboard.swift",
  ] },
  { parts: family("google"), files: [
    "ios/MikoCrew/MikoCrewApp/PhoneGoogleSection.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneGoogle.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneSignInReturn.swift",
  ] },
  // INF-3830 pieces 2 and 3: the Panels tab, its frames and the panel order; a panel's title-row buttons and its cards on Home;
  // where a panel's point.openSettings opens Settings; the status mark by a panel's title. INF-2820 piece 2: the
  // project-filter part reads the phone's focus in a panel.
  { parts: [...family("panels"), "project-filter"], files: [
    "ios/MikoCrew/CardRuntime/panelActions.ts",
    "ios/MikoCrew/CardRuntime/panelHost.ts",
    "ios/MikoCrew/MikoCrewApp/CardAssets/PanelHost.generated.js",
    "ios/MikoCrew/MikoCrewApp/PanelWebView.swift",
    "ios/MikoCrew/MikoCrewApp/PhonePanelCardPane.swift",
    "ios/MikoCrew/MikoCrewApp/PhonePanelFileStrip.swift",
    "ios/MikoCrew/MikoCrewApp/PhonePanelStatusMark.swift",
    "ios/MikoCrew/MikoCrewApp/PhonePanels.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhonePanelCards.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhonePanels.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneSettingsPlace.swift",
  ] },
  // INF-3563: the Settings list reads its five computer rows in the join-read part too, so what answers them is
  // both parts'; each page's own drawing is the settings part's.
  { parts: [...family("settings"), "join-read"], files: [
    "ios/MikoCrew/MikoCrewApp/SettingsWords.generated.js",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneSettings.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneSettingsWords.swift",
  ] },
  { parts: family("settings"), files: [
    "ios/MikoCrew/MikoCrewApp/PhoneAutomationPage.swift",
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
  { parts: [...family("talk"), "tasks-rest", ...family("task")], files: [
    "ios/MikoCrew/MikoCrewApp/PhoneTaskRecord.swift",
    "ios/MikoCrew/MikoCrewApp/PhoneTasks.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneRowMoves.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneTaskFacts.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneTaskList.swift",
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneWork.swift",
  ] },
  { parts: ALL, files: [
    "ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PinnedTransport.swift",
  ] },
  { parts: [...family("cards"), ...family("panels")], files: ["scripts/generate-phone-cards.ts"] },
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
  { parts: family("settings"), files: ["scripts/generate-phone-settings.ts"] },
  // Every native gate runs the Swift package tests before its part. One smoke part owns their inputs; the weak-link
  // part's own package target (INF-4326) is its test code, read in affected-phone.
  { parts: ["join-read"], files: ["ios/MikoCrew/MikoCrewKit/Tests/MikoCrewKitTests/"] },
  // The test phone's identity kept in memory is shared by the package tests and the weak-link part's target.
  { parts: ["join-read", "weak-link"], files: ["ios/MikoCrew/MikoCrewKit/Tests/PhoneTestIdentity/"] },
  // What the test home loads or copies, owned by the parts whose tests use it; its shared machinery has no owner.
  ...TEST_HOME_PARTS.flatMap(({ paths, iphone }) => iphone === SHARED || iphone.length === 0 ? [] : [{ parts: iphone, files: paths }]),
];
export const PART_OWNERS: Record<string, readonly string[]> = Object.fromEntries(
  ALL.map((part) => [part, GROUPS.filter((group) => group.parts.includes(part)).flatMap((group) => group.files)]),
);
export function phoneFileOwners(path: string): string[] {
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
