#!/usr/bin/env python3
"""check-dart.py — pemeriksaan statis cepat untuk mobile/lib MiyoChat.

Bukan pengganti `flutter analyze` (itu tetap dijalankan di CI), tetapi menangkap
kelas kesalahan yang paling sering lolos saat tidak ada SDK Flutter:

  1. import relatif yang menunjuk ke file tidak ada
  2. import package yang tidak dideklarasikan di pubspec.yaml
  3. API package:collection tanpa import package:collection
  4. API Flutter yang lebih baru dari versi minimum yang dipakai
  5. context.read/watch<T>() untuk tipe yang tidak disediakan Provider
  6. kurung/kurawal tidak seimbang per file

Pemakaian: python3 tools/check-dart.py [direktori-mobile]
Keluar dengan kode 1 bila ada masalah.
"""
from __future__ import annotations

import pathlib
import re
import sys

# API package:collection yang sering dipakai tanpa sadar.
COLLECTION_EXTS = {
    "firstOrNull", "lastOrNull", "elementAtOrNull", "sorted", "groupBy",
    "sum", "average", "maxOrNull", "minOrNull", "flattened", "deepEquals",
}

# API Flutter yang belum ada di versi minimum (3.24).
TOO_NEW = {
    "withValues(": "Flutter 3.27+ — pakai withOpacity()",
    "SliverFloatingHeader": "Flutter 3.27+",
    "Expansible(": "Flutter 3.28+",
    "Color.from(": "Flutter 3.27+",
}


def strip_strings_and_comments(src: str) -> str:
    """Hapus isi string & komentar agar hitungan kurung tidak meleset."""
    out = []
    i, n = 0, len(src)
    while i < n:
        ch = src[i]
        if ch == "/" and i + 1 < n and src[i + 1] == "/":
            while i < n and src[i] != "\n":
                i += 1
        elif ch == "/" and i + 1 < n and src[i + 1] == "*":
            i += 2
            while i + 1 < n and not (src[i] == "*" and src[i + 1] == "/"):
                i += 1
            i += 2
        elif ch in "'\"":
            quote = ch
            triple = src.startswith(quote * 3, i)
            if triple:
                i += 3
                while i + 2 < n and not src.startswith(quote * 3, i):
                    i += 1
                i += 3
            else:
                i += 1
                while i < n and src[i] != quote:
                    if src[i] == "\\":
                        i += 1
                    i += 1
                i += 1
        else:
            out.append(ch)
            i += 1
    return "".join(out)


def main() -> int:
    mobile = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "mobile")
    lib = mobile / "lib"
    if not lib.is_dir():
        print(f"direktori tidak ditemukan: {lib}", file=sys.stderr)
        return 2

    pubspec = (mobile / "pubspec.yaml").read_text()
    declared = set(re.findall(r"^\s{2}(\w+):", pubspec, re.M)) | {"flutter"}

    files = sorted(lib.rglob("*.dart"))
    problems: list[str] = []

    # Tipe yang disediakan lewat Provider di main.dart.
    main_src = (lib / "main.dart").read_text() if (lib / "main.dart").exists() else ""
    # Dua gaya: `ChangeNotifierProvider<T>(...)` atau `ChangeNotifierProvider(create: (_) => T())`.
    provided = set(re.findall(r"(?:ChangeNotifier|Proxy)?Provider<(\w+)>", main_src))
    provided |= set(
        re.findall(r"Provider\(\s*create:\s*\([^)]*\)\s*=>\s*(\w+)\(", main_src)
    )

    for path in files:
        raw = path.read_text()
        code = strip_strings_and_comments(raw)
        rel = path.relative_to(mobile)

        # 1. import relatif harus ada
        for target in re.findall(r"^import '(\.{1,2}/[^']+)';", raw, re.M):
            if not (path.parent / target).resolve().exists():
                problems.append(f"{rel}: import tidak ditemukan → {target}")

        # 2. import package harus dideklarasikan
        for pkg in re.findall(r"^import 'package:(\w+)/", raw, re.M):
            if pkg not in declared:
                problems.append(f"{rel}: package '{pkg}' tidak ada di pubspec.yaml")

        # 3. API package:collection tanpa import-nya
        if "package:collection" not in raw:
            for ext in COLLECTION_EXTS:
                if re.search(rf"\.{ext}\b", code):
                    problems.append(
                        f"{rel}: .{ext} butuh 'package:collection' (atau ganti manual)"
                    )

        # 4. API Flutter terlalu baru
        for token, note in TOO_NEW.items():
            if token in code:
                problems.append(f"{rel}: {token.rstrip('(')} — {note}")

        # 5. Provider tidak terdaftar
        for wanted in re.findall(r"context\.(?:read|watch|select)<(\w+)>", code):
            if wanted not in provided:
                problems.append(f"{rel}: {wanted} tidak disediakan di main.dart")

        # 6. kurung seimbang
        for opening, closing, label in (("{", "}", "kurung kurawal"),
                                        ("(", ")", "kurung"),
                                        ("[", "]", "siku")):
            if code.count(opening) != code.count(closing):
                problems.append(
                    f"{rel}: {label} tidak seimbang "
                    f"({code.count(opening)} vs {code.count(closing)})"
                )

    print(f"Memeriksa {len(files)} berkas Dart di {lib} …")
    print(f"Provider terdaftar: {', '.join(sorted(provided)) or '(tidak ada)'}")
    if problems:
        print("\nMASALAH:")
        for item in sorted(set(problems)):
            print(f"  - {item}")
        return 1
    print("\nLulus — tidak ada masalah statis yang terdeteksi.")
    print("Catatan: ini bukan pengganti `flutter analyze`; jalankan itu di CI.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
