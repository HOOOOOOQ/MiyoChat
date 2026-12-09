#!/usr/bin/env bash
# =============================================================================
# build_assets.sh — rasterisasi seluruh aset brand MiyoChat dari SVG.
# Dipakai lokal dan di GitHub Actions (dipanggil sebelum flutter build apk).
#
# Pemakaian:   tools/build_assets.sh
# Variabel:
#   SKIP_FLUTTER=1     lewati flutter_launcher_icons & flutter_native_splash
#   SKIP_ICO=1         lewati pembuatan favicon.ico
#   RENDER_CMD="..."   paksa renderer (mis. "rsvg-convert -w %w -h %h -o %o %i")
# Exit code != 0 bila ada langkah wajib yang gagal.
# =============================================================================
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BRAND="$ROOT/branding"
OUT="$BRAND/out"
MOBILE="$ROOT/mobile"
WEB="$ROOT/web"
mkdir -p "$OUT"

log()  { printf '\033[1;35m[brand]\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[brand][warn]\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[1;31m[brand][err]\033[0m %s\n' "$*" >&2; exit 1; }

command -v python3 >/dev/null 2>&1 || die "python3 wajib ada untuk tools/build_assets.sh"

# -----------------------------------------------------------------------------
# 1. Pilih renderer SVG terbaik yang tersedia.
# -----------------------------------------------------------------------------
PROBE_DIR="$(mktemp -d)"
trap 'rm -rf "$PROBE_DIR"' EXIT
cat > "$PROBE_DIR/probe.svg" <<'PROBE'
<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="#8B5CF6"/></svg>
PROBE

# Probe: renderer hanya dipakai bila benar-benar bisa menghasilkan PNG
# (ImageMagick sering terpasang tanpa delegate rsvg — kasus umum di server).
can_render() {
  local r="$1" probe="$PROBE_DIR/probe-$1.png"
  case "$r" in
    rsvg)    rsvg-convert -w 32 -h 32 -o "$probe" "$PROBE_DIR/probe.svg" >/dev/null 2>&1 ;;
    magick)  magick -background none "$PROBE_DIR/probe.svg" "PNG32:$probe" >/dev/null 2>&1 ;;
    convert) convert -background none "$PROBE_DIR/probe.svg" "PNG32:$probe" >/dev/null 2>&1 ;;
    sharp)   node "$ROOT/tools/render-svg.mjs" "$PROBE_DIR/probe.svg" 32 32 "$probe" >/dev/null 2>&1 ;;
  esac
  [ -s "$probe" ]
}

RENDERER=""
if [ -n "${RENDER_CMD:-}" ]; then
  RENDERER="custom"
else
  command -v rsvg-convert >/dev/null 2>&1 && can_render rsvg    && RENDERER="rsvg"
  [ -z "$RENDERER" ] && command -v magick  >/dev/null 2>&1 && can_render magick  && RENDERER="magick"
  [ -z "$RENDERER" ] && command -v convert >/dev/null 2>&1 && can_render convert && RENDERER="convert"
  if [ -z "$RENDERER" ] && [ -d "$ROOT/tools/render/node_modules/sharp" ]; then
    can_render sharp && RENDERER="sharp"
  fi
  if [ -z "$RENDERER" ] && command -v npm >/dev/null 2>&1 && [ "${ALLOW_NPM_RENDER:-1}" = "1" ]; then
    log "renderer SVG belum ada — memasang sharp di tools/render (sekali saja)"
    ( cd "$ROOT/tools/render" && npm install --silent --no-audit --no-fund >/dev/null 2>&1 ) || true
    can_render sharp && RENDERER="sharp"
  fi
fi
[ -n "$RENDERER" ] || die "Tidak ada renderer SVG yang berfungsi. Pasang librsvg2-bin, atau: cd tools/render && npm install"
log "renderer: $RENDERER"

