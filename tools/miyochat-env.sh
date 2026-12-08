#!/usr/bin/env bash
# Sumber bersama untuk menulis environment ke pembaca GitHub Actions:
#   - $GITHUB_ENV    (dipakai langkah selanjutnya)
#   - $GITHUB_OUTPUT (output langkah)
# Aman bila dijalankan di lokal (tidak menulis apa pun).
#
# Pemakaian:
#   source tools/miyochat-env.sh
#   write_env FS_PATH "/path"
#   write_output FG_COLOR "#ff0000"

write_env() {
  local key="$1" value="$2"
  [ -n "${GITHUB_ENV:-}" ] && printf '%s=%s\n' "$key" "$value" >> "$GITHUB_ENV"
  return 0
}

write_output() {
  local key="$1" value="$2"
  [ -n "${GITHUB_OUTPUT:-}" ] && printf '%s=%s\n' "$key" "$value" >> "$GITHUB_OUTPUT"
  return 0
}
