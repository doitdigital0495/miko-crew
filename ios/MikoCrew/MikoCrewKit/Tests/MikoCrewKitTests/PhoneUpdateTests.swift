import Testing
@testable import MikoCrewKit

/// INF-1649, the captain's "Yes, “Update Miko Crew on this phone” or “on your computer”": the line names the older side.
struct PhoneUpdateTests {
    @Test func namesTheOlderSide() {
        #expect(PhoneUpdate.side(phone: "12.0.0", computer: "14.0.0") == .phone)
        #expect(PhoneUpdate.side(phone: "12.0.0", computer: "10.1.0") == .computer)
        #expect(PhoneUpdate.side(phone: "12.0.0", computer: nil) == .phone)
        #expect(PhoneUpdate.computer.words == "Update Miko Crew on your computer to make changes.")
        #expect(PhoneUpdate.phone.words == "Update Miko Crew on this phone to make changes.")
    }

    /// INF-4012 piece 2: reading only, the line says the first mate still hears the phone, naming the side to update.
    @Test func saysTheFirstMateStillHears() {
        #expect(PhoneUpdate.computer.hearsWords
            == "Your first mate still hears your messages. Buttons come back once Miko Crew on your computer is updated.")
        #expect(PhoneUpdate.phone.hearsWords
            == "Your first mate still hears your messages. Buttons come back once Miko Crew on this phone is updated.")
    }

    /// The one change a reading-only phone sends is the shape the computer's `READ_ONLY_ASKS` lets through.
    @MainActor @Test func sendsPlainWordsAlone() {
        #expect(ReadOnlySession.plainWords("miko:converse", ["Merge the harbour fix"]))
        #expect(!ReadOnlySession.plainWords("miko:converse", ["   "]))
        #expect(!ReadOnlySession.plainWords("miko:converse", [["text": "Merge the harbour fix"]]))
        #expect(!ReadOnlySession.plainWords("miko:converse", ["Merge", "twice"]))
        #expect(!ReadOnlySession.plainWords("miko:cards:close", ["card-1"]))
    }
}
