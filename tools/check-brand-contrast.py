#!/usr/bin/env python3
"""Cek kontras teks pada aset brand (banner, og-banner, splash, horizontal).

Ambang WCAG AA:
  - teks biasa  : 4.5:1
  - teks besar  : 3.0:1  (>=24px, atau >=18.66px bold)
  - elemen UI   : 3.0:1
"""
import sys

def lin(c: float) -> float:
    c /= 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

def lum(hex_: str) -> float:
    h = hex_.lstrip('#')
    r, g, b = (int(h[i:i + 2], 16) for i in (0, 2, 4))
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)

def ratio(fg: str, bg: str) -> float:
    a, b = lum(fg), lum(bg)
    hi, lo = max(a, b), min(a, b)
    return (hi + 0.05) / (lo + 0.05)

# (label, foreground, background, ambang)
# (label, foreground, background, ambang)
# Catatan: untuk aset bergradien (banner/OG/splash) nilai di sini adalah
# ringkasan; pengukuran yang mengikat ada di tools/check-brand-pixels.cjs
# yang memindai piksel render.
CHECKS = [
    # banner.svg — panel gelap di belakang teks
    ('banner wordmark (96px bold)',      '#FFFFFF', '#1953BE', 3.0),
    ('banner subtitle (24px)',           '#E7DBFF', '#0B2B9C', 4.5),
    ('banner E2EE (19px)',               '#C9B6FF', '#0D39AC', 4.5),
    ('banner FLUTTER + WEB (19px)',      '#9FD8FF', '#0B2C9E', 4.5),
    # og-banner.svg
    ('og wordmark (86px bold)',          '#FFFFFF', '#464891', 3.0),
    ('og tagline (23px)',                '#E3D4FF', '#0D3AAA', 4.5),
    # splash.svg — kasus terburuk dari scan piksel
    ('splash wordmark (86px bold)',      '#FFFFFF', '#513488', 3.0),
    ('splash tagline (26px)',            '#D9CCFF', '#3F276D', 4.5),
    # logo-horizontal.svg — latar putih terang
    ('horizontal wordmark solid',        '#160E38', '#FFFFFF', 4.5),
    ('horizontal tagline',               '#4B3A73', '#FFFFFF', 4.5),
    # mark: mata vs isi gelembung (harus terlihat)
    ('mata vs isi gelembung',            '#FFFFFF', '#1B31BF', 3.0),
    ('mata vs isi gelembung (kanan)',    '#E2DCFE', '#1450DC', 3.0),
]

def main() -> int:
    rows, fails = [], 0
    for label, fg, bg, need in CHECKS:
        r = ratio(fg, bg)
        ok = r >= need
        fails += not ok
        rows.append((label, fg, bg, r, need, ok))

    w = max(len(r[0]) for r in rows)
    print(f'{"Elemen".ljust(w)}  {"FG":<8} {"BG":<8} {"Rasio":>6}  {"Butuh":>5}  Status')
    print('-' * (w + 42))
    for label, fg, bg, r, need, ok in rows:
        print(f'{label.ljust(w)}  {fg:<8} {bg:<8} {r:6.2f}  {need:5.1f}  {"OK" if ok else "GAGAL"}')
    print()
    if fails:
        print(f'GAGAL — {fails} elemen di bawah ambang.')
        return 1
    print(f'Lulus — {len(rows)}/{len(rows)} elemen memenuhi WCAG AA.')
    return 0

if __name__ == '__main__':
    sys.exit(main())
