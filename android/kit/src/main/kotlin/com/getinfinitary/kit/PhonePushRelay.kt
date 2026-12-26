package com.getinfinitary.kit

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.net.Proxy
import java.util.concurrent.TimeUnit

/**
 * The phone's one ask of Miko Crew's push relay (docs/phone-push.md): a JSON post beside the address computers post
 * cards to. An in-app Tailscale device dials through its existing SOCKS socket; a system Tailscale connection uses
 * the ordinary route. Both keep normal HTTPS certificate validation.
 */
class PhonePushRelay(private val base: String = PhoneContract.pushRelay.substringBeforeLast('/') + "/") {
    private val client = OkHttpClient.Builder()
        .proxy(Proxy.NO_PROXY)
        .followRedirects(false).followSslRedirects(false)
        .retryOnConnectionFailure(false)
        .callTimeout(20, TimeUnit.SECONDS)
        .build()

    /** Posts `body` to the relay's `path`, such as `register`; the answer's status, or null when none came. */
    suspend fun post(path: String, body: String, proxy: PhoneTailscaleProxy? = null): Int? = withContext(Dispatchers.IO) {
        val route = proxy?.let {
            client.newBuilder().socketFactory(PhoneSocks5Sockets(it)).dns(PhoneSocks5Sockets.TailnetNames).build()
        } ?: client
        val request = Request.Builder().url(base + path)
            .post(body.toRequestBody("application/json".toMediaType()))
            .build()
        runCatching { route.newCall(request).execute().use { it.code } }.getOrNull()
    }
}
