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
  sleep 15 # hosted Macs draw slowly
  xcrun simctl io "$DEVICE" screenshot --type=png "shots/$name.png" 2>/dev/null
}
xcrun simctl launch "$DEVICE" $APP -demo song >/dev/null # the first launch is slow
sleep 40
shot song -demo song
shot loading -demo loading
shot explain -demo explain -cover blue
shot slang -demo slang -cover black
shot settings -demo settings
shot access -demo access
shot key -demo key -cover blue
shot saving0 -demo saving
for i in 1 2 3 4 5 6 7; do xcrun simctl io "$DEVICE" screenshot --type=png shots/saving$i.png 2>/dev/null; done
xcrun simctl terminate "$DEVICE" $APP; sleep 4
xcrun simctl io "$DEVICE" screenshot --type=png shots/home.png 2>/dev/null

# Small copies in the log, for reviewers who cannot download the full pictures.
for file in shots/*.png; do
  sips -s format jpeg -s formatOptions 70 --resampleWidth 603 "$file" --out /tmp/small.jpg >/dev/null
  echo "SHOT $(basename "$file" .png)"
  base64 -i /tmp/small.jpg | fold -w 4000 | sed 's/^/B64 /'
done
