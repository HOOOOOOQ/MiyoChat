#!/usr/bin/env bash
# =============================================================================
# patch_android.sh — menyiapkan project Android Flutter MiyoChat.
# IDEMPOTEN: aman dijalankan berkali-kali; setiap blok ditandai dengan marker.
#
# Yang dilakukan:
#   1. applicationId = com.miyochat.app  (namespace tetap, MainActivity aman)
#   2. minSdk 23
#   3. Permission INTERNET, CAMERA, POST_NOTIFICATIONS (+ media Android 13)
#   4. Deep link miyochat://link (untuk QR pairing)
#   5. Signing release dari android/key.properties (bila ada)
#   6. Plugin Google Services HANYA bila android/app/google-services.json ada
#   7. Ikon notifikasi FCM default (ic_stat_miyo) + channel miyochat_messages
#   8. Label aplikasi "MiyoChat"
#
# Pemakaian:
#   tools/patch_android.sh [path-ke-mobile]
# Variabel:
#   ANDROID_DIR   override folder android (default: <mobile>/android)
# =============================================================================
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MOBILE="${1:-$ROOT/mobile}"
ANDROID_DIR="${ANDROID_DIR:-$MOBILE/android}"
APP_DIR="$ANDROID_DIR/app"

log()  { printf '\033[1;36m[android]\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[android][warn]\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[1;31m[android][err]\033[0m %s\n' "$*" >&2; exit 1; }

[ -d "$ANDROID_DIR" ] || die "Folder android tidak ada: $ANDROID_DIR (jalankan flutter create dulu)"
command -v python3 >/dev/null 2>&1 || die "python3 wajib ada"

APP_ID="com.miyochat.app"
MIN_SDK="${MIN_SDK:-23}"
# compileSdk/targetSdk: kamera (mobile_scanner 6.x → androidx.camera) butuh 35.
COMPILE_SDK="${COMPILE_SDK:-35}"
TARGET_SDK="${TARGET_SDK:-35}"
# NDK: plugin (mobile_scanner, flutter_secure_storage, dll.) minta 27.x;
# memakai versi tertinggi aman karena NDK bersifat backward compatible.
# Kosongkan (NDK_VERSION="") untuk memakai ndkVersion bawaan Flutter.
NDK_VERSION="${NDK_VERSION-27.0.12077973}"
MARKER="miyochat-patch"

log "mematch: $ANDROID_DIR"

