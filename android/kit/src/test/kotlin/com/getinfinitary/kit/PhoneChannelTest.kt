package com.getinfinitary.kit

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The rename to Miko Crew kept every older name readable, so a phone still works with a computer on an older version,
 * whose channels begin with `inf` and whose welcome names no newer spelling.
 */
class PhoneChannelTest {
    private fun frame(json: String) = Json.parseToJsonElement(json).jsonObject

    @Test fun readsAnOlderComputersPushAsItsOwn() {
        val older = PhoneChannel.own(frame("""{"t":"push","seq":4,"channel":"inf:cards","payload":[]}"""))
        assertEquals("miko:cards", older["channel"].text)
        assertEquals(frame("""{"t":"push","seq":4,"channel":"miko:cards","payload":[]}"""), older)
        val newer = frame("""{"t":"push","seq":5,"channel":"miko:cards","payload":[]}""")
        assertEquals(newer, PhoneChannel.own(newer))
    }

    @Test fun writesToEachComputerInASpellingItReads() {
        assertTrue(PhoneChannel.readsOwn(frame("""{"t":"welcome","spellings":["fm","inf","miko"]}""")))
        assertFalse(PhoneChannel.readsOwn(frame("""{"t":"welcome","spellings":["fm","inf"]}""")))
        assertEquals("inf:cards:answer", PhoneChannel.older("miko:cards:answer"))
        assertEquals("fm:firstmate:update", PhoneChannel.older("fm:firstmate:update"))
    }
}
