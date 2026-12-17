#!/bin/sh
# Copies the shared panel-settings helper into the mods that import it.
# Herdr loads each mod from its own folder. --check reports stale copies (exit 1).
set -eu
K=$(cd "$(dirname "$0")/.." && pwd)
stale=0
helper=panel-settings.js
src=$K/lib/$helper
for m in "$K"/mods/kumi-*/; do
  grep -Fq "\"./$helper\"" "$m"*.js 2>/dev/null || continue
  dst=${m}$helper
  if cmp -s "$src" "$dst"; then continue; fi
  if [ "${1:-}" = "--check" ]; then echo "stale: ${dst#"$K"/}"; stale=1; continue; fi
  cp "$src" "$dst"; echo "synced ${dst#"$K"/}"
done
exit "$stale"