# -----------------------------------------------------------------------------
# 1–6. Patch Gradle (mendukung build.gradle dan build.gradle.kts).
# -----------------------------------------------------------------------------
patch_gradle() {
  local file="$1"
  [ -f "$file" ] || return 0
  python3 - "$file" "$APP_ID" "$MIN_SDK" "$MARKER" "$APP_DIR" "$COMPILE_SDK" "$TARGET_SDK" "$NDK_VERSION" <<'PY'
import sys, re, pathlib

path, app_id, min_sdk, marker, app_dir, compile_sdk, target_sdk, ndk_version = sys.argv[1:9]
p = pathlib.Path(path)
src = p.read_text()
kts = path.endswith('.kts')
has_google_services = pathlib.Path(app_dir, 'google-services.json').exists()

# Hapus blok lama (idempoten) agar konfigurasi selalu mengikuti env terbaru.
src = re.sub(rf"\n// >>> {marker}.*?// <<< {marker}\n", "\n", src, flags=re.S)

# ---------------------------------------------------------------------------
# SDK diubah PER BARIS di blok `android { }` asli — bukan dengan menambah blok
# `android { }` kedua (dua blok saling menimpa defaultConfig/buildTypes).
# Dua gaya template didukung:
#   lama : compileSdkVersion flutter.compileSdkVersion
#   baru : compileSdk = flutter.compileSdkVersion   (juga di Groovy modern)
# ---------------------------------------------------------------------------
SDK_TARGETS = [
    (("compileSdkVersion", "compileSdk"), str(compile_sdk)),
    (("targetSdkVersion", "targetSdk"), str(target_sdk)),
    (("minSdkVersion", "minSdk"), str(min_sdk)),
]

lines = src.split("\n")
changed = {}


def rewrite_sdk_lines(lines):
    out = []
    for line in lines:
        stripped = line.strip()
        indent = line[: len(line) - len(line.lstrip())]
        replaced = False
        for keys, value in SDK_TARGETS:
            for key in keys:
                # Hanya baris yang DIAWALI nama kunci (mis. `compileSdk = ...`).
                if re.match(rf"^{key}\b\s*(=|\s)\s*[^\n]*$", stripped):
                    out.append(f"{indent}{key} = {value}" if kts else f"{indent}{key} {value}")
                    changed[key] = changed.get(key, 0) + 1
                    replaced = True
                    break
            if replaced:
                break
        if not replaced:
            out.append(line)
    return out


src = "\n".join(rewrite_sdk_lines(lines))

# ndkVersion: samakan dengan permintaan plugin (bila NDK_VERSION diisi).
if ndk_version:
    src = re.sub(
        r"(?m)^(\s*)ndkVersion\s*=?\s*[^\n]+",
        lambda m: f'{m.group(1)}ndkVersion = "{ndk_version}"' if kts
        else f'{m.group(1)}ndkVersion "{ndk_version}"',
        src,
        count=1,
    )

# applicationId: juga hanya pada baris yang diawali applicationId.
src = re.sub(
    r'(?m)^(\s*)applicationId\s*(=|)\s*"[^"]*"',
    (lambda m: f'{m.group(1)}applicationId = "{app_id}"') if kts
    else (lambda m: f'{m.group(1)}applicationId "{app_id}"'),
    src,
    count=1,
)

# ---------------------------------------------------------------------------
# Signing: hanya ditambahkan bila blok signingConfigs belum ada.
# ---------------------------------------------------------------------------
if "signingConfigs" not in src:
    if kts:
        block = f"""
// >>> {marker} (dibuat otomatis oleh tools/patch_android.sh — jangan edit manual)
import java.util.Properties
import java.io.FileInputStream

val miyoKeyProps = Properties()
val miyoKeyFile = rootProject.file("key.properties")
if (miyoKeyFile.exists()) {{
    miyoKeyProps.load(FileInputStream(miyoKeyFile))
}}

android {{
    signingConfigs {{
        // Guard: bila key.properties tidak ada, build tetap memakai debug
        // signing (APK terbentuk, hanya belum siap rilis).
        create("release") {{
            if (miyoKeyFile.exists()) {{
                keyAlias = miyoKeyProps["keyAlias"] as String
                keyPassword = miyoKeyProps["keyPassword"] as String
                storeFile = file(miyoKeyProps["storeFile"] as String)
                storePassword = miyoKeyProps["storePassword"] as String
            }}
        }}
    }}
    buildTypes {{
        getByName("release") {{
            if (miyoKeyFile.exists()) {{
                signingConfig = signingConfigs.getByName("release")
            }}
            isMinifyEnabled = false
            isShrinkResources = false
        }}
    }}
}}
// <<< {marker}
"""
        if has_google_services:
            block += 'apply(plugin = "com.google.gms.google-services")\n'
    else:
        block = f"""
// >>> {marker} (dibuat otomatis oleh tools/patch_android.sh — jangan edit manual)
def miyoKeyFile = rootProject.file("key.properties")
def miyoKeyProps = new Properties()
if (miyoKeyFile.exists()) {{
    miyoKeyProps.load(new FileInputStream(miyoKeyFile))
}}

android {{
    signingConfigs {{
        create("release") {{
            if (miyoKeyFile.exists()) {{
                keyAlias miyoKeyProps["keyAlias"]
                keyPassword miyoKeyProps["keyPassword"]
                storeFile file(miyoKeyProps["storeFile"])
                storePassword miyoKeyProps["storePassword"]
            }}
        }}
    }}
    buildTypes {{
        release {{
            if (miyoKeyFile.exists()) {{
                signingConfig signingConfigs.release
            }}
            minifyEnabled false
            shrinkResources false
        }}
    }}
}}
// <<< {marker}
"""
        if has_google_services:
            block += 'apply plugin: "com.google.gms.google-services"\n'
    src = src.rstrip() + "\n" + block

p.write_text(src)
print(f"patched {path} (sdk diganti: {changed or 'TIDAK ADA — periksa template'})")
PY
}

