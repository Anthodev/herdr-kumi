#!/bin/sh
# Links this repo into the Herdr app home, so edits here apply live.
# Refuses to replace anything that is not already a link to this repo.
set -eu
K=$(cd "$(dirname "$0")" && pwd)
H=${HERDR_APP_HOME:-$HOME/.config/herdr-app}
link() {
  target=${2:-$1}
  src=$K/$1; dst=$H/$target
  if [ -L "$dst" ]; then
    [ "$(readlink "$dst")" = "$src" ] && return 0
    echo "skip $target: links elsewhere ($(readlink "$dst"))" >&2; return 0
  fi
  if [ -e "$dst" ]; then echo "skip $target: exists and is not a link" >&2; return 0; fi
  mkdir -p "$(dirname "$dst")"; ln -s "$src" "$dst"; echo "linked $target"
}
suggest_mods() {
  project=$1; url=$2; shift 2
  missing=
  for mod do
    [ -f "$H/mods/$mod/mod.json" ] || missing="$missing $mod"
  done
  [ -n "$missing" ] || return 0
  if [ -z "$reported_missing" ]; then
    printf '\nMissing companion mods (not installed automatically):\n'
    reported_missing=yes
  fi
  printf '  %s — %s\n   %s\n' "$project" "$url" "$missing"
}
for l in "$K"/layouts/*.json; do link "layouts/$(basename "$l")"; done
for t in "$K"/themes/*.json; do link "themes/$(basename "$t")"; done
for m in "$K"/mods/*/; do link "mods/$(basename "$m")"; done
link VERSION kumi-version
echo "keys.json is not linked: merge its sections into $H/keys.json by hand."

reported_missing=
suggest_mods "Herdr Power Tools (4201bca)" "https://github.com/stefanoginella/herdr-powertools/tree/4201bca" \
  hide-names toast-names pane-menu machine-stats back-and-forward quick-actions \
  project-search go-to go-to-file editor-links file-editor agent-usage powertools-settings
suggest_mods "Herdr Roundup (0.12.0)" "https://github.com/carstenlucke/herdr-roundup/tree/v0.12.0" \
  roundup-preview
