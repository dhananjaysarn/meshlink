# Build MeshLink (no laptop needed: GitHub builds it for you)
What you get today: a debug APK of the Phase 1 SKELETON (permission screen only). It is NOT a working messenger yet; it proves the Android project builds.

## A) From your phone (Termux)
1. Create a free GitHub account and an empty repo named `meshlink`. Create a Personal Access Token (Settings > Developer settings, repo scope).
2. Install Termux (F-Droid), then:
```
pkg install git unzip
termux-setup-storage
cd ~ && unzip ~/storage/downloads/meshlink.zip && cd meshlink
git init -b main && git add . && git commit -m "MeshLink"
git remote add origin https://github.com/YOUR_USER/meshlink.git
git push -u origin main        # password = your token
```
3. GitHub > Actions tab > "ci" (it starts by itself; or Run workflow). Three jobs: sim (Python), rust (cargo test + Rust/Python interop), android (builds the APK).
4. Open the finished run > Artifacts > `meshlink-debug-apk` > download > install (allow "unknown sources" for your browser/file manager).
5. If a job is red, open it and copy the red error lines to Claude; fix, push, repeat.

## B) On a PC
- Rust core: install Rust (rustup), then `cd core && cargo test`.
- Simulator: `pip install cryptography && cd sim && python3 -m unittest`.
- Android: open `android/` in Android Studio, let it sync, press Run on a phone with USB debugging.

## Then: hardware test HW-1
Install the APK on two phones, turn on airplane mode, then Bluetooth and Wi-Fi, and test (messaging UI comes in the next milestone).
