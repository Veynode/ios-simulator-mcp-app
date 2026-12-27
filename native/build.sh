# Builds sound and smaller, for Macs with either processor. Needs Xcode.
set -e
cd "$(dirname "$0")"
parts=$(mktemp -d)
build() {
  name=$1
  shift
  for processor in arm64 x86_64; do
    xcrun swiftc -O -target "$processor-apple-macos14.4" "$name.swift" -o "$parts/$processor" "$@"
    strip "$parts/$processor"
  done
  lipo -create "$parts/arm64" "$parts/x86_64" -output "$name"
  codesign --force --sign - --identifier "com.veynode.ios-simulator-$name" "$name"
}
# macOS asks the person whether it may record, and shows them this.
build sound -Xlinker -sectcreate -Xlinker __TEXT -Xlinker __info_plist -Xlinker Info.plist
build smaller
rm -r "$parts"