# Root build.gradle hanya perlu classpath google-services bila dipakai.
patch_root_gradle() {
  local file="$1"
  [ -f "$file" ] || return 0
  python3 - "$file" "$MARKER" "$APP_DIR/google-services.json" <<'PY'
import re, sys, pathlib

path, marker, gs_path = sys.argv[1:4]
p = pathlib.Path(path)
src = p.read_text()
kts = path.endswith(".kts")
line_note = "// miyochat-patch-root-line"

# 1. Bersihkan hasil patch sebelumnya (blok append + baris sisipan).
src = re.sub(rf"\n?// >>> {marker}-root.*?// <<< {marker}-root\n?", "\n", src, flags=re.S)
src = "".join(
    line for line in src.splitlines(keepends=True)
    if line_note not in line
)
src = re.sub(r"\n{3,}", "\n\n", src).rstrip() + "\n"

if not pathlib.Path(gs_path).exists():
    p.write_text(src)
    sys.exit(0)

# Sudah ada classpath google-services (mis. ditambahkan manual)? Jangan gandakan.
if re.search(r"com\.google\.gms:google-services", src):
    p.write_text(src)
    print(f"skip {path} (classpath google-services sudah ada)")
    sys.exit(0)

dep_line = (
    '        classpath("com.google.gms:google-services:4.4.2") '
    if kts else
    "        classpath 'com.google.gms:google-services:4.4.2' "
) + line_note


def find_block(text, name, start=0):
    """Kembalikan (open_idx, close_idx) blok `name { ... }` pertama."""
    m = re.search(rf"(?<![\w.]){name}\s*\{{", text[start:])
    if not m:
        return None
    open_idx = start + m.end() - 1
    depth = 0
    for i in range(open_idx, len(text)):
        if text[i] == "{":
            depth += 1
        elif text[i] == "}":
            depth -= 1
            if depth == 0:
                return open_idx, i
    return None


root = find_block(src, "buildscript")
if root:
    bs_open, bs_close = root
    deps = find_block(src, "dependencies", bs_open)
    if deps:
        deps_open, _ = deps
        # Sisipkan sebagai baris pertama di dalam dependencies { }.
        insert_at = deps_open + 1
        src = src[:insert_at] + "\n" + dep_line + src[insert_at:]
    else:
        # buildscript ada tapi tanpa dependencies → buat blok baru di dalamnya.
        inner = "\n    dependencies {\n" + dep_line + "\n    }\n"
        src = src[:bs_close] + inner + src[bs_close:]
    p.write_text(src)
    print(f"patched {path} (classpath google-services digabung ke buildscript)")
    sys.exit(0)

# Tidak ada buildscript (template Flutter baru).
# Kotlin DSL: buildscript harus mendahului blok plugins {} → sisipkan di awal.
# Groovy: Gradle mengeksekusi buildscript lebih dulu, aman di akhir.
if kts:
    block = f"""// >>> {marker}-root
buildscript {{
    dependencies {{
        classpath("com.google.gms:google-services:4.4.2")
    }}
}}
// <<< {marker}-root

"""
    p.write_text(block + src)
    print(f"patched {path} (buildscript google-services disisipkan di awal)")
else:
    block = f"""
// >>> {marker}-root
buildscript {{
    dependencies {{
        classpath 'com.google.gms:google-services:4.4.2'
    }}
}}
// <<< {marker}-root
"""
    p.write_text(src.rstrip() + "\n" + block)
    print(f"patched {path} (blok buildscript google-services ditambahkan)")
PY
}

