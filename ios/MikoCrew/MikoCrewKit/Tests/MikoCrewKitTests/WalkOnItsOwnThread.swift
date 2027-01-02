import Foundation

/// Answers what `walk` returns, run on a thread of its own. Swift runs a test on one of its shared threads, as many as
/// the Mac has cores, and never takes one back before the test waits: on a 3-core Mac the walks of two files left
/// every other test without one for 23 seconds, past the 20 some give a session to answer. A failed expectation counts
/// for its test only inside that test's task, so a walk answers what it found. Its thread gives way to the shared ones.
func onItsOwnThread<Found: Sendable>(_ walk: @escaping @Sendable () -> Found) async -> Found {
    await withCheckedContinuation { answer in
        let thread = Thread { answer.resume(returning: walk()) }
        thread.qualityOfService = .utility
        thread.start()
    }
}
