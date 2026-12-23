package com.getinfinitary.kit

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/**
 * A channel's name begins with the app's short code name, which was `inf` before Miko Crew (the computer's
 * `src/shared/codeNames.ts`). The kit names channels in its own spelling only: a frame is read into it as it arrives, and
 * a request is written in the spelling the connected computer reads.
 */
object PhoneChannel {
    /** The spellings the hello says this phone reads. */
    val SPELLINGS = listOf(OLDER, OWN)

    /** A frame with its channel in this phone's spelling. */
    fun own(frame: JsonObject): JsonObject {
        val channel = frame["channel"].text ?: return frame
        if (!channel.startsWith("$OLDER:")) return frame
        return JsonObject(frame + ("channel" to JsonPrimitive(respelled(channel, OLDER, OWN))))
    }

    /** A channel as a computer from before Miko Crew reads it. */
    fun older(channel: String): String = respelled(channel, OWN, OLDER)

    /** Whether the computer that sent this welcome reads this phone's spelling; one that names none is this phone's own sample. */
    fun readsOwn(welcome: JsonObject): Boolean {
        val said = welcome["spellings"].list
        return said.isEmpty() || said.any { it.text == OWN }
    }

    private fun respelled(channel: String, from: String, to: String) =
        if (channel.startsWith("$from:")) "$to:${channel.substring(from.length + 1)}" else channel

    private const val OWN = "miko"
    private const val OLDER = "inf"
}
