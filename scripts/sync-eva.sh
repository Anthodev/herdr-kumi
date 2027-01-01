#!/bin/sh
# Copies the shared EVA and pane presentation helpers into the mods that import them.
# Herdr loads each mod from its own folder. --check reports stale copies (exit 1).
# In order: a helper comes before the ones it imports, so its fresh copy brings theirs along.
set -eu
K=$(cd "$(dirname "$0")/.." && pwd)
stale=0
for helper in browser.js settings-resume.js hidden-names.js pane-label.js pane-map.js pane-glyph.js panel-parts.js half-mark.js eva.js draw.js words.js state-history.js kin.js theme-variants.js glass-opacity.js color.js proc-kids.js native-process.js session-kids.js subagent-open.js subagent-transcript.js mod-switches.js; do
  src=$K/lib/$helper
  for m in "$K"/mods/kumi-*/; do
    grep -Fq "\"./$helper\"" "$m"*.js 2>/dev/null || continue
    dst=${m}$helper
    if cmp -s "$src" "$dst"; then continue; fi
    if [ "${1:-}" = "--check" ]; then echo "stale: ${dst#"$K"/}"; stale=1; continue; fi
    cp "$src" "$dst"; echo "synced ${dst#"$K"/}"
  done
done
exit "$stale"
