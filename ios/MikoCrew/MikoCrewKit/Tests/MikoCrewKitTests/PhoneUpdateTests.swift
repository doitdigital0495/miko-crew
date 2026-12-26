import Testing
@testable import MikoCrewKit

/// INF-1649, the captain's "Yes, “Update Miko Crew on this phone” or “on your computer”": the line names the older side.
/// INF-14374's approved plan: once joined, the computer's side goes by the computer's own name.
struct PhoneUpdateTests {
    @Test func namesTheOlderSide() {
        #expect(PhoneUpdate.side(phone: "12.0.0", computer: "14.0.0") == .phone)
        #expect(PhoneUpdate.side(phone: "12.0.0", computer: "10.1.0") == .computer)
        #expect(PhoneUpdate.side(phone: "12.0.0", computer: nil) == .phone)
        #expect(PhoneUpdate.computer.words(computer: "Studio Mac mini") == "Update Miko Crew on Studio Mac mini to make changes.")
        #expect(PhoneUpdate.phone.words(computer: "Studio Mac mini") == "Update Miko Crew on this phone to make changes.")
    }

    /// INF-4012 piece 2: reading only, the line says the first mate still hears the phone, naming the side to update.
    @Test func saysTheFirstMateStillHears() {
        #expect(PhoneUpdate.computer.hearsWords(computer: "Studio Mac mini")
            == "Your first mate still hears your messages. Buttons come back once Miko Crew on Studio Mac mini is updated.")
        #expect(PhoneUpdate.phone.hearsWords(computer: "Studio Mac mini")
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