# render <svg> <lebar> <tinggi> <output>
render() {
  local svg="$1" w="$2" h="$3" out="$4"
  mkdir -p "$(dirname "$out")"
  case "$RENDERER" in
    rsvg)
      rsvg-convert -w "$w" -h "$h" -o "$out" "$svg" ;;
    magick)
      magick -background none -density 192 "$svg" -resize "${w}x${h}!" "PNG32:$out" ;;
    convert)
      convert -background none -density 192 "$svg" -resize "${w}x${h}!" "PNG32:$out" \
        || die "ImageMagick gagal me-render SVG (delegate rsvg hilang?) untuk $svg — pasang librsvg2-bin" ;;
    sharp)
      node "$ROOT/tools/render-svg.mjs" "$svg" "$w" "$h" "$out" >/dev/null ;;
    custom)
      # shellcheck disable=SC2059
      eval "$(printf '%s' "$RENDER_CMD" | sed "s|%i|'$svg'|g; s|%w|$w|g; s|%h|$h|g; s|%o|'$out'|g")" ;;
    *) die "renderer tidak dikenal: $RENDERER" ;;
  esac
  [ -s "$out" ] || die "render gagal: $svg -> $out"
}

# -----------------------------------------------------------------------------
# 2. Master PNG di branding/out (juga dipakai CI sebagai artifact).
# -----------------------------------------------------------------------------
log "master PNG -> branding/out/"
render "$BRAND/logo-icon.svg"       1024 1024 "$OUT/logo.png"
render "$BRAND/logo-icon.svg"        512  512 "$OUT/logo-512.png"
render "$BRAND/logo-icon.svg"        192  192 "$OUT/logo-192.png"
render "$BRAND/banner.svg"          1024  500 "$OUT/banner.png"     # feature graphic Play Store
render "$BRAND/og-banner.svg"       1200  630 "$OUT/og-banner.png"  # OG image web + README
render "$BRAND/logo-horizontal.svg" 1600  440 "$OUT/logo-horizontal.png"
render "$BRAND/logo-monochrome.svg"  512  512 "$OUT/monochrome.png"

# -----------------------------------------------------------------------------
# 3. Aset Flutter: ikon notifikasi, splash, ikon launcher legacy.
# -----------------------------------------------------------------------------
ANDROID_RES="$MOBILE/android/app/src/main/res"
if [ -d "$MOBILE/android" ]; then
  log "aset Android -> mobile/android/app/src/main/res"
  render "$BRAND/logo-monochrome.svg" 24 24 "$ANDROID_RES/drawable-mdpi/ic_stat_miyo.png"
  render "$BRAND/logo-monochrome.svg" 36 36 "$ANDROID_RES/drawable-hdpi/ic_stat_miyo.png"
  render "$BRAND/logo-monochrome.svg" 48 48 "$ANDROID_RES/drawable-xhdpi/ic_stat_miyo.png"
  render "$BRAND/logo-monochrome.svg" 72 72 "$ANDROID_RES/drawable-xxhdpi/ic_stat_miyo.png"
  render "$BRAND/logo-monochrome.svg" 96 96 "$ANDROID_RES/drawable-xxxhdpi/ic_stat_miyo.png"
  # Splash native dihasilkan flutter_native_splash (langkah CI). JANGAN menulis
  # hanya ke drawable-night: Android lint menolak resource yang punya kualifier
  # -night tanpa versi dasar (MissingDefaultResource → build release GAGAL).
  # Karena itu PNG dicetak ke folder assets; generator memakai berkas ini.
  render "$BRAND/splash.svg" 621 1380 "$MOBILE/assets/icon/splash.png"
  # Ikon adaptif: foreground & background terpisah (area aman 66%).
  render "$BRAND/logo-foreground.svg" 432 432 "$ANDROID_RES/mipmap-mdpi/ic_launcher_foreground.png"
  render "$BRAND/logo-background.svg" 432 432 "$ANDROID_RES/mipmap-mdpi/ic_launcher_background.png"
else
  warn "mobile/android belum ada — lewati aset drawable (workflow build-apk membuatnya lebih dulu)"
fi
# Ikon notifikasi juga disalin ke assets agar bisa dipakai ulang tanpa android/.
render "$BRAND/logo-monochrome.svg" 96 96 "$MOBILE/assets/icon/notification.png"

mkdir -p "$MOBILE/assets/icon"
log "aset mobile -> mobile/assets/icon/"
render "$BRAND/logo-icon.svg"       1024 1024 "$MOBILE/assets/icon/icon.png"
render "$BRAND/logo-foreground.svg"  432  432 "$MOBILE/assets/icon/foreground.png"
render "$BRAND/logo-background.svg"  432  432 "$MOBILE/assets/icon/background.png"
render "$BRAND/logo-monochrome.svg"  432  432 "$MOBILE/assets/icon/monochrome.png"
render "$BRAND/logo-horizontal.svg" 1600  440 "$MOBILE/assets/icon/logo-horizontal.png"
render "$BRAND/splash.svg"           621 1380 "$MOBILE/assets/icon/splash.png"

