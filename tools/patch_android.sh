#!/usr/bin/env bash
# =============================================================================
# patch_android.sh — menyiapkan project Android Flutter MiyoChat.
# IDEMPOTEN: aman dijalankan berkali-kali; setiap blok ditandai dengan marker.
#
# Yang dilakukan:
#   1. applicationId + namespace = apps.miyochat.my.id (KEDUANYA harus sama)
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

# Teruskan CERT_SHA1 ke langkah flutter build lewat GITHUB_ENV bila tersedia.
if [ -n "${GITHUB_ENV:-}" ]; then
  printf 'CERT_SHA1=%s\n' "${CERT_SHA1}" >> "$GITHUB_ENV"
fi

APP_ID="apps.miyochat.my.id"

# SHA-1 sertifikat yang dipakai menandatangani APK ini, ditanamkan ke aplikasi
# lewat --dart-define. Tujuannya agar APLIKASI bisa melaporkan sidik jari
# sertifikatnya sendiri saat login gagal. Nilai di berkas build (ci-logs) bisa
# berbeda dari yang benar-benar terpasang di perangkat, dan tebakan seperti itu
# sudah terbukti menghabiskan banyak putaran.
#
# Bila tidak diisi, aplikasi memakai nilai kosong dan tidak melaporkan apa pun.
CERT_SHA1="${CERT_SHA1:-}"
MIN_SDK="${MIN_SDK:-23}"
# compileSdk/targetSdk: kamera (mobile_scanner 6.x → androidx.camera) butuh 35.
COMPILE_SDK="${COMPILE_SDK:-36}"
TARGET_SDK="${TARGET_SDK:-36}"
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
import re
import sys
import pathlib

path, app_id, min_sdk, marker, app_dir, compile_sdk, target_sdk, ndk_version = sys.argv[1:9]
p = pathlib.Path(path)
src = p.read_text()
kts = path.endswith('.kts')
has_google_services = pathlib.Path(app_dir, 'google-services.json').exists()

# Hapus hasil patch sebelumnya (idempoten).
# Marker bisa berindentasi (disisipkan di dalam blok android { }). Tanpa
# toleransi indentasi, patch lama tidak pernah dibersihkan dan hasilnya
# menumpuk (dua blok signingConfigs, dua apply plugin) setiap kali dijalankan.
src = re.sub(
    rf"\n[ \t]*// >>> {marker}.*?// <<< {marker}[ \t]*\n?",
    "\n",
    src,
    flags=re.S,
)
# Patch lama yang dihapus meninggalkan baris kosong berderet; rapikan agar
# file hasil patch tetap enak dibaca dan diff-nya stabil.
src = re.sub(r"\n{3,}", "\n\n", src)

# ---------------------------------------------------------------------------
# 1. SDK: ubah nilai di TEMPAT (hanya baris yang diawali nama kunci).
#    Dua blok `android {}` akan saling menimpa defaultConfig/buildTypes.
# ---------------------------------------------------------------------------
SDK_TARGETS = [
    (("compileSdkVersion", "compileSdk"), str(compile_sdk)),
    (("targetSdkVersion", "targetSdk"), str(target_sdk)),
    (("minSdkVersion", "minSdk"), str(min_sdk)),
]

out = []
changed = {}
for line in src.split("\n"):
    stripped = line.strip()
    indent = line[: len(line) - len(line.lstrip())]
    for keys, value in SDK_TARGETS:
        hit = False
        for key in keys:
            if re.match(rf"^{key}\b\s*(=|\s)\s*[^\n]*$", stripped):
                out.append(f"{indent}{key} = {value}" if kts else f"{indent}{key} {value}")
                changed[key] = changed.get(key, 0) + 1
                hit = True
                break
        if hit:
            break
    else:
        out.append(line)
src = "\n".join(out)

# ndkVersion
if ndk_version:
    src = re.sub(
        r"(?m)^(\s*)ndkVersion\s*=?\s*[^\n]+",
        lambda m: f'{m.group(1)}ndkVersion = "{ndk_version}"' if kts
        else f'{m.group(1)}ndkVersion "{ndk_version}"',
        src,
        count=1,
    )

