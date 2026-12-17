#!/bin/sh
# Links this repo into the Herdr app home, so edits here apply live.
# Refuses to replace anything that is not already a link to this repo.
#
# Layouts: layouts/<variant>.json in this repo is a BASE, linked at
# kumi/base/<variant>.json. The installed layouts/<variant>.json is a real
# file copied from the base, marked by kumi/managed/<variant>.json:
#   {"v":1,"layout":"layouts/<variant>.json","base":"kumi/base/<variant>.json","source":"<absolute base path in this checkout>"}
# kumi/managed/<variant>.last.json holds the exact last content written here,
# so kumi-tabs can later regenerate the installed layout (base + checked
# external mods) and spot foreign edits. An old symlink to this checkout is
# migrated: its target and bytes are backed up under
# ../herdr-app-backups/<date>-kumi-layouts/ (never overwritten), then it is
# replaced atomically by a real copy of the base. Anything else -- a real
# file without marker, a link elsewhere -- is foreign and left untouched.
#
# Icons: icons/ is linked at kumi/icons (the Lucide set the Panels dialog
# offers, kumi/icons/lucide/<name>.svg for svg()).
#
# --repair-layouts is a repair-only mode: for every managed variant it backs
# up the installed file under ../herdr-app-backups/<date>-kumi-layouts-repair/,
# rewrites it from the base (dropping external mods) and refreshes
# <variant>.last.json, touching neither shared.json nor layouts/.state/.
# It then exits without redoing the rest of the installation.
set -eu
K=$(cd "$(dirname "$0")" && pwd)
H=${HERDR_APP_HOME:-$HOME/.config/herdr-app}
while [ "$H" != "/" ] && [ "${H%/}" != "$H" ]; do H=${H%/}; done
backup_date=$(date +%Y-%m-%d)
safe_parent() (
  root=$1; relative=$2
  [ "$relative" = "." ] && return 0
  [ -e "$root" ] || [ -L "$root" ] || return 0
  resolved=$(cd -P -- "$root" && pwd -P) || return 1
  parent=$resolved
  while [ -n "$relative" ]; do
    part=${relative%%/*}
    if [ "$part" = "$relative" ]; then relative=; else relative=${relative#*/}; fi
    parent=${parent%/}/$part
    [ ! -L "$parent" ] || return 1
    [ -e "$parent" ] || return 0
    physical=$(cd -P -- "$parent" && pwd -P) || return 1
    case "$physical" in "${resolved%/}/"*) ;; *) return 1 ;; esac
  done
)
check_parent() {
  if safe_parent "$2" "$3"; then return 0; fi
  printf 'skip %s: unsafe parent %s/%s\n' "$1" "$2" "$3" >&2
  return 1
}
layout_parents() {
  for _lp_parent in layouts kumi/base kumi/managed; do
    check_parent "layouts/$1.json" "$H" "$_lp_parent" || return 1
  done
  for _lp_file in "$H/kumi/managed/$1.json" "$H/kumi/managed/$1.last.json"; do
    if [ -d "$_lp_file" ]; then
      printf 'skip layouts/%s.json: marker path is a directory: %s\n' "$1" "$_lp_file" >&2
      return 1
    fi
  done
}
link() {
  target=${2:-$1}
  check_parent "$target" "$H" "$(dirname "$target")" || return 0
  src=$K/$1; dst=$H/$target
  if [ -L "$dst" ]; then
    [ "$(readlink "$dst")" = "$src" ] && return 0
    echo "skip $target: links elsewhere ($(readlink "$dst"))" >&2; return 0
  fi
  if [ -e "$dst" ]; then echo "skip $target: exists and is not a link" >&2; return 0; fi
  mkdir -p "$(dirname "$dst")"; ln -s "$src" "$dst"; echo "linked $target"
}
json_escape() {
  _je_s=$1; _je_out=
  _je_tab=$(printf '\t'); _je_cr=$(printf '\r'); _je_nl=$(printf '\nX'); _je_nl=${_je_nl%X}
  while [ -n "$_je_s" ]; do
    _je_rest=${_je_s#?}
    if [ -z "$_je_rest" ]; then _je_c=$_je_s; else _je_c=${_je_s%"$_je_rest"}; fi
    case "$_je_c" in
      '"') _je_out="$_je_out\\\"" ;;
      '\') _je_out="$_je_out\\\\" ;;
      "$_je_tab") _je_out="$_je_out\\t" ;;
      "$_je_cr") _je_out="$_je_out\\r" ;;
      "$_je_nl") _je_out="$_je_out\\n" ;;
      *) _je_out="$_je_out$_je_c" ;;
    esac
    _je_s=$_je_rest
  done
  printf '%s' "$_je_out"
}
atomic_copy() (
  _ac_tmp=$(dirname "$2")/.$(basename "$2").tmp.$$
  (umask 077; mkdir "$_ac_tmp")
  trap 'rm -rf "$_ac_tmp"' 0
  cp "$1" "$_ac_tmp/file"; mv "$_ac_tmp/file" "$2"
)
unique_path() {
  _up_path=$1/$2; _up_n=1
  while [ -e "$_up_path" ] || [ -L "$_up_path" ]; do
    _up_path=$1/$2.$_up_n; _up_n=$((_up_n + 1))
  done
  printf '%s' "$_up_path"
}
write_marker() (
  _wm_dir=$H/kumi/managed; mkdir -p "$_wm_dir"
  _wm_tmp="$_wm_dir/.$1.json.tmp.$$"
  (umask 077; mkdir "$_wm_tmp")
  trap 'rm -rf "$_wm_tmp"' 0
  printf '{"v":1,"layout":"layouts/%s.json","base":"kumi/base/%s.json","source":"%s"}\n' \
    "$1" "$1" "$(json_escape "$K/layouts/$1.json")" > "$_wm_tmp/file"
  mv "$_wm_tmp/file" "$_wm_dir/$1.json"
)
write_last() {
  mkdir -p "$H/kumi/managed"
  atomic_copy "$2" "$H/kumi/managed/$1.last.json"
}
backup_legacy_link() {
  _bl_dir="$(dirname "$H")/herdr-app-backups/$backup_date-kumi-layouts"
  mkdir -p "$_bl_dir"
  _bl_link="$_bl_dir/$1.json.link"; _bl_copy="$_bl_dir/$1.json"; _bl_n=1
  while [ -e "$_bl_link" ] || [ -L "$_bl_link" ] || [ -e "$_bl_copy" ] || [ -L "$_bl_copy" ]; do
    _bl_link="$_bl_dir/$1.json.$_bl_n.link"; _bl_copy="$_bl_dir/$1.json.$_bl_n"; _bl_n=$((_bl_n + 1))
  done
  printf '%s\n' "$(readlink "$2")" > "$_bl_link"
  cp "$2" "$_bl_copy"
}
install_layout() {
  layout_parents "$1" || return 0
  _il_src=$K/layouts/$1.json
  _il_dst=$H/layouts/$1.json
  _il_marker=$H/kumi/managed/$1.json
  if [ -L "$_il_dst" ]; then
    if [ "$(readlink "$_il_dst")" = "$_il_src" ]; then
      check_parent "layouts/$1.json" "$(dirname "$H")" "herdr-app-backups/$backup_date-kumi-layouts" || return 0
      if [ -d "$_il_dst" ]; then
        printf 'skip layouts/%s.json: layout link points to a directory\n' "$1" >&2
        return 0
      fi
      link "layouts/$1.json" "kumi/base/$1.json"
      backup_legacy_link "$1" "$_il_dst"
      atomic_copy "$_il_src" "$_il_dst"
      write_last "$1" "$_il_dst"
      write_marker "$1"
      echo "migrated layouts/$1.json"
    else
      echo "skip layouts/$1.json: links elsewhere ($(readlink "$_il_dst")) (not managed by Kumi)" >&2
    fi
    return 0
  fi
  link "layouts/$1.json" "kumi/base/$1.json"
  if [ -e "$_il_dst" ]; then
    if [ -f "$_il_dst" ] && [ -f "$_il_marker" ]; then return 0; fi
    echo "skip layouts/$1.json: exists without a Kumi marker (not managed by Kumi)" >&2
    return 0
  fi
  mkdir -p "$(dirname "$_il_dst")"
  atomic_copy "$_il_src" "$_il_dst"
  write_last "$1" "$_il_dst"
  write_marker "$1"
  echo "installed layouts/$1.json"
}
repair_layouts() {
  for _rl_v in herdr-kumi herdr-kumi-glass; do
    layout_parents "$_rl_v" || continue
    [ -f "$H/kumi/managed/$_rl_v.json" ] || continue
    _rl_dst=$H/layouts/$_rl_v.json
    if [ -d "$_rl_dst" ] || { [ -e "$_rl_dst" ] && [ ! -f "$_rl_dst" ] && [ ! -L "$_rl_dst" ]; }; then
      echo "skip layouts/$_rl_v.json: exists and is not a regular file (not managed by Kumi)" >&2
      continue
    fi
    _rl_backup_dir="$(dirname "$H")/herdr-app-backups/$backup_date-kumi-layouts-repair"
    if [ -L "$_rl_dst" ] || [ -f "$_rl_dst" ]; then
      check_parent "layouts/$_rl_v.json" "$(dirname "$H")" "herdr-app-backups/$backup_date-kumi-layouts-repair" || continue
      mkdir -p "$_rl_backup_dir"
      if [ -L "$_rl_dst" ]; then
        printf '%s\n' "$(readlink "$_rl_dst")" > "$(unique_path "$_rl_backup_dir" "$_rl_v.json.link")"
      fi
      if [ -f "$_rl_dst" ]; then cp "$_rl_dst" "$(unique_path "$_rl_backup_dir" "$_rl_v.json")"; fi
    fi
    mkdir -p "$(dirname "$_rl_dst")" "$H/kumi/managed"
    atomic_copy "$K/layouts/$_rl_v.json" "$_rl_dst"
    atomic_copy "$_rl_dst" "$H/kumi/managed/$_rl_v.last.json"
    echo "repaired layouts/$_rl_v.json"
  done
}
usage() {
  printf 'Usage: %s [--repair-layouts]\n' "$0" >&2
}
repair_only=
case $# in
  0) ;;
  1)
    case $1 in
      --repair-layouts) repair_only=yes ;;
      *) usage; exit 2 ;;
    esac ;;
  *) usage; exit 2 ;;
esac
if [ -n "$repair_only" ]; then
  repair_layouts
  exit 0
fi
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
for v in herdr-kumi herdr-kumi-glass; do install_layout "$v"; done
for t in "$K"/themes/*.json; do link "themes/$(basename "$t")"; done
for m in "$K"/mods/*/; do link "mods/$(basename "$m")"; done
if [ -d "$K/icons" ]; then link icons kumi/icons; fi
link VERSION kumi-version
echo "keys.json is not linked: merge its sections into $H/keys.json by hand."
echo "If Kumi no longer appears (layout fell back to 'main' after a missing mod), run: $0 --repair-layouts"

reported_missing=
suggest_mods "Herdr Power Tools (4201bca)" "https://github.com/stefanoginella/herdr-powertools/tree/4201bca" \
  hide-names toast-names pane-menu machine-stats back-and-forward quick-actions \
  project-search go-to go-to-file editor-links file-editor agent-usage powertools-settings
suggest_mods "Herdr Roundup (0.12.0)" "https://github.com/carstenlucke/herdr-roundup/tree/v0.12.0" \
  roundup-preview
