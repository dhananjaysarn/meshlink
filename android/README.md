# android/ (Phase 1 skeleton - UNTESTED, never built)
Open this folder in Android Studio, sync Gradle, fix version mismatches, build.
Files: transport/Transport.kt (interface), NearbyTransport.kt (Google Nearby Connections), security/KeystoreKeys.kt (hardware-backed wrapping),
service/MeshService.kt (foreground service), MainActivity.kt (permissions + placeholder screen), AndroidManifest.xml (permissions).
Next: bridge to core/ with UniFFI (Kotlin bindings from Rust), SQLCipher/Room storage, QR scan (ML Kit) -> sim/contact_qr.py format, port UI.
Hardware tests: HW-1 (two phones, airplane mode + Bluetooth/Wi-Fi on), HW-2 (A>B>C, B sees ciphertext only).