# applicationId
src = re.sub(
    r'(?m)^(\s*)applicationId\s*(=|)\s*"[^"]*"',
    (lambda m: f'{m.group(1)}applicationId = "{app_id}"') if kts
    else (lambda m: f'{m.group(1)}applicationId "{app_id}"'),
    src,
    count=1,
)

# namespace — WAJIB ikut berubah bila applicationId berubah.
#
# namespace menentukan lokasi kelas R (R adalah kelas generated di
# <namespace>.R). Kalau applicationId diubah tetapi namespace dibiarkan,
# MainActivity tetap dikompilasi terhadap namespace lama sehingga build gagal
# dengan "cannot find symbol: R" atau, lebih membingungkan, berhasil tetapi
# manifest menunjuk aktivitas yang tidak ada. Keduanya harus sama.
src = re.sub(
    r'(?m)^(\s*)namespace\s*(=|)\s*"[^"]*"',
    (lambda m: f'{m.group(1)}namespace = "{app_id}"') if kts
    else (lambda m: f'{m.group(1)}namespace "{app_id}"'),
    src,
    count=1,
)


def find_block(text, name, start=0):
    """(open_idx, close_idx) blok `name { }` pertama, atau None."""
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


# ---------------------------------------------------------------------------
# 2. Signing: sisipkan `signingConfigs { }` KE DALAM blok android { } yang
#    sudah ada. Jangan membuat blok android kedua (akan menimpa setelan
#    Flutter seperti ndkVersion & compileOptions).
# ---------------------------------------------------------------------------
has_signing_block = re.search(r"(?<![\w.])signingConfigs\s*\{", src) is not None
android_block = find_block(src, "android")

if not has_signing_block and android_block:
    open_idx = android_block[0]
    indent = "    "
    if kts:
        inject = (
            f"\n{indent}// >>> {marker} (dibuat otomatis oleh tools/patch_android.sh — jangan edit manual)\n"
            f"{indent}signingConfigs {{\n"
            f"{indent}    // key.properties dibuat oleh CI dari secrets; bila tidak ada,\n"
            f"{indent}    // APK tetap dibangun memakai debug signing (hanya untuk uji).\n"
            f"{indent}    create(\"release\") {{\n"
            f"{indent}        // Nama variabel sengaja bukan `file`: di dalam blok ini\n"
            f"{indent}        // `file` adalah fungsi Project, menutupinya membuat kompilasi gagal.\n"
            f"{indent}        val propsFile = rootProject.file(\"key.properties\")\n"
            f"{indent}        if (propsFile.exists()) {{\n"
            f"{indent}            val props = java.util.Properties()\n"
            f"{indent}            props.load(java.io.FileInputStream(propsFile))\n"
            f"{indent}            keyAlias = props[\"keyAlias\"] as String\n"
            f"{indent}            keyPassword = props[\"keyPassword\"] as String\n"
            f"{indent}            storeFile = file(props[\"storeFile\"] as String)\n"
            f"{indent}            storePassword = props[\"storePassword\"] as String\n"
            f"{indent}            // Tanpa baris ini, kegagalan signing tampak seperti sukses:\n"
            f"{indent}            // APK tetap terbentuk dengan debug key. Log membuktikan\n"
            f"{indent}            // keystore benar-benar dipakai.\n"
            f"{indent}            println(\"[miyochat] release signing: \" + props[\"keyAlias\"] + \" @ \" + propsFile)\n"
            f"{indent}        }} else {{\n"
            f"{indent}            println(\"[miyochat] WARNING: key.properties tidak ada — memakai debug signing\")\n"
            f"{indent}        }}\n"
            f"{indent}    }}\n"
            f"{indent}}}\n"
            f"{indent}// <<< {marker}\n"
        )
    else:
        inject = (
            f"\n{indent}// >>> {marker} (dibuat otomatis oleh tools/patch_android.sh — jangan edit manual)\n"
            f"{indent}signingConfigs {{\n"
            f"{indent}    // Nama HARUS \"release\": buildTypes.release merujuk nama ini.\n"
            f"{indent}    create(\"release\") {{\n"
            f"{indent}        def propsFile = rootProject.file(\"key.properties\")\n"
            f"{indent}        if (propsFile.exists()) {{\n"
            f"{indent}            def props = new Properties()\n"
            f"{indent}            props.load(new FileInputStream(propsFile))\n"
            f"{indent}            keyAlias props[\"keyAlias\"]\n"
            f"{indent}            keyPassword props[\"keyPassword\"]\n"
            f"{indent}            storeFile file(props[\"storeFile\"])\n"
            f"{indent}            storePassword props[\"storePassword\"]\n"
            f"{indent}        }}\n"
            f"{indent}    }}\n"
            f"{indent}}}\n"
            f"{indent}// <<< {marker}\n"
        )
    src = src[: open_idx + 1] + inject + src[open_idx + 1 :]

