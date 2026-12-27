package com.meshlink.app.transport

import android.content.Context
import com.google.android.gms.nearby.Nearby
import com.google.android.gms.nearby.connection.*

/** Google Nearby Connections (P2P_CLUSTER). UNTESTED: verify on two physical phones (HW-1). */
class NearbyTransport(ctx: Context, private val rotatingName: () -> String) : Transport {
    override val name = "nearby"
    private val client = Nearby.getConnectionsClient(ctx)
    private val strategy = Strategy.P2P_CLUSTER
    private val service = "com.meshlink.mlp1"
    private var l: Transport.Listener? = null
    private val connected = mutableSetOf<String>()

    private val payloads = object : PayloadCallback() {
        override fun onPayloadReceived(id: String, p: Payload) { p.asBytes()?.let { l?.onPacket(id, it) } }
        override fun onPayloadTransferUpdate(id: String, u: PayloadTransferUpdate) {}
    }
    private val conn = object : ConnectionLifecycleCallback() {
        override fun onConnectionInitiated(id: String, info: ConnectionInfo) { client.acceptConnection(id, payloads) } // TODO: verify identity via MLP/1 handshake before trusting
        override fun onConnectionResult(id: String, r: ConnectionResolution) { if (r.status.isSuccess) { connected += id; l?.onPeerFound(id) } }
        override fun onDisconnected(id: String) { connected -= id; l?.onPeerLost(id) }
    }
    private val disco = object : EndpointDiscoveryCallback() {
        override fun onEndpointFound(id: String, info: DiscoveredEndpointInfo) { client.requestConnection(rotatingName(), id, conn) }
        override fun onEndpointLost(id: String) {}
    }

    override suspend fun isAvailable() = true // TODO: check Play Services + Bluetooth/Wi-Fi state + permissions
    override fun start(listener: Transport.Listener) {
        l = listener
        client.startAdvertising(rotatingName(), service, conn, AdvertisingOptions.Builder().setStrategy(strategy).build())
        client.startDiscovery(service, disco, DiscoveryOptions.Builder().setStrategy(strategy).build())
    }
    override fun stop() { client.stopAllEndpoints(); client.stopAdvertising(); client.stopDiscovery(); connected.clear() }
    override fun send(peerId: String, bytes: ByteArray): Boolean {
        if (peerId !in connected || bytes.size > 32768) return false   // BYTES payload limit ~32 KB
        client.sendPayload(peerId, Payload.fromBytes(bytes)); return true
    }
}