# Pindahkan import Gradle Kotlin ke awal file (wajib di Gradle Kotlin DSL).
normalize_kts_imports() {
  local file="$1"
  [ -f "$file" ] || return 0
  python3 - "$file" <<'PY'
import sys, pathlib
p = pathlib.Path(sys.argv[1])
lines = p.read_text().splitlines()
imports = [l for l in lines if l.startswith("import ")]
rest = [l for l in lines if not l.startswith("import ")]
# buang duplikat sambil menjaga urutan
seen, unique = set(), []
for line in imports:
    if line not in seen:
        seen.add(line)
        unique.append(line)
p.write_text("\n".join(unique + [""] + rest).lstrip("\n") + "\n")
PY
}

# -----------------------------------------------------------------------------
# Versi Kotlin & Gradle plugin.
# `mobile_scanner` 6.x dikompilasi dengan Kotlin 2.1, sehingga compiler 1.8
# bawaan template `flutter create` gagal dengan:
#   "Class 'kotlin.Unit' was compiled with an incompatible version of Kotlin.
#    The actual metadata version is 2.1.0, but the compiler version 1.8.0 ..."
# Template modern memakai plugins DSL di settings.gradle(.kts) → di situlah
# versi plugin ditentukan. Bisa ditimpa lewat env KOTLIN_VERSION / AGP_VERSION.
# -----------------------------------------------------------------------------
KOTLIN_VERSION="${KOTLIN_VERSION:-2.1.0}"   # mobile_scanner 6.x butuh ≥2.1
AGP_VERSION="${AGP_VERSION:-8.7.3}"   # cocok dengan Gradle wrapper Flutter stable

patch_kotlin_version() {
  python3 - "$ANDROID_DIR" "$KOTLIN_VERSION" "$AGP_VERSION" <<'PYEOF'
import pathlib
import re
import sys

android_dir = pathlib.Path(sys.argv[1])
kotlin_version, agp_version = sys.argv[2], sys.argv[3]

KOTLIN_IDS = ("org.jetbrains.kotlin.android", "org.jetbrains.kotlin.kapt")

# 1) settings.gradle(.kts): plugins { id("...") version "x" }
for name in ("settings.gradle.kts", "settings.gradle"):
    path = android_dir / name
    if not path.exists():
        continue
    src = path.read_text()
    for plugin_id in KOTLIN_IDS:
        pattern = (
            r'(id\s*\(?\s*["\']' + re.escape(plugin_id)
            + r'["\']\s*\)?\s*version\s*["\'])[^"\']+(["\'])'
        )
        src = re.sub(pattern, r'\g<1>' + kotlin_version + r'\g<2>', src)
    agp_pattern = (
        r'(id\s*\(?\s*["\']com\.android\.application["\']\s*\)?'
        r'\s*version\s*["\'])[^"\']+(["\'])'
    )
    src = re.sub(agp_pattern, r'\g<1>' + agp_version + r'\g<2>', src)
    path.write_text(src)

# 2) build.gradle(.kts) di root android/: ext.kotlin_version
for name in ("build.gradle.kts", "build.gradle"):
    path = android_dir / name
    if not path.exists():
        continue
    src = path.read_text()
    new_src, count = re.subn(
        r"(ext\.kotlin_version\s*=\s*['\"])[^'\"]+(['\"])",
        r'\g<1>' + kotlin_version + r'\g<2>',
        src,
    )
    if count == 0 and "buildscript {" in new_src:
        idx = new_src.find("buildscript {")
        end = new_src.find("\n}", idx)
        if end != -1:
            insert = '\n\next.kotlin_version = "%s"' % kotlin_version
            new_src = new_src[: end + 2] + insert + new_src[end + 2 :]
    path.write_text(new_src)

print("Kotlin %s, AGP %s" % (kotlin_version, agp_version))
PYEOF
}

patch_kotlin_version

