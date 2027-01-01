#!/usr/bin/env bash
# Build the signed Scorch release APK.
#
#   npm run apk        # build web, cap sync android, then this script
#
# Signing material is fetched from Doppler (project agent-apis, config prd) into
# a private temp directory and deleted again on exit. Nothing is written into the
# repo and no secret is ever echoed.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
out_dir="$root/ota-out"
apk_out="$out_dir/scorch-release.apk"

android_run="${ANDROID_RUN:-$HOME/.local/bin/android-run}"
doppler_bin="${DOPPLER_BIN:-$HOME/.local/bin/doppler}"
[[ -x "$doppler_bin" ]] || doppler_bin="$(command -v doppler || true)"
doppler_project="${DOPPLER_PROJECT:-agent-apis}"
doppler_config="${DOPPLER_CONFIG:-prd}"

if [[ ! -x "$android_run" ]]; then
  echo "android-run wrapper not found at $android_run (override with ANDROID_RUN)." >&2
  exit 1
fi
if [[ -z "$doppler_bin" || ! -x "$doppler_bin" ]]; then
  echo "Doppler CLI not found (override with DOPPLER_BIN)." >&2
  exit 1
fi

signing_dir="$(mktemp -d "${TMPDIR:-$HOME/.cache/scratch}/scorch-signing.XXXXXX")"
chmod 700 "$signing_dir"
cleanup() { rm -rf "$signing_dir"; }
trap cleanup EXIT

fetch_secret() { # name -> stdout, never echoed
  "$doppler_bin" secrets get "$1" --project "$doppler_project" --config "$doppler_config" --plain 2>/dev/null
}

keystore_b64="$(fetch_secret SCORCH_ANDROID_KEYSTORE_B64)" || {
  echo "Could not read SCORCH_ANDROID_KEYSTORE_B64 from Doppler." >&2; exit 1; }
keystore="$signing_dir/scorch-release.keystore"
printf '%s' "$keystore_b64" | base64 -d > "$keystore"
chmod 600 "$keystore"
unset keystore_b64

export SCORCH_ANDROID_KEYSTORE_PATH="$keystore"
export SCORCH_ANDROID_KEYSTORE_PASSWORD="$(fetch_secret SCORCH_ANDROID_KEYSTORE_PASSWORD)"
export SCORCH_ANDROID_KEY_ALIAS="$(fetch_secret SCORCH_ANDROID_KEY_ALIAS)"
export SCORCH_ANDROID_KEY_PASSWORD="$(fetch_secret SCORCH_ANDROID_KEY_PASSWORD)"
export SCORCH_VERSION_CODE="${SCORCH_VERSION_CODE:-1}"
export SCORCH_VERSION_NAME="${SCORCH_VERSION_NAME:-1.0.0}"

if [[ ! -s "$keystore" ]]; then
  echo "Decoded keystore is empty; the Doppler secret is malformed." >&2
  exit 1
fi

echo "Building the release APK (gradle assembleRelease)…"
cd "$root/android"
"$android_run" ./gradlew --no-daemon assembleRelease

built="$root/android/app/build/outputs/apk/release/app-release.apk"
if [[ ! -f "$built" ]]; then
  echo "Expected APK not found at $built" >&2
  exit 1
fi

mkdir -p "$out_dir"
cp "$built" "$apk_out"

apksigner_bin="${APKSIGNER:-$HOME/Android/Sdk/build-tools/36.0.0/apksigner}"
if [[ ! -x "$apksigner_bin" ]]; then
  echo "apksigner not found at $apksigner_bin (override with APKSIGNER)." >&2
  exit 1
fi

echo
echo "APK:      $apk_out"
echo "sha256:   $(sha256sum "$apk_out" | cut -d' ' -f1)"
echo "size:     $(stat -c %s "$apk_out") bytes"
echo
echo "apksigner verify:"
"$apksigner_bin" verify --print-certs "$apk_out"
