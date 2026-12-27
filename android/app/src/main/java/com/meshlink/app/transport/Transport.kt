package com.meshlink.app.transport

/** One radio/network technology. Core code only sees this interface (see docs/architecture.md). */
interface Transport {
    val name: String
    suspend fun isAvailable(): Boolean              // capability detection; never assume support
    fun start(listener: Listener)                   // advertise + discover
    fun stop()
    fun send(peerId: String, bytes: ByteArray): Boolean

    interface Listener {
        fun onPeerFound(peerId: String)
        fun onPeerLost(peerId: String)
        fun onPacket(peerId: String, bytes: ByteArray)   // raw MLP/1 packet; core validates it
    }
}
