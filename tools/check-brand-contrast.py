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
CHECKS = [
    # banner.svg — panel gelap solid
    ('banner wordmark (84px bold)',      '#FFFFFF', '#241242', 3.0),
    ('banner subtitle (25px)',           '#D9CCFF', '#241242', 4.5),
    ('banner pill E2EE (15px)',          '#F3E9FF', '#241242', 4.5),
    ('banner pill FLUTTER+WEB (15px)',   '#F3E9FF', '#241242', 4.5),
    ('banner panel vs latar gradien',    '#241242', '#9F6BFF', 3.0),
    # og-banner.svg
    ('og wordmark (96px bold)',          '#FFFFFF', '#241242', 3.0),
    ('og tagline (28px)',                '#D9CCFF', '#241242', 4.5),
    ('og badge teks (17px)',             '#F3E9FF', '#2C1750', 4.5),
    # splash.svg — latar di sini gradien, jadi kasus terburuknya diukur
    # langsung dari piksel render (tools/scan-splash.cjs). Warna di bawah
    # adalah sampel terburuk yang benar-benar muncul di area teks.
    ('splash wordmark (86px bold)',      '#FFFFFF', '#6342A5', 3.0),
    ('splash tagline (26px)',            '#D9CCFF', '#4C2F83', 4.5),
    # logo-horizontal.svg
    ('horizontal wordmark solid',        '#1E1440', '#FFFFFF', 4.5),
    ('horizontal tagline',               '#4B3A73', '#FFFFFF', 4.5),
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