# -----------------------------------------------------------------------------
# 4. Aset web: favicon, PWA icons, OG image.
# -----------------------------------------------------------------------------
if [ -d "$WEB" ]; then
  log "aset web -> web/public/"
  render "$BRAND/logo-icon.svg"        512  512 "$WEB/public/icon-512.png"
  render "$BRAND/logo-icon.svg"        192  192 "$WEB/public/icon-192.png"
  render "$BRAND/logo-maskable.svg"    512  512 "$WEB/public/icon-maskable-512.png"
  # Favicon memakai versi full-bleed: rounded-rect menyisakan piksel
  # transparan di pojok, dan itu terlihat kotor di tab browser.
  render "$BRAND/logo-monochrome.svg"   32   32 "$WEB/public/favicon-32.png"
  render "$BRAND/logo-icon-fullbleed.svg" 48 48 "$WEB/public/favicon-48.png"
  render "$BRAND/logo-icon-fullbleed.svg" 16 16 "$WEB/public/favicon-16.png"
  render "$BRAND/logo-icon-fullbleed.svg" 180 180 "$WEB/public/apple-touch-icon.png"
  render "$BRAND/og-banner.svg"       1200  630 "$WEB/public/og-banner.png"
  render "$BRAND/logo-horizontal.svg" 1600  440 "$WEB/public/logo-horizontal.png"
  render "$BRAND/logo-icon.svg"       1024 1024 "$WEB/public/logo.png"
  if [ "${SKIP_ICO:-0}" != "1" ]; then
    node "$ROOT/tools/make-ico.mjs" "$WEB/public/favicon.ico" \
      "$WEB/public/favicon-16.png" "$WEB/public/favicon-32.png" "$WEB/public/favicon-48.png"
  fi
fi

# -----------------------------------------------------------------------------
# 5. Ikon launcher & splash Flutter (butuh Flutter SDK + pubspec terkonfigurasi).
# -----------------------------------------------------------------------------
if [ "${SKIP_FLUTTER:-0}" != "1" ] && command -v flutter >/dev/null 2>&1 && [ -d "$MOBILE/android" ]; then
  log "flutter pub get + flutter_launcher_icons + flutter_native_splash"
  ( cd "$MOBILE" && flutter pub get --offline >/dev/null 2>&1 || flutter pub get >/dev/null
    dart run flutter_launcher_icons || warn "flutter_launcher_icons gagal — ikon launcher manual dipakai"
    dart run flutter_native_splash:create || warn "flutter_native_splash gagal — splash manual dipakai" )
elif [ "${SKIP_FLUTTER:-0}" != "1" ]; then
  warn "flutter/android belum siap — flutter_launcher_icons & flutter_native_splash dilewati"
fi

# -----------------------------------------------------------------------------
# 9. Cek kontras tema (WCAG AA) — mencegah palet yang tidak terbaca lolos.
# -----------------------------------------------------------------------------
if [ -f "$ROOT/tools/check-contrast.py" ]; then
  if python3 "$ROOT/tools/check-contrast.py" >/dev/null 2>&1; then
    log "kontras 21 tema: lolos WCAG AA"
  else
    warn "ada tema dengan kontras di bawah target — jalankan: python3 tools/check-contrast.py"
  fi
fi

# Kontras teks pada ASET BRAND diukur dari piksel render (bukan dari stop
# gradien). Ini menangkap kasus seperti banner lama yang "aman" di atas
# gradien tetapi 1.5:1 di piksel nyata karena tertimpa pita/tile.
if [ -f "$ROOT/tools/check-brand-pixels.cjs" ] && [ -d "$ROOT/tools/render/node_modules/sharp" ]; then
  if node "$ROOT/tools/check-brand-pixels.cjs" >/dev/null 2>&1; then
    log "kontras teks banner/OG/splash: lolos (diukur dari piksel)"
  else
    warn "teks banner/OG/splash ada di bawah ambang — jalankan: node tools/check-brand-pixels.cjs"
  fi
fi

log "selesai. Ringkasan aset:"
find "$OUT" "$MOBILE/assets/icon" "$WEB/public" -maxdepth 1 -type f \( -name '*.png' -o -name '*.ico' \) 2>/dev/null | sort | sed 's/^/  /'
