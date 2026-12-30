#!/bin/bash
# Opens every screen with the made-up song and photographs it. Usage: screenshots.sh <simulator id>
set -e
DEVICE=$1
APP=com.adeandreansyah.glance
mkdir -p shots
xcrun simctl boot "$DEVICE" 2>/dev/null || true
xcrun simctl bootstatus "$DEVICE" -b >/dev/null
xcrun simctl install "$DEVICE" ios/build/Build/Products/Debug-iphonesimulator/Glance.app
xcrun simctl status_bar "$DEVICE" override --time 9:41 --batteryLevel 100 || true
shot() { # name, launch arguments
  local name=$1; shift
  xcrun simctl terminate "$DEVICE" $APP 2>/dev/null || true
  xcrun simctl launch "$DEVICE" $APP "$@" >/dev/null
  sleep 12 # hosted Macs draw slowly
  xcrun simctl io "$DEVICE" screenshot --type=png "shots/$name.png" 2>/dev/null
}
shot song -demo song
shot loading -demo loading
shot explain -demo explain -cover blue
shot slang -demo slang -cover black
shot settings -demo settings
shot access -demo access
shot key -demo key -cover blue
