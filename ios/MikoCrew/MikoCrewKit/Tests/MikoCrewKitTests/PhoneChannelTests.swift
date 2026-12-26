import Foundation
import Testing
@testable import MikoCrewKit

/// The rename to Miko Crew kept every older name readable, so a phone still works with a computer on an older version,
/// whose channels begin with `inf` and whose welcome names no newer spelling.
struct PhoneChannelTests {
    private func frame(_ json: String) throws -> [String: Any] {
        try #require(try JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any])
    }

    @Test func readsAnOlderComputersPushAsItsOwn() throws {
        let older = PhoneChannel.own(try frame(#"{"t":"push","seq":4,"channel":"inf:cards","payload":[]}"#))
        #expect(older["channel"] as? String == "miko:cards")
        #expect(older["seq"] as? Int == 4)
        let newer = PhoneChannel.own(try frame(#"{"t":"push","seq":5,"channel":"miko:cards","payload":[]}"#))
        #expect(newer["channel"] as? String == "miko:cards")
    }

    @Test func readsTheChannelAnOlderComputersAskNames() throws {
        let ask = PhoneChannel.own(try frame(
            #"{"t":"live","channel":"inf:view:ask","payload":{"id":"a","channel":"inf:devices:reach","args":[]}}"#))
        #expect((ask["payload"] as? [String: Any])?["channel"] as? String == "miko:devices:reach")
    }

    @Test func writesToEachComputerInASpellingItReads() throws {
        #expect(PhoneChannel.readsOwn(welcome: try frame(#"{"t":"welcome","spellings":["fm","inf","miko"]}"#)))
        #expect(!PhoneChannel.readsOwn(welcome: try frame(#"{"t":"welcome","spellings":["fm","inf"]}"#)))
        #expect(PhoneChannel.older("miko:cards:answer") == "inf:cards:answer")
        #expect(PhoneChannel.older("fm:firstmate:update") == "fm:firstmate:update")
    }
}