# -----------------------------------------------------------------------------
# Versi Gradle wrapper.
# AGP 8.7.x menuntut Gradle >= 8.9, sedangkan template `flutter create` memakai
# 8.3 → build berhenti dengan "Minimum supported Gradle version is 8.9".
# Naikkan distributionUrl di gradle/wrapper/gradle-wrapper.properties.
# Bisa ditimpa lewat env GRADLE_VERSION.
# -----------------------------------------------------------------------------
GRADLE_VERSION="${GRADLE_VERSION:-8.9}"

patch_gradle_wrapper() {
  local props="$ANDROID_DIR/gradle/wrapper/gradle-wrapper.properties"
  if [ ! -f "$props" ]; then
    echo "[android] gradle-wrapper.properties tidak ada — dilewati"
    return 0
  fi
  python3 - "$props" "$GRADLE_VERSION" <<'PYEOF'
import re
import sys

path, version = sys.argv[1], sys.argv[2]
with open(path, encoding="utf-8") as handle:
    src = handle.read()

# distributionUrl=https\://services.gradle.org/distributions/gradle-8.3-all.zip
new_src, count = re.subn(
    r"(distributionUrl=.*?gradle-)[0-9][^\\]*?(-(?:all|bin)\.zip)",
    r"\g<1>" + version + r"\g<2>",
    src,
)
if count == 0:
    print("[android] distributionUrl tidak dikenali — periksa manual")
else:
    print(f"[android] Gradle wrapper → {version}")
with open(path, "w", encoding="utf-8") as handle:
    handle.write(new_src)
PYEOF
}

patch_gradle_wrapper

if [ -f "$APP_DIR/build.gradle.kts" ]; then
  patch_gradle "$APP_DIR/build.gradle.kts"
  normalize_kts_imports "$APP_DIR/build.gradle.kts"
  patch_root_gradle "$ANDROID_DIR/build.gradle.kts"
  normalize_kts_imports "$ANDROID_DIR/build.gradle.kts"
elif [ -f "$APP_DIR/build.gradle" ]; then
  patch_gradle "$APP_DIR/build.gradle"
  patch_root_gradle "$ANDROID_DIR/build.gradle"
else
  die "build.gradle(.kts) tidak ditemukan di $APP_DIR"
fi

