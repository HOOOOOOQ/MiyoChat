#!/usr/bin/env bash
# =============================================================================
# gen-keystore.sh — membuat keystore release MiyoChat secara lokal
# (PC/Linux/macOS, atau Termux di Android) dengan hasil setara workflow
# .github/workflows/setup-keystore.yml.
#
# Pemakaian:
#   tools/gen-keystore.sh [folder-output]
#
# Output di folder (default: ./keystore-miyochat-new):
#   miyochat-new-release.jks    keystore RSA 2048, validity 10000 hari
#   keystore-base64.txt         isi untuk MIYOCHAT_NEW_KEYSTORE_BASE64
#   passwords.txt               password store & key + alias
#   SHA-1-SHA-256.txt           fingerprint untuk Google Cloud & Firebase (identitas BARU)
#
# PENTING: simpan folder ini di tempat aman lalu HAPUS setelah password
# dimasukkan ke GitHub Secrets. Kehilangan keystore = tidak bisa memperbarui
# aplikasi di Play Store.
# =============================================================================
set -euo pipefail

OUT_DIR="${1:-./keystore-miyochat-new}"
ALIAS="${MIYOCHAT_NEW_KEY_ALIAS:-miyochat-prod}"
VALIDITY="${KEY_VALIDITY_DAYS:-10000}"
DNAME="${KEY_DNAME:-CN=MiyoChat, OU=Mobile, O=MiyoChat, L=Karawang, ST=Jawa Barat, C=ID}"

log()  { printf '\033[1;35m[keystore]\033[0m %s\n' "$*"; }
die()  { printf '\033[1;31m[keystore][err]\033[0m %s\n' "$*" >&2; exit 1; }

command -v base64 >/dev/null 2>&1 || die "base64 tidak ditemukan"

mkdir -p "$OUT_DIR"
chmod 700 "$OUT_DIR"
STORE="$OUT_DIR/miyochat-new-release.jks"

if [ -f "$STORE" ]; then
  die "Keystore sudah ada: $STORE — pindahkan/hapus dulu agar tidak tertimpa."
fi

random_password() {
  # 32 karakter hex (alfanumerik; tanpa simbol yang menyulitkan shell/Gradle).
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex 16
  else
    od -An -N16 -tx1 /dev/urandom | tr -d '[:space:]'
  fi
}

STORE_PASSWORD="${MIYOCHAT_NEW_KEYSTORE_PASSWORD:-$(random_password)}"

# -----------------------------------------------------------------------------
# PENTING: PKCS12 hanya punya SATU password.
#
# keytool menolak `-keypass` yang berbeda dari `-storepass` untuk PKCS12 dan
# mencetak:
#   Warning: Different store and key passwords not supported for PKCS12
#   Keystores. Ignoring user-specified keypass value.
# Artinya keystore tersimpan dengan password STORE saja. Kalau KEY_PASSWORD
# diisi nilai acak yang berbeda (perilaku versi lama skrip ini), Gradle nanti
# mencoba keyPassword itu dan gagal dengan pesan membingungkan:
#   Given final block not properly padded
# Jadi KEY_PASSWORD WAJIB sama dengan STORE_PASSWORD. Bukan pilihan desain,
# melainkan batasan format.
# -----------------------------------------------------------------------------
if [ -n "${MIYOCHAT_NEW_KEY_PASSWORD:-}" ] && [ "${MIYOCHAT_NEW_KEY_PASSWORD}" != "${STORE_PASSWORD}" ]; then
  die "MIYOCHAT_NEW_KEY_PASSWORD berbeda dari MIYOCHAT_NEW_KEYSTORE_PASSWORD.
       Keystore PKCS12 hanya mendukung satu password, jadi nilai berbeda akan
       diabaikan keytool dan membuat build APK gagal saat menandatangani.
       Kosongkan MIYOCHAT_NEW_KEY_PASSWORD (skrip akan menyamakannya), atau isi sama persis."
fi
KEY_PASSWORD="${MIYOCHAT_NEW_KEY_PASSWORD:-$STORE_PASSWORD}"

command -v keytool >/dev/null 2>&1 || die "keytool tidak ditemukan. Pasang JDK 17 (Termux: pkg install openjdk-17)."

log "membuat keystore RSA 2048 (validity $VALIDITY hari, alias $ALIAS)"
keytool -genkeypair \
  -keystore "$STORE" \
  -storetype PKCS12 \
  -alias "$ALIAS" \
  -keyalg RSA \
  -keysize 2048 \
  -validity "$VALIDITY" \
  -storepass "$STORE_PASSWORD" \
  -keypass "$STORE_PASSWORD" \
  -dname "$DNAME"

log "menulis file pendamping"
base64 < "$STORE" | tr -d '\n' > "$OUT_DIR/keystore-base64.txt"

cat > "$OUT_DIR/passwords.txt" <<EOF
MiyoChat keystore — RAHASIA
Dibuat: $(date -u +%Y-%m-%dT%H:%M:%SZ)

MIYOCHAT_NEW_KEY_ALIAS=$ALIAS
MIYOCHAT_NEW_KEYSTORE_PASSWORD=$STORE_PASSWORD
MIYOCHAT_NEW_KEY_PASSWORD=$KEY_PASSWORD
# Keduanya SELALU sama: keystore PKCS12 hanya mendukung satu password.

GitHub Secrets BARU yang harus dibuat (jangan timpa secret legacy):
  MIYOCHAT_NEW_KEYSTORE_BASE64   = isi keystore-base64.txt
  MIYOCHAT_NEW_KEYSTORE_PASSWORD = $STORE_PASSWORD
  MIYOCHAT_NEW_KEY_ALIAS         = $ALIAS
  MIYOCHAT_NEW_KEY_PASSWORD      = $KEY_PASSWORD
EOF
chmod 600 "$OUT_DIR/passwords.txt" "$OUT_DIR/keystore-base64.txt"

log "mengambil SHA-1 dan SHA-256"
{
  echo "MiyoChat keystore fingerprints"
  echo "Package name: apps.miyochat.my.id"
  echo
  keytool -list -v -keystore "$STORE" -alias "$ALIAS" -storepass "$STORE_PASSWORD" |
    grep -E "SHA1:|SHA256:|Valid from:|Alias name:|Owner:" | sed 's/^[[:space:]]*//'
} | tee "$OUT_DIR/SHA-1-SHA-256.txt"

cat <<EOF

============================================================================
LANGKAH SELANJUTNYA
1. Google Cloud Console → APIs & Services → Credentials
   → Create OAuth client ID → Android
     Package name : apps.miyochat.my.id
     SHA-1        : (lihat SHA-1-SHA-256.txt)
   → Create OAuth client ID → Web application (ID baru untuk MIYOCHAT_NEW_GOOGLE_WEB_CLIENT_ID)
2. Firebase project BARU → Project settings → Your apps → Add app (Android)
     Package name : apps.miyochat.my.id
     SHA-1 / SHA-256 : tempel dari file di atas
   → Unduh google-services.json BARU → Base64 → Secret MIYOCHAT_NEW_GOOGLE_SERVICES_JSON_BASE64
3. GitHub → Settings → Secrets and variables → Actions:
     simpan 4 secret MIYOCHAT_NEW_KEYSTORE_* dari passwords.txt
     isi variable MIYOCHAT_NEW_RELEASE_SHA1 dengan SHA-1 baru
4. HAPUS folder $OUT_DIR setelah secret tersimpan.
============================================================================
EOF