# ---------------------------------------------------------------------------
# 3. buildTypes: pakai signing release bila key.properties ada, jika tidak
#    tetap debug. Hanya menyentuh baris signingConfig yang sudah ada.
# ---------------------------------------------------------------------------
if kts:
    src = re.sub(
        r'(?m)^(\s*)signingConfig\s*=\s*signingConfigs\.getByName\("debug"\)\s*$',
        lambda m: f'{m.group(1)}signingConfig = if (rootProject.file("key.properties").exists()) '
                  f'signingConfigs.getByName("release") else signingConfigs.getByName("debug")',
        src,
        count=1,
    )
else:
    # Groovy tidak boleh memakai `signingConfigs.release` tanpa key.properties:
    # SigningConfig tanpa storeFile membuat assembleRelease gagal.
    # Template Flutter menulis bentuk BER-TANDA-SAMA DENGAN (`signingConfig =
    # signingConfigs.debug`), sementara contoh lama memakai spasi saja. Regex
    # yang hanya menangani spasi membuat blok signing tidak pernah terpasang —
    # APK tetap debug walau keystore tersedia. `=?` menangani keduanya.
    src = re.sub(
        r"(?m)^(\s*)signingConfig\s*=?\s*(signingConfigs\.debug|signingConfigs\.getByName\(.debug.\))\s*$",
        # `signingConfigs.release` adalah property dinamis: bila config bernama
        # lain, Groovy memberi null dan AGP diam-diam memakai debug key.
        # getByName("release") membuat masalah itu terlihat sebagai error.
        lambda m: f'{m.group(1)}signingConfig rootProject.file("key.properties").exists() '
                  f'? signingConfigs.getByName("release") : signingConfigs.getByName("debug")',
        src,
        count=1,
    )

# ---------------------------------------------------------------------------
# 4. Core library desugaring. flutter_local_notifications v18 memakai API
#    java.time yang butuh desugaring di minSdk < 26. Tanpa ini build GAGAL
#    dengan pesan "Dependency ':flutter_local_notifications' requires core
#    library desugaring to be enabled". Dependensi hanya ditambah sekali.
# ---------------------------------------------------------------------------
DESUGAR_DEP = "com.android.tools:desugar_jdk_libs:2.1.4"

compile_opts = find_block(src, "compileOptions")
if not compile_opts and android_block:
    # Template tanpa blok compileOptions (mis. proyek Groovy lama): buat baru
    # di dalam android { } supaya desugaring tetap bisa diaktifkan.
    opts = (
        "\n    compileOptions {\n"
        "        sourceCompatibility = JavaVersion.VERSION_17\n"
        "        targetCompatibility = JavaVersion.VERSION_17\n"
        "        isCoreLibraryDesugaringEnabled = true\n"
        "    }\n"
        if kts else
        "\n    compileOptions {\n"
        "        sourceCompatibility JavaVersion.VERSION_1_8\n"
        "        targetCompatibility JavaVersion.VERSION_1_8\n"
        "        coreLibraryDesugaringEnabled true\n"
        "    }\n"
    )
    src = src[: android_block[0] + 1] + opts + src[android_block[0] + 1 :]
    compile_opts = find_block(src, "compileOptions")

