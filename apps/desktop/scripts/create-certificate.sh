#!/bin/sh
# Makes the certificate that signs every macOS release, once. See docs/manual-tasks.md, M-18.
# Prints where things are, never what is in them.
set -eu
umask 077

name="Sharely"
folder="$HOME/Sharely signing"
keychain="$HOME/Library/Keychains/login.keychain-db"

if security find-identity -p codesigning "$keychain" | grep -q "\"$name\""; then
  echo "This Mac already has the certificate \"$name\". Nothing was changed."
  exit 0
fi
if [ -e "$folder" ]; then
  echo "\"$folder\" is there already. To use that certificate on this Mac, open the .p12 file in it."
  echo "A new certificate would make everybody grant the permission again, so nothing was changed."
  exit 1
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cat > "$work/request.cnf" <<REQUEST
[req]
distinguished_name = name
x509_extensions = use
prompt = no
[name]
CN = $name
[use]
basicConstraints = critical, CA:false
keyUsage = critical, digitalSignature
extendedKeyUsage = critical, codeSigning
REQUEST

# The openssl of the system: the files of newer versions cannot be opened by the keychain.
openssl=/usr/bin/openssl
"$openssl" rand -hex 24 > "$work/password.txt"
# With one file for both, openssl wants the second password on its second line.
cp "$work/password.txt" "$work/key-password.txt"
"$openssl" req -x509 -newkey rsa:3072 -sha256 -days 10950 -config "$work/request.cnf" \
  -keyout "$work/key.pem" -out "$work/certificate.pem" -passout "file:$work/password.txt" 2>/dev/null
"$openssl" pkcs12 -export -name "$name" -inkey "$work/key.pem" -in "$work/certificate.pem" \
  -passin "file:$work/key-password.txt" -out "$work/sharely-signing.p12" \
  -passout "file:$work/password.txt"

mkdir "$folder"
mv "$work/sharely-signing.p12" "$work/password.txt" "$folder/"

# Through the input, so that the password is not in the list of running programs.
printf 'import "%s" -k "%s" -f pkcs12 -P "%s" -T /usr/bin/codesign\n' \
  "$folder/sharely-signing.p12" "$keychain" "$(cat "$folder/password.txt")" |
  security -i > /dev/null

if ! security find-identity -p codesigning "$keychain" | grep -q "\"$name\""; then
  echo "The files are in \"$folder\", but the keychain did not take the certificate."
  exit 1
fi
echo "Done. The certificate \"$name\" is in the keychain of this Mac."
echo "Back up both files in \"$folder\" now, and keep them out of the repository."
