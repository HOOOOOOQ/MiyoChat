#!/usr/bin/env python3
"""Cek kontras WCAG AA untuk 21 tema di design/themes.json.
Jalankan: python3 tools/check-contrast.py
"""
import json, re, sys, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA = ROOT / "design" / "themes.json"


def parse_color(value):
    value = value.strip()
    m = re.match(r"rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)", value)
    if m:
        return (float(m.group(1)), float(m.group(2)), float(m.group(3)),
                float(m.group(4)) if m.group(4) else 1.0)
    h = value.lstrip("#")
    if len(h) == 8:
        return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), int(h[6:8], 16) / 255)
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), 1.0)


def flatten(fg, bg):
    r, g, b, a = fg
    return (r * a + bg[0] * (1 - a), g * a + bg[1] * (1 - a), b * a + bg[2] * (1 - a))


def luminance(rgb):
    def ch(c):
        c /= 255
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = (ch(c) for c in rgb[:3])
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def ratio(a, b):
    la, lb = luminance(a), luminance(b)
    hi, lo = max(la, lb), min(la, lb)
    return (hi + 0.05) / (lo + 0.05)


def stops(value):
    return [parse_color(c) for c in re.findall(r"#[0-9A-Fa-f]{3,8}|rgba?\([^)]*\)", value or "")]


def worst(text, bullets, bg):
    return min(ratio(parse_color(text)[:3], flatten(s, bg)) for s in bullets)


def main():
    themes = json.loads(DATA.read_text())["themes"]
    failed = []
    print(f"{'tema':20s} {'teks':>6s} {'muted':>6s} {'keluar':>7s} {'masuk':>6s}")
    for t in themes:
        bg = parse_color(t["bg"])
        r_text = ratio(parse_color(t["text"])[:3], bg)
        r_muted = ratio(parse_color(t["muted"])[:3], bg)
        r_out = worst(t["bubbleOutText"], stops(t["bubbleOut"]), bg)
        r_in = worst(t["bubbleInText"], stops(t["bubbleIn"]), bg)
        ok = r_text >= 4.5 and r_muted >= 3.0 and r_out >= 4.5 and r_in >= 4.5
        if not ok:
            failed.append(t["id"])
        print(f"{t['id']:20s} {r_text:6.2f} {r_muted:6.2f} {r_out:7.2f} {r_in:6.2f}"
              f"  {'OK' if ok else 'GAGAL'}")
    print()
    if failed:
        print("GAGAL (target: teks >= 4.5, muted >= 3.0, bubble >= 4.5):", ", ".join(failed))
        return 1
    print(f"Lulus — {len(themes)}/{len(themes)} tema memenuhi WCAG AA.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