if compile_opts:
    opts_open, opts_close = compile_opts
    opts_body = src[opts_open:opts_close]
    if "coreLibraryDesugaringEnabled" not in opts_body and "isCoreLibraryDesugaringEnabled" not in opts_body:
        line = (
            '        isCoreLibraryDesugaringEnabled = true\n'
            if kts else
            '        coreLibraryDesugaringEnabled true\n'
        )
        src = src[: opts_open + 1] + "\n" + line + src[opts_open + 1 :]

if DESUGAR_DEP not in src:
    dep = (
        f'    coreLibraryDesugaring("{DESUGAR_DEP}")\n'
        if kts else
        f"    coreLibraryDesugaring '{DESUGAR_DEP}'\n"
    )
    deps = find_block(src, "dependencies")
    if deps:
        deps_open, _ = deps
        src = src[: deps_open + 1] + "\n" + dep + src[deps_open + 1 :]
    else:
        src = src.rstrip() + "\n\ndependencies {\n" + dep + "}\n"

# ---------------------------------------------------------------------------
# 5. Plugin google-services: apply bila file JSON ada dan belum di-apply.
# ---------------------------------------------------------------------------
if has_google_services and "com.google.gms.google-services" not in src:
    if kts:
        src = src.rstrip() + '\n\napply(plugin = "com.google.gms.google-services")\n'
    else:
        src = src.rstrip() + '\n\napply plugin: "com.google.gms.google-services"\n'

p.write_text(src)
print(f"patched {path} (sdk: {changed or 'TIDAK ADA — periksa template'})")
PY
}

