#!/bin/bash
# Runs a command that can sign with the certificate in APPLE_CERTIFICATE (base64 of the .p12) and
# APPLE_CERTIFICATE_PASSWORD. It is in a keychain of its own, which is gone afterwards, also when
# the command fails or is stopped.
set -euo pipefail
umask 077
: "${APPLE_CERTIFICATE:?is not set}" "${APPLE_CERTIFICATE_PASSWORD:?is not set}"

work=$(mktemp -d)
keychain="$work/signing.keychain-db"
before=()
while IFS= read -r line; do
  [ -n "$line" ] && before+=("$line")
done < <(security list-keychains -d user | sed -E 's/^ *"(.*)"$/\1/')

clean_up() {
  security list-keychains -d user -s ${before[@]+"${before[@]}"} || true
  security delete-keychain "$keychain" 2> /dev/null || true
  rm -rf "$work"
}
trap clean_up EXIT
trap 'exit 130' INT TERM HUP

printf '%s' "$APPLE_CERTIFICATE" | base64 -D > "$work/certificate.p12"
password=$(/usr/bin/openssl rand -hex 24)
# Through the input, so that no password is in the list of running programs.
security -i > /dev/null << COMMANDS
create-keychain -p "$password" "$keychain"
set-keychain-settings -lut 7200 "$keychain"
unlock-keychain -p "$password" "$keychain"
import "$work/certificate.p12" -k "$keychain" -f pkcs12 -P "$APPLE_CERTIFICATE_PASSWORD" -T /usr/bin/codesign
set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$password" "$keychain"
COMMANDS
rm "$work/certificate.p12"
security list-keychains -d user -s "$keychain" ${before[@]+"${before[@]}"}
if ! security find-identity -p codesigning "$keychain" | grep -q '1) '; then
  echo "The certificate could not be read. Is APPLE_CERTIFICATE_PASSWORD right?" >&2
  exit 1
fi

# Tauri would import the certificate again, and only knows those of Apple.
unset APPLE_CERTIFICATE APPLE_CERTIFICATE_PASSWORD password
# A secret that does not exist arrives as an empty text, which would turn notarizing on.
for name in APPLE_SIGNING_IDENTITY APPLE_API_ISSUER APPLE_API_KEY APPLE_API_KEY_PATH; do
  [ -n "${!name:-}" ] || unset "$name"
done
# Not `exec`: then nothing would be left to clean up. In the background, so that a signal is
# answered at once.
"$@" &
wait $!
