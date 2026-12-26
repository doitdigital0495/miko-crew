package com.getinfinitary.kit

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * The plan's part android-panels (INF-10380): a panel's page reaches the computer "only through the iPhone's miko:plugins
 * channel list (settings:change and kept-file included)", never its own files, the panel list or the status mark's
 * buttons, which native code asks for itself (docs/ios.md, "Panels"; the iPhone's `PanelWebHost.pageAsks` and `owns`).
 *
 * Formal verification, exhaustive check over a bounded space. The rule, in one sentence: a page's ask goes to the
 * computer only on a channel the phone's panel list allows a page, and an ask that names a panel names the page's own
 * panel, a setting change only from a page mounted with a grant and a task move or pin only from a panel that moves tasks.
 * Every channel the generated list holds and names it does not, with every argument shape below, for a panel that moves
 * tasks and one that does not, mounted with a grant and without.
 */
class PhonePanelGateTest {
    /** Asks native code makes itself, written from docs/ios.md and the iPhone's `pageAsks`, never read from the gate. */
    private val nativeOnly = setOf(
        "miko:plugins:files", "miko:plugins:library", "miko:plugins:retry", "miko:plugins:update", "miko:plugins:allow", "miko:plugins:ask-again",
        "miko:plugins:ask-firstmate", "miko:plugins:personal:list", "miko:shell:preferences", "miko:plugins:app-panels",
        "miko:plugins:app-panel-files", "miko:plugins:kept-file", "miko:plugins:pressed",
    )

    private fun panel(id: String, moves: Boolean) = PhonePanel(
        id = id, source = "personal", by = null, title = "Tally", placement = PhonePanel.Placement("left", "top"), order = 100,
        size = "content", present = true, ownPresence = false, moves = moves, running = false, reads = listOf("tasks.board"),
        sql = emptyList(), frameVersion = "0123456789abcdef", server = listOf("add"), stopped = null, paused = null,
        integrationAsks = emptyList(), failing = emptyList(), cardViews = emptyList(), cards = emptyMap(), header = emptyList(),
        actions = listOf("account-pause"),
    )

    /** What a page might send as an ask's arguments: naming its own panel, another, none, or not a name at all. */
    private val argumentShapes: Map<String, List<JsonElement>> = mapOf(
        "none" to emptyList(),
        "own" to listOf(JsonPrimitive("phone-tally")),
        "other" to listOf(JsonPrimitive("phone-desk")),
        "own then more" to listOf(JsonPrimitive("phone-tally"), JsonPrimitive("add"), JsonNull),
        "own store" to listOf(json(mapOf("extensionId" to "phone-tally", "op" to "list"))),
        "other store" to listOf(json(mapOf("extensionId" to "phone-desk", "op" to "list"))),
        "store with no name" to listOf(json(mapOf("op" to "list"))),
        "a number" to listOf(JsonPrimitive(7)),
        "null" to listOf(JsonNull),
    )

    /** The rule written as the plan and the iPhone's page say it, for one ask. */
    private fun expected(channel: String, shape: String, moves: Boolean, granted: Boolean): Boolean {
        if (PhonePanelRequest.entries.none { it.raw == channel } || channel in nativeOnly) return false
        val namesOwn = shape == "own" || shape == "own then more"
        return when (channel) {
            "miko:plugins:invoke", "miko:plugins:integrations" -> namesOwn
            "miko:plugins:db" -> shape == "own store"
            "miko:plugins:settings:change" -> namesOwn && granted
            "miko:task:run", "miko:task:pin" -> moves
            else -> true
        }
    }

    @Test fun aPageAsksOnlyOnItsOwnChannelsForItsOwnPanel() {
        val channels = PhonePanelRequest.entries.map { it.raw } +
            listOf("miko:converse", "miko:cards:file", "miko:plugins:install", "miko:plugins", "", "INF:TASKS:BOARD")
        var cases = 0
        val wrong = mutableListOf<String>()
        for (channel in channels) for ((shape, args) in argumentShapes) for (moves in listOf(true, false)) for (granted in listOf(true, false)) {
            val allowed = PhonePanelGate.allows(channel, args, panel("phone-tally", moves), if (granted) listOf("account-pause") else emptyList())
            val want = expected(channel, shape, moves, granted)
            if ((allowed != null) != want) wrong += "$channel with $shape, moves $moves, granted $granted: ${allowed != null}"
            if (allowed != null) assertEquals(channel, allowed.raw)
            cases += 1
        }
        assertEquals(emptyList<String>(), wrong)
        assertEquals((PhonePanelRequest.entries.size + 6) * argumentShapes.size * 4, cases)
    }

    @Test fun noChannelIsAllowedWithoutAName() {
        assertEquals(null, PhonePanelGate.allows(null, emptyList(), panel("phone-tally", true), listOf("account-pause")))
    }
}