# -----------------------------------------------------------------------------
# 3–4, 7–8. Patch AndroidManifest.xml.
# -----------------------------------------------------------------------------
patch_manifest() {
  local manifest="$ANDROID_DIR/app/src/main/AndroidManifest.xml"
  [ -f "$manifest" ] || die "AndroidManifest.xml tidak ditemukan"
  python3 - "$manifest" "$MARKER" <<'PY'
import re, sys, pathlib
path, marker = sys.argv[1:3]
p = pathlib.Path(path)
src = p.read_text()

# Hapus blok yang pernah disisipkan agar idempoten.
src = re.sub(r"\n\s*<!-- %s.*?-->(\n.*?<!-- /%s -->)?" % (marker, marker), "", src, flags=re.S)
for block in [
    r'\n\s*<uses-permission android:name="android.permission.INTERNET" />\s*<!-- %s /-->' % marker,
    r'\n\s*<uses-permission android:name="android.permission.CAMERA" />\s*<!-- %s /-->' % marker,
    r'\n\s*<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />\s*<!-- %s /-->' % marker,
    r'\n\s*<uses-permission android:name="android.permission.READ_MEDIA_IMAGES" />\s*<!-- %s /-->' % marker,
]:
    src = re.sub(block, "", src)

permissions = f"""
    <!-- {marker}: izin minimum MiyoChat -->
    <uses-permission android:name="android.permission.INTERNET" /> <!-- {marker} /-->
    <uses-permission android:name="android.permission.CAMERA" /> <!-- {marker} /-->
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" /> <!-- {marker} /-->
    <uses-permission android:name="android.permission.READ_MEDIA_IMAGES" /> <!-- {marker} /-->
    <uses-feature android:name="android.hardware.camera" android:required="false" />
"""
if '<uses-permission android:name="android.permission.INTERNET"' not in src:
    # Sisipkan sebelum tag <application
    src = src.replace("<application", permissions + "\n    <application", 1)
else:
    # INTERNET sudah ada (biasanya hanya di debug manifest) → pastikan release juga punya.
    if 'android.permission.CAMERA' not in src:
        src = src.replace(
            '<uses-permission android:name="android.permission.INTERNET" />',
            '<uses-permission android:name="android.permission.INTERNET" />\n' + permissions,
            1,
        )

# Label aplikasi
src = re.sub(r'android:label="[^"]*"', 'android:label="MiyoChat"', src, count=1)

# Metadata FCM (ikon notifikasi + channel) sebelum </application>
meta = f"""
        <!-- {marker}: konfigurasi notifikasi FCM -->
        <meta-data
            android:name="com.google.firebase.messaging.default_notification_icon"
            android:resource="@drawable/ic_stat_miyo" />
        <meta-data
            android:name="com.google.firebase.messaging.default_notification_color"
            android:resource="@color/miyochat_accent" />
        <meta-data
            android:name="com.google.firebase.messaging.default_notification_channel_id"
            android:value="miyochat_messages" />
        <!-- /{marker} -->
"""
if 'default_notification_icon' not in src:
    src = src.replace("    </application>", meta + "    </application>", 1)

# Deep link miyochat://link untuk pairing QR
intent_filter = f"""
            <!-- {marker}: deep link QR pairing -->
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="miyochat" android:host="link" />
            </intent-filter>
            <!-- /{marker} -->
"""
if 'android:scheme="miyochat"' not in src:
    # Sisipkan di dalam <activity android:name=".MainActivity"> ... </activity>
    match = re.search(r'(<activity[^>]*android:name="\.MainActivity".*?)(</activity>)', src, re.S)
    if match:
        src = src[:match.end(1)] + intent_filter + match.group(2) + src[match.end(2):]
    else:
        print("WARN: blok MainActivity tidak ditemukan, deep link dilewati", file=sys.stderr)

p.write_text(src)
print(f"patched {path}")
PY
}
patch_manifest

# -----------------------------------------------------------------------------
# Warna aksen untuk notifikasi (default_notification_color).
# -----------------------------------------------------------------------------
mkdir -p "$ANDROID_DIR/app/src/main/res/values"
COLORS="$ANDROID_DIR/app/src/main/res/values/miyochat_colors.xml"
if [ ! -f "$COLORS" ] || ! grep -q "miyochat_accent" "$COLORS"; then
  cat > "$COLORS" <<'XML'
<?xml version="1.0" encoding="utf-8"?>
<!-- Dibuat otomatis oleh tools/patch_android.sh -->
<resources>
    <color name="miyochat_accent">#8B5CF6</color>
</resources>
XML
  log "warna notifikasi ditambahkan"
fi

# -----------------------------------------------------------------------------
# 7. Ikon notifikasi darurat: bila build_assets.sh belum dijalankan, salin
#    PNG monokrom yang ada ke drawable-* agar referensi @drawable tidak error.
# -----------------------------------------------------------------------------
SRC_ICON="$MOBILE/assets/icon/notification.png"
if [ -f "$SRC_ICON" ] && ! ls "$ANDROID_DIR/app/src/main/res"/drawable-*/ic_stat_miyo.png >/dev/null 2>&1; then
  for entry in mdpi:24 hdpi:36 xhdpi:48 xxhdpi:72 xxxhdpi:96; do
    density="${entry%%:*}"; size="${entry##*:}"
    mkdir -p "$ANDROID_DIR/app/src/main/res/drawable-$density"
    if command -v magick >/dev/null 2>&1; then
      magick "$SRC_ICON" -resize "${size}x${size}" "$ANDROID_DIR/app/src/main/res/drawable-$density/ic_stat_miyo.png"
    elif command -v convert >/dev/null 2>&1; then
      convert "$SRC_ICON" -resize "${size}x${size}" "$ANDROID_DIR/app/src/main/res/drawable-$density/ic_stat_miyo.png"
    else
      cp "$SRC_ICON" "$ANDROID_DIR/app/src/main/res/drawable-$density/ic_stat_miyo.png"
    fi
  done
  log "ikon notifikasi disalin (fallback)"
