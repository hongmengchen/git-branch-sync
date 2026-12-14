#!/bin/bash
set -euo pipefail

# Verify the mounted distributable as well as the original signed bundle.
# Pass --smoke-only on an Intel runner after downloading the DMG artifact.
mode=${1:-verify}
mount_dir=""
smoke_pid=""
cleanup() {
  if [ -n "$smoke_pid" ]; then kill "$smoke_pid" 2>/dev/null || true; wait "$smoke_pid" 2>/dev/null || true; fi
  if [ -n "$mount_dir" ]; then hdiutil detach "$mount_dir" -quiet || true; rmdir "$mount_dir" || true; fi
}
trap cleanup EXIT

smoke() {
  local app="$1" arch="$2" log="${RUNNER_TEMP:-/tmp}/harness-desk-$2-smoke.log"
  local data
  data=$(mktemp -d "${RUNNER_TEMP:-/tmp}/harness-desk-$2-data.XXXXXX")
  BRANCH_SYNC_SMOKE_TEST=1 "$app/Contents/MacOS/Harness Desk" --user-data-dir="$data" > "$log" 2>&1 &
  smoke_pid=$!
  local ready=0
  for _ in {1..30}; do
    if grep -Fxq 'BRANCH_SYNC_WINDOW_LOADED' "$log"; then ready=1; break; fi
    if ! kill -0 "$smoke_pid" 2>/dev/null; then break; fi
    sleep 1
  done
  if [ "$ready" -ne 1 ]; then echo 'Electron window did not finish loading' >&2; cat "$log"; return 1; fi
  sleep 5
  if ! kill -0 "$smoke_pid" 2>/dev/null; then echo 'Application exited after loading its window' >&2; cat "$log"; return 1; fi
  kill "$smoke_pid"
  wait "$smoke_pid" 2>/dev/null || true
  smoke_pid=""
}

verify_app() {
  local app="$1" expected_arch="$2" info helper_count=0 helper
  test -d "$app"
  test "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Contents/Info.plist")" = 'com.hongmengchen.branchsync'
  test "$(lipo -archs "$app/Contents/MacOS/Harness Desk")" = "$expected_arch"
  test -s "$app/Contents/Resources/app.asar"
  test -f "$app/Contents/Resources/app.asar.unpacked/sync.ps1"
  test -f "$app/Contents/Resources/app.asar.unpacked/electron/run-sync.ps1"
  codesign --verify --deep --strict --verbose=2 "$app"
  info=$(codesign -dv --verbose=4 "$app" 2>&1)
  printf '%s\n' "$info"
  printf '%s\n' "$info" | grep -Fx 'Identifier=com.hongmengchen.branchsync'
  printf '%s\n' "$info" | grep -Fx 'Signature=adhoc'
  printf '%s\n' "$info" | grep -Fx 'TeamIdentifier=not set'
  printf '%s\n' "$info" | grep -E '^Sealed Resources version=' >/dev/null
  codesign --verify --deep --strict --verbose=2 "$app/Contents/Frameworks/Electron Framework.framework"
  while IFS= read -r -d '' helper; do
    codesign --verify --deep --strict --verbose=2 "$helper"
    helper_count=$((helper_count + 1))
  done < <(find "$app/Contents/Frameworks" -type d -name '*.app' -print0)
  test "$helper_count" -gt 0
}

for architecture in arm64 x64; do
  if [ "$mode" = '--smoke-only' ] && [ "$architecture" != x64 ]; then continue; fi
  if [ "$mode" = '--smoke-only' ]; then pattern="release/*-mac-Intel-x64.dmg"; else pattern="release/*-mac-$architecture.dmg"; fi
  # The glob must match exactly one distributable.
  files=( $pattern )
  test "${#files[@]}" -eq 1 && test -f "${files[0]}"
  dmg=${files[0]}
  expected_arch=$architecture
  [ "$architecture" != x64 ] || expected_arch=x86_64
  hdiutil verify "$dmg"
  mount_dir=$(mktemp -d "${RUNNER_TEMP:-/tmp}/harness-desk-dmg.XXXXXX")
  hdiutil attach -readonly -nobrowse -mountpoint "$mount_dir" "$dmg" >/dev/null
  app="$mount_dir/Harness Desk.app"
  verify_app "$app" "$expected_arch"
  if [ "$mode" != '--smoke-only' ]; then
    if [ "$architecture" = arm64 ]; then built='release/mac-arm64/Harness Desk.app'; else built='release/mac/Harness Desk.app'; fi
    verify_app "$built" "$expected_arch"
    diff -qr "$built" "$app"
  fi
  if { [ "$mode" = '--smoke-only' ] && [ "$(uname -m)" = x86_64 ]; } || { [ "$mode" != '--smoke-only' ] && [ "$architecture" = arm64 ] && [ "$(uname -m)" = arm64 ]; }; then
    smoke "$app" "$architecture"
  elif [ "$mode" = '--smoke-only' ]; then
    echo 'Intel smoke test requires an Intel runner' >&2; exit 1
  fi
  hdiutil detach "$mount_dir" -quiet
  rmdir "$mount_dir"
  mount_dir=""
done