# Root build.gradle hanya perlu classpath google-services bila dipakai.
patch_root_gradle() {
  local file="$1"
  [ -f "$file" ] || return 0
  python3 - "$file" "$MARKER" "$APP_DIR/google-services.json" "$GOOGLE_SERVICES_VERSION" \
    "$ANDROID_DIR/settings.gradle.kts" "$ANDROID_DIR/settings.gradle" <<'PY'
import re, sys, pathlib

path, marker, gs_path, gsv, *settings_paths = sys.argv[1:]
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

# Plugin sudah dideklarasikan di settings.gradle `plugins {}`? Maka JANGAN
# menambah classpath di sini: Gradle menolak plugin yang muncul di classpath
# sekaligus di plugins DSL ("plugin request ... must not include a version"
# / "already on the classpath with an unknown version"). Satu deklarasi saja.
for sp in settings_paths:
    if not sp or not pathlib.Path(sp).exists():
        continue
    settings_src = pathlib.Path(sp).read_text()
    if re.search(r"com\.google\.gms\.google-services", settings_src):
        p.write_text(src)
        print(f"skip {path} (plugin dideklarasikan di {pathlib.Path(sp).name})")
        sys.exit(0)

# Sudah ada classpath google-services (mis. ditambahkan manual)? Jangan gandakan.
if re.search(r"com\.google\.gms:google-services", src):
    p.write_text(src)
    print(f"skip {path} (classpath google-services sudah ada)")
    sys.exit(0)

dep_line = (
    f'        classpath("com.google.gms:google-services:{gsv}") '
    if kts else
    f"        classpath 'com.google.gms:google-services:{gsv}' "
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
        classpath("com.google.gms:google-services:{gsv}")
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
        classpath 'com.google.gms:google-services:{gsv}'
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
# Plugin google-services: 4.4.4 adalah rilis stabil terakhir yang
# didokumentasikan Google untuk AGP 8.7.x (4.5.0 butuh AGP lebih baru).
# Catatan: "4.6.0" TIDAK ada di Maven — build akan gagal resolve.
GOOGLE_SERVICES_VERSION="${GOOGLE_SERVICES_VERSION:-4.4.4}"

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

# -----------------------------------------------------------------------------
# Plugin Google Services — SATU-SATUNYA tempat versi dideklarasikan.
#
# Aturan Gradle: sebuah plugin tidak boleh punya `version` di dua tempat
# (settings.gradle DAN build.gradle module) → error
#   "plugin request for plugin already on the classpath must not include a version".
#
# Karena itu, untuk template plugins-DSL modern:
#   settings.gradle.kts : id("com.google.gms.google-services") version "4.4.4" apply false
#   app/build.gradle.kts: apply(plugin = "com.google.gms.google-services")   ← tanpa versi
#
# Template lama (buildscript classpath) ditangani patch_root_gradle.
# Tidak ada firebase-bom: notifikasi hanya butuh firebase-messaging yang sudah
# dibawa plugin Flutter; BOM akan menambah ~2 MB tanpa dipakai.
# -----------------------------------------------------------------------------
patch_google_services_plugin() {
  local gs="$APP_DIR/google-services.json"
  if [ ! -f "$gs" ]; then
    return 0   # tanpa file, plugin tidak berguna
  fi

  python3 - "$ANDROID_DIR" "$GOOGLE_SERVICES_VERSION" "$MARKER" <<'PYEOF'
import pathlib
import re
import sys

android_dir = pathlib.Path(sys.argv[1])
version = sys.argv[2]
marker = sys.argv[3]

PLUGIN = "com.google.gms.google-services"

for name in ("settings.gradle.kts", "settings.gradle"):
    path = android_dir / name
    if not path.exists():
        continue
    src = path.read_text()
    kts = name.endswith(".kts")

    # Sudah dideklarasikan (versi apa pun)? Jangan gandakan.
    if PLUGIN in src:
        print(f"[android] {name}: plugin google-services sudah dideklarasikan")
        break

    # Cari blok plugins { } di settings.gradle → deklarasi versi di sana.
    match = re.search(r"(?<![\w.])plugins\s*\{", src)
    if not match:
        print(f"[android] {name}: blok plugins{{}} tidak ada — dilewati")
        break

    close = match.end() - 1
    depth = 0
    end = None
    for i in range(close, len(src)):
        if src[i] == "{":
            depth += 1
        elif src[i] == "}":
            depth -= 1
            if depth == 0:
                end = i
                break
    if end is None:
        print(f"[android] {name}: blok plugins{{}} tidak seimbang — dilewati")
        break

    # Baris deklarasi mengikuti gaya file (Kotlin DSL pakai id("...")).
    if kts:
        line = f'    id("{PLUGIN}") version "{version}" apply false\n'
    else:
        line = f'    id "{PLUGIN}" version "{version}" apply false\n'

    src = src[:close + 1] + "\n" + line + src[close + 1:]
    path.write_text(src)
    print(f"[android] {name}: plugin google-services {version} dideklarasikan")
    break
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

# Plugin google-services harus dideklarasikan SEBELUM app/build.gradle di-apply.
patch_google_services_plugin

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
  if ! printf '%s' "$KEYSTORE_BASE64" | base64 -d > "$ANDROID_DIR/app/miyochat-new-release.jks" 2>/dev/null; then
    # Jangan lanjut dengan keystore rusak: lebih baik gagal jelas sekarang
    # daripada menghasilkan APK debug yang dikira release.
    die "MIYOCHAT_NEW_KEYSTORE_BASE64 tidak bisa di-decode (base64 rusak/terpotong)"
  fi
  # Diagnostik aman: hanya ukuran & tipe container, TIDAK ada isi rahasia.
  JKS_SIZE="$(wc -c < "$ANDROID_DIR/app/miyochat-new-release.jks" | tr -d ' ')"
  log "keystore ter-decode: ${JKS_SIZE} byte"
  if [ "${JKS_SIZE:-0}" -lt 1000 ]; then
    die "keystore hanya ${JKS_SIZE} byte — hampir pasti secret terpotong"
  fi
  # Sidik jari keystore untuk dicocokkan dengan sertifikat APK. BUKAN rahasia:
  # sidik sertifikat memang didaftarkan ke Firebase/Google Cloud.
  if command -v keytool >/dev/null 2>&1; then
    JKS_SHA="$(keytool -list -v -keystore "$ANDROID_DIR/app/miyochat-new-release.jks" \
      -storepass "${KEYSTORE_PASSWORD}" 2>/dev/null | grep -m1 'SHA256:' | sed 's/.*SHA256: //')"
    if [ -n "$JKS_SHA" ]; then
      log "keystore SHA-256: $JKS_SHA"
    else
      warn "keytool tidak bisa membaca keystore — password/alias salah?"
    fi
    # `|| true` WAJIB: grep -c mengembalikan status 1 saat hitungannya 0, dan
    # dengan `set -e` itu mematikan seluruh skrip tanpa pesan — dulu muncul
    # sebagai "Process completed with exit code 1" tanpa penjelasan.
    ENTRY_COUNT="$(keytool -list -keystore "$ANDROID_DIR/app/miyochat-new-release.jks" \
      -storepass "${KEYSTORE_PASSWORD}" 2>/dev/null | grep -c 'PrivateKeyEntry' || true)"
    log "entri PrivateKeyEntry: ${ENTRY_COUNT:-?} (diharapkan >=1, alias ${KEY_ALIAS:-miyochat})"

  fi

  # -----------------------------------------------------------------------
  # Validasi password KUNCI, bukan hanya password store.
  # Sengaja DI LUAR blok keytool: cek ini tidak butuh keytool sama sekali,
  # jadi tetap berjalan di lingkungan mana pun.
  # -----------------------------------------------------------------------
  if [ -n "${KEY_PASSWORD:-}" ] && [ "${KEY_PASSWORD}" != "${KEYSTORE_PASSWORD}" ]; then
    # Sidik jari SHA-256 dari password BUKAN password itu sendiri: tidak bisa
    # dibalik, tetapi cukup untuk membuktikan kedua nilai berbeda — termasuk
    # saat bedanya hanya spasi di ujung atau huruf besar/kecil.
    FP_STORE="$(printf '%s' "${KEYSTORE_PASSWORD}" | sha256sum | cut -c1-12)"
    FP_KEY="$(printf '%s' "${KEY_PASSWORD}" | sha256sum | cut -c1-12)"
    LEN_STORE="${#KEYSTORE_PASSWORD}"
    LEN_KEY="${#KEY_PASSWORD}"
    die "MIYOCHAT_NEW_KEY_PASSWORD BERBEDA dari MIYOCHAT_NEW_KEYSTORE_PASSWORD.
       Keystore PKCS12 hanya punya satu password, jadi penandatanganan akan
       gagal dengan 'Given final block not properly padded'.
       Perbaikan (pilih salah satu):
         a) HAPUS secret MIYOCHAT_NEW_KEY_PASSWORD — skrip otomatis memakai
            MIYOCHAT_NEW_KEYSTORE_PASSWORD. Paling aman, tidak ada risiko salah salin.
         b) Isi MIYOCHAT_NEW_KEY_PASSWORD dengan nilai yang SAMA PERSIS seperti
            MIYOCHAT_NEW_KEYSTORE_PASSWORD (Settings -> Secrets and variables -> Actions).
       Lihat docs/SECRETS.md bagian 6.

       Bukti (sidik jari, bukan passwordnya):
         MIYOCHAT_NEW_KEYSTORE_PASSWORD : ${LEN_STORE} karakter, sha256 ${FP_STORE}…
         MIYOCHAT_NEW_KEY_PASSWORD      : ${LEN_KEY} karakter, sha256 ${FP_KEY}…
       Bila panjangnya sama tetapi sidik jari berbeda, kemungkinan besar ada
       spasi/newline di ujung salah satu nilai."
  fi
  # Sebutkan SUMBER password yang dipakai. Tanpa ini, log hanya berkata
  # "konsisten" dan tidak bisa membuktikan apakah secret KEY_PASSWORD sudah
  # dihapus atau masih diisi nilai yang kebetulan sama.
  if [ -n "${KEY_PASSWORD:-}" ]; then
    log "password store dan key konsisten (KEY_PASSWORD diisi, sama dengan KEYSTORE_PASSWORD)"
  else
    log "password store dan key konsisten (KEY_PASSWORD kosong — memakai KEYSTORE_PASSWORD)"
  fi

  # storeFile HARUS absolut.
  # Sebelumnya berisi "miyochat-new-release.jks", yang oleh Gradle diresolusi
  # terhadap *root project* (mobile/android/), padahal berkasnya ditulis ke
  # app/. Akibatnya SigningConfig release kosong dan AGP diam-diam memakai
  # debug key — APK "release" tertandatangani CN=Android Debug.
  cat > "$KEY_PROPS" <<EOF
storePassword=${KEYSTORE_PASSWORD}
keyPassword=${KEY_PASSWORD:-$KEYSTORE_PASSWORD}
keyAlias=${KEY_ALIAS:-miyochat}
storeFile=$ANDROID_DIR/app/miyochat-new-release.jks
EOF
  chmod 600 "$KEY_PROPS"
  # Salinan di root project: template lama & Gradle lain mencarinya di sini.
  cp "$KEY_PROPS" "$ANDROID_DIR/key.properties.root" 2>/dev/null || true
  log "key.properties dibuat dari Secrets (storeFile absolut)"
  if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
    {
      echo ""
      echo "### Diagnostik keystore"
      echo '```text'
      echo "ukuran keystore : ${JKS_SIZE:-?} byte"
      echo "SHA-256 keystore: ${JKS_SHA:-tidak terbaca}"
      echo "entri PrivateKey: ${ENTRY_COUNT:-?}"
      echo "storeFile       : $ANDROID_DIR/app/miyochat-new-release.jks"
      echo '```'
    } >> "$GITHUB_STEP_SUMMARY"
  fi
else
  warn "MIYOCHAT_NEW_KEYSTORE_BASE64 tidak ada — APK akan ditandatangani dengan debug key (hanya untuk uji)"
fi

# -----------------------------------------------------------------------------
# 6. google-services.json dari secret base64 (opsional).
# -----------------------------------------------------------------------------
# Tiga kemungkinan, dan ketiganya TIDAK boleh membuat build gagal:
#   a. secret diisi           → tulis file, apply plugin (FCM aktif)
#   b. secret kosong + file ada (mis. dipasang manual) → pakai file itu
#   c. tidak ada file sama sekali → bersihkan sisa patch, push nonaktif
# Catatan: file JSON TIDAK pernah di-commit; hanya dipasang saat build.
# -----------------------------------------------------------------------------
if [ -n "${GOOGLE_SERVICES_JSON_BASE64:-}" ]; then
  if ! printf '%s' "$GOOGLE_SERVICES_JSON_BASE64" | base64 -d > "$ANDROID_DIR/app/google-services.json" 2>/dev/null; then
    warn "MIYOCHAT_NEW_GOOGLE_SERVICES_JSON_BASE64 tidak bisa di-decode — FCM dinonaktifkan"
    rm -f "$ANDROID_DIR/app/google-services.json"
  elif ! grep -q '"package_name"' "$ANDROID_DIR/app/google-services.json"; then
    warn "google-services.json terlihat tidak valid — FCM dinonaktifkan"
    rm -f "$ANDROID_DIR/app/google-services.json"
  elif ! grep -q "\"package_name\"[[:space:]]*:[[:space:]]*\"$APP_ID\"" "$ANDROID_DIR/app/google-services.json"; then
    # INI PENTING: plugin Google Services menolak build dengan
    #   "No matching client found for package name '<APP_ID>'"
    # bila google-services.json masih milik package lain. Lebih baik FCM mati
    # (fitur opsional) daripada seluruh APK gagal dibangun — terutama setelah
    # package name berganti, karena secret lama otomatis tidak cocok lagi.
    warn "google-services.json TIDAK memuat package '$APP_ID' (milik package lain) — FCM dinonaktifkan, APK tetap dibangun"
    rm -f "$ANDROID_DIR/app/google-services.json"
    if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
      {
        echo ""
        echo "### ⚠️ google-services.json tidak cocok"
        echo ""
        echo "Secret \`MIYOCHAT_NEW_GOOGLE_SERVICES_JSON_BASE64\` berisi konfigurasi untuk"
        echo "package lain, bukan \`$APP_ID\`. Plugin Google Services akan"
        echo "menggagalkan build, jadi FCM dinonaktifkan untuk build ini."
        echo ""
        echo "Login Google **tetap berjalan** — ia memakai OAuth client, bukan"
        echo "file ini. Hanya push notification yang nonaktif."
        echo ""
        echo "Perbaikan: unduh \`google-services.json\` dari Firebase untuk app"
        echo "dengan package \`$APP_ID\`, lalu perbarui secret \`MIYOCHAT_NEW_GOOGLE_SERVICES_JSON_BASE64\`."
      } >> "$GITHUB_STEP_SUMMARY"
    fi
  else
    log "google-services.json dipasang dari secret (package cocok: $APP_ID)"
  fi
elif [ -f "$ANDROID_DIR/app/google-services.json" ]; then
  warn "MIYOCHAT_NEW_GOOGLE_SERVICES_JSON_BASE64 kosong — memakai google-services.json yang sudah ada"
fi

if [ -f "$ANDROID_DIR/app/google-services.json" ]; then
  # FCM aktif: pastikan plugin dideklarasikan sekali (settings) dan di-apply.
  patch_google_services_plugin
  patch_gradle "$APP_DIR/build.gradle.kts"
  patch_gradle "$APP_DIR/build.gradle"
  patch_root_gradle "$ANDROID_DIR/build.gradle.kts"
  patch_root_gradle "$ANDROID_DIR/build.gradle"
  normalize_kts_imports "$ANDROID_DIR/build.gradle.kts"
  log "selesai. applicationId=$APP_ID minSdk=$MIN_SDK deep-link=miyochat://link (FCM aktif)"
  exit 0
fi

# FCM nonaktif: bersihkan sisa patch dari build sebelumnya supaya tidak ada
# `apply plugin` tanpa file konfigurasi (Gradle akan gagal keras).
log "tanpa google-services.json — push notification nonaktif (aplikasi tetap jalan)"
for f in "$APP_DIR/build.gradle.kts" "$APP_DIR/build.gradle"; do
  [ -f "$f" ] || continue
  python3 - "$f" <<'CLEANPY'
import re, sys, pathlib

p = pathlib.Path(sys.argv[1])
src = p.read_text()
src = re.sub(r'\n?apply\(plugin = "com\.google\.gms\.google-services"\)\n', "\n", src)
src = re.sub(r"\n?apply plugin: [\"']com\.google\.gms\.google-services[\"']\n", "\n", src)
src = re.sub(r"\n{3,}", "\n\n", src)
p.write_text(src)
CLEANPY
done

# Deklarasi versi di settings juga dilepas: plugin yang dideklarasikan tapi
# tidak pernah di-apply hanya menambah waktu konfigurasi.
for f in "$ANDROID_DIR/settings.gradle.kts" "$ANDROID_DIR/settings.gradle"; do
  [ -f "$f" ] || continue
  python3 - "$f" <<'CLEANPY'
import re, sys, pathlib

p = pathlib.Path(sys.argv[1])
src = p.read_text()
src = re.sub(
    r'(?m)^[ \t]*id\(?"com\.google\.gms\.google-services"\)?[^\n]*\n',
    "",
    src,
)
p.write_text(src)
CLEANPY
done

patch_root_gradle "$ANDROID_DIR/build.gradle.kts"
patch_root_gradle "$ANDROID_DIR/build.gradle"
normalize_kts_imports "$ANDROID_DIR/build.gradle.kts"

log "selesai. applicationId=$APP_ID minSdk=$MIN_SDK deep-link=miyochat://link"