fi

# -----------------------------------------------------------------------------
# 5. key.properties → Gradle. File ini TIDAK boleh masuk git.
# -----------------------------------------------------------------------------
KEY_PROPS="$ANDROID_DIR/key.properties"
if [ -n "${KEYSTORE_BASE64:-}" ] && [ -n "${KEYSTORE_PASSWORD:-}" ]; then
  mkdir -p "$ANDROID_DIR/app"
  echo "$KEYSTORE_BASE64" | base64 -d > "$ANDROID_DIR/app/miyochat-release.jks"
  cat > "$KEY_PROPS" <<EOF
storePassword=${KEYSTORE_PASSWORD}
keyPassword=${KEY_PASSWORD:-$KEYSTORE_PASSWORD}
keyAlias=${KEY_ALIAS:-miyochat}
storeFile=miyochat-release.jks
EOF
  chmod 600 "$KEY_PROPS"
  log "key.properties dibuat dari Secrets"
else
  warn "KEYSTORE_BASE64 tidak ada — APK akan ditandatangani dengan debug key (hanya untuk uji)"
fi

# -----------------------------------------------------------------------------
# 6. google-services.json dari secret base64 (opsional).
# -----------------------------------------------------------------------------
if [ -n "${GOOGLE_SERVICES_JSON_BASE64:-}" ]; then
  echo "$GOOGLE_SERVICES_JSON_BASE64" | base64 -d > "$ANDROID_DIR/app/google-services.json"
  if ! grep -q '"package_name"' "$ANDROID_DIR/app/google-services.json"; then
    warn "google-services.json terlihat tidak valid — FCM mungkin gagal diinisialisasi"
  fi
  log "google-services.json dipasang"
  patch_gradle "$APP_DIR/build.gradle.kts" 2>/dev/null || true
  patch_gradle "$APP_DIR/build.gradle" 2>/dev/null || true
  patch_root_gradle "$ANDROID_DIR/build.gradle.kts" 2>/dev/null || true
  patch_root_gradle "$ANDROID_DIR/build.gradle" 2>/dev/null || true
  normalize_kts_imports "$APP_DIR/build.gradle.kts"
  normalize_kts_imports "$ANDROID_DIR/build.gradle.kts"
else
  # Tanpa google-services.json: bersihkan sisa patch FCM dari run sebelumnya
  # agar build tidak gagal karena plugin tanpa file konfigurasi.
  # Hapus dulu file JSON-nya supaya patch_root_gradle ikut membersihkan classpath.
  rm -f "$ANDROID_DIR/app/google-services.json"
  for f in "$APP_DIR/build.gradle.kts" "$APP_DIR/build.gradle"; do
    [ -f "$f" ] || continue
    python3 - "$f" <<'CLEANPY'
import re, sys, pathlib

p = pathlib.Path(sys.argv[1])
src = p.read_text()
src = re.sub(r'\n?apply\(plugin = "com\.google\.gms\.google-services"\)\n', "\n", src)
src = re.sub(r"\n?apply plugin: 'com\.google\.gms\.google-services'\n", "\n", src)
src = re.sub(r"\n{3,}", "\n\n", src)
p.write_text(src)
CLEANPY
  done
  patch_root_gradle "$ANDROID_DIR/build.gradle.kts" 2>/dev/null || true
  patch_root_gradle "$ANDROID_DIR/build.gradle" 2>/dev/null || true
  normalize_kts_imports "$ANDROID_DIR/build.gradle.kts"
fi

log "selesai. applicationId=$APP_ID minSdk=$MIN_SDK deep-link=miyochat://link"
