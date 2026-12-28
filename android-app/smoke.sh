#!/usr/bin/env bash
# install on the emulator, open the app, wait until the chat screen has loaded
adb install -r android-app/app/build/outputs/apk/debug/app-debug.apk || exit 1
adb logcat -c
adb shell am start -n com.meshlink.chat/.MainActivity || exit 1
for i in $(seq 1 45); do sleep 2; adb logcat -d -s MeshLink | grep -q 'page:MeshLink' && { echo "chat screen loaded"; exit 0; }; done
echo "::error::$(adb logcat -d | grep -E 'MeshLink|AndroidRuntime|DEBUG|linker' | tail -c 1500 | tr '\r\n' '  ')"
exit 1
