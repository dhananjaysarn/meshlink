// UNTESTED skeleton. Versions are starting points: open in Android Studio, let it sync, adjust.
plugins { id("com.android.application"); id("org.jetbrains.kotlin.android") }
android {
    namespace = "com.meshlink.app"
    compileSdk = 34
    defaultConfig { applicationId = "com.meshlink.app"; minSdk = 26; targetSdk = 34; versionCode = 1; versionName = "0.1.0" }
    buildFeatures { compose = true }
    composeOptions { kotlinCompilerExtensionVersion = "1.5.14" }
    kotlinOptions { jvmTarget = "17" }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
}
// Later (add when wiring storage / QR): androidx.room, net.zetetic:sqlcipher-android, com.google.mlkit:barcode-scanning
dependencies {
    implementation("com.google.android.gms:play-services-nearby:19.3.0")
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.activity:activity-compose:1.9.1")
    implementation(platform("androidx.compose:compose-bom:2024.06.00"))
    implementation("androidx.compose.material3:material3")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.8.1")
}
