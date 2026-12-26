import Foundation

/// A channel's name begins with the app's short code name, which was `inf` before Miko Crew (the computer's
/// `src/shared/codeNames.ts`). The kit names channels in its own spelling only: a frame is read into it as it arrives,
/// and a request is written in the spelling the connected computer reads.
enum PhoneChannel {
    private static let own = "miko"
    private static let older = "inf"

    /// The spellings the hello says this phone reads.
    static let spellings = [older, own]

    /// A frame with its channel in this phone's spelling, and the channel an ask names inside its payload.
    static func own(_ frame: [String: Any]) -> [String: Any] {
        guard let channel = frame["channel"] as? String, channel.hasPrefix("\(older):") else { return frame }
        var read = frame
        read["channel"] = respelled(channel, from: older, to: own)
        if read["channel"] as? String == PhoneMoveReach.askChannel, var ask = frame["payload"] as? [String: Any],
           let asked = ask["channel"] as? String {
            ask["channel"] = respelled(asked, from: older, to: own)
            read["payload"] = ask
        }
        return read
    }

    /// A channel as a computer from before Miko Crew reads it.
    static func older(_ channel: String) -> String { respelled(channel, from: own, to: older) }

    /// Whether the computer that sent this welcome reads this phone's spelling; one that names none is this phone's own sample.
    static func readsOwn(welcome: [String: Any]) -> Bool {
        (welcome["spellings"] as? [String])?.contains(own) ?? true
    }

    private static func respelled(_ channel: String, from: String, to: String) -> String {
        channel.hasPrefix("\(from):") ? "\(to):\(channel.dropFirst(from.count + 1))" : channel
    }
}
