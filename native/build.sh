# Builds sound, for Macs with either processor. Needs Xcode.
set -e
cd "$(dirname "$0")"
parts=$(mktemp -d)
for processor in arm64 x86_64; do
  xcrun swiftc -O -target "$processor-apple-macos14.4" sound.swift -o "$parts/$processor" \
    -Xlinker -sectcreate -Xlinker __TEXT -Xlinker __info_plist -Xlinker Info.plist
  strip "$parts/$processor"
done
lipo -create "$parts/arm64" "$parts/x86_64" -output sound
codesign --force --sign - --identifier com.veynode.ios-simulator-sound sound
rm -r "$parts"
