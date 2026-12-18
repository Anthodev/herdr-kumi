#!/bin/sh
# Kumi update swap: replaces the installed kumi-* mods (copy mode) or moves a
# tagged checkout (checkout mode), waits for the new code's ack, and undoes it
# all when the ack is missing or not ok. Every step can be resumed after a kill.
#
# Usage: sh <journal-dir>/apply.sh <command> <journal-dir>
#   command: swap | rollback | resume | checkout-swap | checkout-rollback
#   The orchestrator copies this file from the INSTALLED kumi-tabs (never from a
#   download) to <journal-dir>/apply.sh and runs that copy: the script never
#   depends on its own location. The liveness check below looks for "apply.sh"
#   in the process command line, so keep that file name.
#
# Journal dir: its physical path must be exactly <home>/kumi/update/<id>
# (<id> = [A-Za-z0-9._-]+). Inputs, one line each (final newline optional):
#   home          absolute Herdr home (HERDR_APP_HOME)
# copy mode (swap, rollback):
#   mods.add      names of new mods, one per line (absent file = none)
#   mods.replace  names of installed mods replaced by a new folder
#   mods.remove   names of installed mods removed by the update
#   stage/<m>/    complete new folder of each added or replaced mod (same
#                 filesystem as mods/, so every move is one atomic rename)
#   backup        <home>/kumi/backups/<name>; old folders go to <backup>/mods/<m>
# checkout mode (checkout-swap, checkout-rollback):
#   checkout      absolute path of the git work tree K; mods/kumi-tabs must be a
#                 link to <K>/mods/kumi-tabs (as link.sh makes it)
#   from, to      versions X.Y.Z[-pre]: tags v<from> (installed) and v<to>
#   commit        commit id of v<to> the orchestrator verified after its fetch
# optional:
#   ack-timeout   seconds to wait for the ack, 1-3600 (default 60)
#   test-stop-after  tests only: SIGKILL itself at the Nth checkpoint (a crash)
# Mod names match kumi-[a-z0-9-]+ and appear in one list at most; kumi-tabs can
# only be replaced. Paths are checked physically (no symlinked folder anywhere
# between <home> and a moved folder); anything else is refused, nothing touched.
#
# Written by the script:
#   pid       PID of the running instance, created exclusively, removed on exit.
#             A live instance (kill -0 and /proc/<pid>/cmdline naming apply.sh)
#             makes any other invocation exit 75. A crash leaves a stale pid.
#   kind      copy | checkout (set by swap / checkout-swap)
#   state     swapping | swapped | finishing | done | rolling-back | rolled-back
#             (absent: nothing started). Written atomically.
#   steps     write-ahead log, each line appended BEFORE its action:
#             copy:     in <m>  (stage/<m> -> mods/<m>), out <m> (mods/<m> ->
#                       <backup>/mods/<m>), undo-in <m>, undo-out <m>
#             checkout: checkout to|from, link forward|rollback,
#                       touch forward|rollback, unlink <path>
#   from-id, to-id  checkout: commits resolved by checkout-swap
#   removed-links   checkout: "<path>\t<target>" for each link removed
#   link.log  checkout: output of K/link.sh
#   apply.log every message; error: why the last command failed or refused
# Read by the script:
#   ack       {"ok":true|false,"errors":[...]} written by the NEW kumi-tabs once
#             state is "swapped". It counts once it ends with "}" and is ok only
#             when it starts with {"ok":true (whitespace ignored). swap and
#             checkout-swap delete a stale ack first.
#
# swap: needs no state. Checks every folder, then state swapping; moves added
#   mods in, then each replaced mod out and its new folder in, kumi-tabs last;
#   removed mods stay. state swapped; waits for the ack. Ok: state finishing,
#   removed mods -> <backup>/mods, state done. Not ok, timeout or a failed
#   move: rollback.
# rollback: undoes the logged copy steps in reverse, each checked on disk first
#   (rerunning it is harmless), then state rolled-back. On a done update it is
#   the Undo: new folders go back to stage/, the old and removed ones come back.
# checkout-swap: needs no state, HEAD detached at v<from>, clean tracked files,
#   v<to> == commit. git checkout --detach v<to>, HERDR_APP_HOME=<home> sh
#   K/link.sh, touch -h every mods/kumi-* and themes/*.json link into K
#   (kumi-tabs last), state swapped, ack. Ok: remove the kumi links into K left
#   without a target (mods: no mod.json), state done. Else checkout-rollback.
# checkout-rollback: git checkout --detach v<from>, link.sh, touch -h, remove
#   the links left without a target, state rolled-back. On done (Undo) or
#   rolled-back, HEAD must be detached at v<to> resp. v<from> with clean
#   tracked files. While the update is in flight, HEAD at v<from> with clean
#   tracked files needs no checkout; --force only when every changed tracked
#   file is what an interrupted checkout leaves (a path v<from>..v<to> changes,
#   holding one side's version); any other edit fails, never overwritten.
# resume (after a crash: state set, no live pid): forward only when the new
#   code is completely in place (copy: every added/replaced mod sits in mods/
#   and its stage folder is gone, removed mods untouched; checkout: HEAD
#   detached at v<to>, clean), then (checkout: link.sh + touch again) state
#   swapped and the ack as in swap; otherwise roll back. finishing: finish;
#   rolling-back: roll back; done, rolled-back, absent: nothing to do. swap and
#   resume block until the ack: whoever runs resume must not wait for it
#   before writing the ack. If the kill fell between the two renames of
#   kumi-tabs, no kumi-tabs is installed: run resume by hand. Before that
#   step, apply.log and error hold the exact command and where the old
#   kumi-tabs is (error is removed once the new one is in).
#
# Exit: 0 done (swap, resume) / rolled back (rollback commands) / nothing to
# do; 3 rolled back instead of done (see error); 2 refused, nothing changed;
# 75 busy; 1 failed midway, state left as is: run resume.
set -eu
LC_ALL=C
export LC_ALL
unset CDPATH
umask 022

nl='
'
J=
JOK=
LOCKED=
CP=0
STOP_AT=0
TIMEOUT=60

log() {
  printf 'apply.sh: %s\n' "$*" >&2
  if [ -n "$JOK" ]; then printf '[%s] %s\n' "$$" "$*" >> "$J/apply.log" 2>/dev/null || :; fi
}
note_error() {
  if [ -n "$JOK" ]; then printf '%s\n' "$*" >> "$J/error" 2>/dev/null || :; fi
}
refuse() { log "refused: $*"; note_error "$*"; exit 2; }
fail() { log "failed: $*"; note_error "$*"; exit 1; }

usage() {
  printf 'usage: sh apply.sh swap|rollback|resume|checkout-swap|checkout-rollback <journal-dir>\n' >&2
  exit 2
}

valid_name() {
  case $1 in kumi-?*) ;; *) return 1 ;; esac
  case ${1#kumi-} in *[!a-z0-9-]*) return 1 ;; esac
}
valid_component() {
  case $1 in ''|.|..|*[!A-Za-z0-9._-]*) return 1 ;; esac
}
valid_hex() {
  case $1 in ''|*[!0-9a-f]*) return 1 ;; esac
  [ ${#1} -eq 40 ] || [ ${#1} -eq 64 ]
}
valid_version() {
  vv_core=${1%%-*}
  case $vv_core in ''|*[!0-9.]*|.*|*.|*..*) return 1 ;; esac
  [ "$(printf '%s' "$vv_core" | tr -cd .)" = .. ] || return 1
  if [ "$vv_core" != "$1" ]; then
    case ${1#*-} in ''|*[!0-9A-Za-z.-]*|*..*) return 1 ;; esac
  fi
}

# One non-empty line, printed back (the caller's $(...) drops the newline).
read_one() {
  if [ ! -f "$1" ] || [ -L "$1" ]; then refuse "missing or not a regular file: ${1##*/}"; fi
  ro_v=$(cat "$1")
  case $ro_v in ''|*"$nl"*) refuse "${1##*/} must hold one non-empty line" ;; esac
  printf '%s\n' "$ro_v"
}
read_int() {
  ri_v=$(read_one "$1")
  case $ri_v in ''|*[!0-9]*) refuse "${1##*/} must be a number" ;; esac
  if [ ${#ri_v} -gt 6 ] || [ "$ri_v" -lt 1 ] || [ "$ri_v" -gt "$2" ]; then
    refuse "${1##*/} must be between 1 and $2"
  fi
  printf '%s\n' "$ri_v"
}

# D: a real directory (not a link), A: absent, F: anything else.
loc() {
  if [ -L "$1" ]; then echo F
  elif [ -d "$1" ]; then echo D
  elif [ -e "$1" ]; then echo F
  else echo A
  fi
}
rel() { printf '%s' "${1#"$H"/}"; }
# $1 as one single-quoted shell word.
quote() { printf "'%s'" "$(printf '%s' "$1" | sed "s/'/'\\\\''/g")"; }

# --- pid lock --------------------------------------------------------------
take_pid() { ( set -C; printf '%s\n' "$$" > "$J/pid" ) 2>/dev/null; }
alive() {
  case $1 in ''|*[!0-9]*) return 1 ;; esac
  kill -0 "$1" 2>/dev/null || return 1
  if [ -r "/proc/$1/cmdline" ]; then
    tr '\0' ' ' < "/proc/$1/cmdline" | grep -q 'apply\.sh' || return 1
  fi
}
lock() {
  if take_pid; then LOCKED=1; return 0; fi
  lk_other=$(cat "$J/pid" 2>/dev/null || :)
  if alive "$lk_other"; then
    printf 'apply.sh: busy: pid %s runs on this journal\n' "$lk_other" >&2
    exit 75
  fi
  log "removing stale pid $lk_other"
  rm -f "$J/pid"
  if take_pid; then LOCKED=1; return 0; fi
  printf 'apply.sh: busy: another instance took this journal\n' >&2
  exit 75
}
unlock() {
  if [ -n "$LOCKED" ] && [ "$(cat "$J/pid" 2>/dev/null || :)" = "$$" ]; then rm -f "$J/pid"; fi
}

# --- journal ---------------------------------------------------------------
checkpoint() {
  CP=$((CP + 1))
  if [ "$CP" -eq "$STOP_AT" ]; then
    log "test hook: killed at checkpoint $CP"
    kill -s KILL "$$"
    exit 137
  fi
}
get_file_word() {
  if [ -e "$J/$1" ] || [ -L "$J/$1" ]; then read_one "$J/$1"; else echo none; fi
}
set_state() {
  [ "$(loc "$J/state")" != D ] || fail "state is a directory"
  printf '%s\n' "$1" > "$J/state.tmp"
  mv -f "$J/state.tmp" "$J/state"
  log "state $1"
  checkpoint
}
log_step() {
  printf '%s\n' "$*" >> "$J/steps"
  checkpoint
}
require_kind() {
  rk_k=$(get_file_word kind)
  if [ "$rk_k" != none ] && [ "$rk_k" != "$1" ]; then refuse "this journal holds a $rk_k update"; fi
}

nap() { sleep 0.2 2>/dev/null || sleep 1; }
# Sets ACK to ok | rejected | expired, and ACK_MSG. date +%s counts whole
# seconds: -gt makes the wait at least TIMEOUT (at most TIMEOUT + 1).
wait_ack() {
  wa_end=$(( $(date +%s) + TIMEOUT ))
  log "waiting up to ${TIMEOUT}s for ack"
  while :; do
    if [ -f "$J/ack" ]; then
      wa_a=$(tr -d ' \t\r\n' < "$J/ack" 2>/dev/null) || wa_a=
      case $wa_a in
        *'}')
          wa_raw=$(tr '\r\n' '  ' < "$J/ack" 2>/dev/null) || wa_raw=$wa_a
          log "ack: $wa_raw"
          case $wa_a in
            '{"ok":true,'*|'{"ok":true}'*) ACK=ok ;;
            *) ACK=rejected; ACK_MSG="the new version reported errors: $wa_raw" ;;
          esac
          return 0 ;;
      esac
    fi
    if [ "$(date +%s)" -gt "$wa_end" ]; then
      ACK=expired; ACK_MSG="no ack within ${TIMEOUT}s"
      return 0
    fi
    nap
  done
}

# --- copy mode -------------------------------------------------------------
in_list() {
  case "$nl$2$nl" in *"$nl$1$nl"*) return 0 ;; esac
  return 1
}
read_list() {
  rl_f=$J/$1
  if [ ! -e "$rl_f" ] && [ ! -L "$rl_f" ]; then return 0; fi
  if [ ! -f "$rl_f" ] || [ -L "$rl_f" ]; then refuse "$1 is not a regular file"; fi
  while IFS= read -r rl_m || [ -n "$rl_m" ]; do
    if [ -z "$rl_m" ]; then continue; fi
    valid_name "$rl_m" || refuse "invalid mod name in $1: $rl_m"
    printf '%s\n' "$rl_m"
  done < "$rl_f"
}
copy_inputs() {
  ADD=$(read_list mods.add)
  REPL=$(read_list mods.replace)
  REM=$(read_list mods.remove)
  ci_all=
  for ci_m in $ADD $REPL $REM; do
    case " $ci_all " in *" $ci_m "*) refuse "$ci_m is listed twice" ;; esac
    ci_all="$ci_all $ci_m"
  done
  if in_list kumi-tabs "$ADD" || in_list kumi-tabs "$REM"; then refuse "kumi-tabs can only be replaced"; fi
  ci_b=$(read_one "$J/backup")
  BNAME=${ci_b##*/}
  valid_component "$BNAME" || refuse "invalid backup folder name"
  if [ "$ci_b" != "$HOME_GIVEN/kumi/backups/$BNAME" ] && [ "$ci_b" != "$H/kumi/backups/$BNAME" ]; then
    refuse "backup must be <home>/kumi/backups/<name>"
  fi
  B=$H/kumi/backups/$BNAME
  for ci_d in "$H/kumi/backups" "$B" "$B/mods" "$J/stage"; do
    case $(loc "$ci_d") in F) refuse "$(rel "$ci_d") is not a real directory" ;; esac
  done
}
role() {
  if in_list "$1" "$ADD"; then echo add
  elif in_list "$1" "$REPL"; then echo replace
  elif in_list "$1" "$REM"; then echo remove
  else echo none
  fi
}
# Where a mod's folders are, as old | mid | new | bad. old: as before the
# update; new: as after it; mid: a replaced mod moved out, its new folder not in.
mod_state() {
  ms_s=$(loc "$J/stage/$2"); ms_k=$(loc "$M/$2"); ms_b=$(loc "$B/mods/$2")
  case $1:$ms_s$ms_k$ms_b in
    add:DA?|replace:DDA|remove:?DA) echo old ;;
    replace:DAD) echo mid ;;
    add:AD?|replace:ADD|remove:?AD) echo new ;;
    *) echo bad ;;
  esac
}
copy_preconditions() {
  for cp_m in $ADD $REPL; do
    [ "$(loc "$J/stage/$cp_m")" = D ] || refuse "stage/$cp_m is not a real folder"
  done
  for cp_m in $ADD; do
    [ "$(loc "$M/$cp_m")" = A ] || refuse "mods/$cp_m already exists"
  done
  for cp_m in $REPL $REM; do
    [ "$(loc "$M/$cp_m")" = D ] || refuse "mods/$cp_m is not a real folder"
    [ "$(loc "$B/mods/$cp_m")" = A ] || refuse "the backup already holds $cp_m"
  done
  for cp_m in $REM; do
    [ "$(loc "$J/stage/$cp_m")" = A ] || refuse "stage/$cp_m exists for a removed mod"
  done
}
make_dirs() {
  for md_d do
    case $(loc "$md_d") in
      A) mkdir "$md_d" ;;
      D) ;;
      *) refuse "$(rel "$md_d") is not a real directory" ;;
    esac
  done
}
# move <src> <dst> <failure handler>: one rename, never into an existing path.
move() {
  [ "$(loc "$1")" = D ] || "$3" "missing $(rel "$1")"
  [ "$(loc "$2")" = A ] || "$3" "already exists: $(rel "$2")"
  mv "$1" "$2" || "$3" "cannot move $(rel "$1") to $(rel "$2")"
  log "moved $(rel "$1") -> $(rel "$2")"
  checkpoint
}
do_in() {
  log_step in "$1"
  move "$J/stage/$1" "$M/$1" swap_failed
}
do_out() {
  log_step out "$1"
  move "$M/$1" "$B/mods/$1" "$2"
}
swap_failed() {
  log "swap failed: $1; rolling back"
  # Only tabs_out_note can be there: the rollback below brings kumi-tabs back.
  rm -f "$J/error"
  note_error "$1"
  rollback_copy
  exit 3
}
# kumi-tabs leaves mods/ before its new folder moves in: a crash between the
# two leaves Herdr without kumi-tabs, so nothing resumes the swap. Say how.
tabs_out_note() {
  tn_msg="if the update stops before kumi-tabs is back, run: sh $(quote "$J/apply.sh") resume $(quote "$J")"
  tn_msg="$tn_msg (the old kumi-tabs is in $B/mods/kumi-tabs)"
  log "$tn_msg"
  printf '%s\n' "$tn_msg" > "$J/error"
}

# Sets STEPS to the logged forward steps, "op:mod" in log order. A last line
# cut by a kill has no newline: its action never started, read skips it.
read_steps() {
  STEPS=
  if [ ! -f "$J/steps" ]; then return 0; fi
  while IFS=' ' read -r rs_op rs_m; do
    case $rs_op in
      in|out) ;;
      undo-in|undo-out) continue ;;
      *) fail "unexpected line in steps: $rs_op" ;;
    esac
    valid_name "$rs_m" || fail "unexpected mod in steps: $rs_m"
    [ "$(role "$rs_m")" != none ] || fail "steps names $rs_m, which no list holds"
    STEPS="$STEPS $rs_op:$rs_m"
  done < "$J/steps"
}
rollback_copy() {
  read_steps
  case $(loc "$J/stage") in A) mkdir "$J/stage" ;; D) ;; *) fail "stage is not a real directory" ;; esac
  for rc_e in $STEPS; do
    rc_m=${rc_e#*:}
    [ "$(mod_state "$(role "$rc_m")" "$rc_m")" != bad ] ||
      fail "cannot roll back $rc_m: unexpected folders in stage/, mods/ or the backup"
  done
  set_state rolling-back
  rc_rev=
  for rc_e in $STEPS; do rc_rev="$rc_e $rc_rev"; done
  for rc_e in $rc_rev; do
    rc_m=${rc_e#*:}
    case ${rc_e%%:*} in
      in)
        if [ "$(loc "$J/stage/$rc_m")" = A ] && [ "$(loc "$M/$rc_m")" = D ]; then
          log_step undo-in "$rc_m"
          move "$M/$rc_m" "$J/stage/$rc_m" fail
        fi ;;
      out)
        if [ "$(loc "$B/mods/$rc_m")" = D ]; then
          log_step undo-out "$rc_m"
          move "$B/mods/$rc_m" "$M/$rc_m" fail
        fi ;;
    esac
  done
  set_state rolled-back
}
copy_all_new() {
  for an_m in $ADD; do [ "$(mod_state add "$an_m")" = new ] || return 1; done
  for an_m in $REPL; do [ "$(mod_state replace "$an_m")" = new ] || return 1; done
  for an_m in $REM; do [ "$(mod_state remove "$an_m")" = old ] || return 1; done
}
copy_finish() {
  for cf_m in $REM; do
    case $(mod_state remove "$cf_m") in
      old) do_out "$cf_m" fail ;;
      new) ;;
      *) fail "cannot remove $cf_m: unexpected folders in mods/ or the backup" ;;
    esac
  done
  set_state "done"
}
copy_await() {
  wait_ack
  if [ "$ACK" = ok ]; then
    set_state finishing
    copy_finish
    exit 0
  fi
  log "$ACK_MSG; rolling back"
  note_error "$ACK_MSG"
  rollback_copy
  exit 3
}

cmd_swap() {
  copy_inputs
  require_kind copy
  sw_st=$(get_file_word state)
  [ "$sw_st" = none ] || refuse "already started (state $sw_st): use resume or rollback"
  copy_preconditions
  make_dirs "$H/kumi/backups" "$B" "$B/mods"
  rm -f "$J/ack" "$J/steps"
  printf 'copy\n' > "$J/kind"
  set_state swapping
  for sw_m in $ADD; do do_in "$sw_m"; done
  for sw_m in $REPL; do
    if [ "$sw_m" != kumi-tabs ]; then
      do_out "$sw_m" swap_failed
      do_in "$sw_m"
    fi
  done
  if in_list kumi-tabs "$REPL"; then
    tabs_out_note
    do_out kumi-tabs swap_failed
    do_in kumi-tabs
    rm -f "$J/error"
  fi
  set_state swapped
  copy_await
}
cmd_rollback() {
  copy_inputs
  require_kind copy
  rb_st=$(get_file_word state)
  case $rb_st in
    none) log "nothing to roll back" ;;
    swapping|swapped|finishing|done|rolling-back|rolled-back) rollback_copy ;;
    *) fail "unknown state $rb_st" ;;
  esac
  exit 0
}
resume_copy() {
  copy_inputs
  ru_st=$(get_file_word state)
  case $ru_st in
    none|done) log "nothing to resume (state $ru_st)"; exit 0 ;;
    rolled-back) log "nothing to resume (state rolled-back)"; exit 3 ;;
    swapping|swapped)
      if copy_all_new; then
        if [ "$ru_st" = swapping ]; then set_state swapped; fi
        copy_await
      fi
      log "the new version is not completely in place; rolling back"
      rollback_copy
      exit 3 ;;
    finishing) copy_finish; exit 0 ;;
    rolling-back) rollback_copy; exit 3 ;;
    *) fail "unknown state $ru_st" ;;
  esac
}

# --- checkout mode ---------------------------------------------------------
git_env() {
  unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_OBJECT_DIRECTORY \
    GIT_ALTERNATE_OBJECT_DIRECTORIES GIT_COMMON_DIR GIT_NAMESPACE
  GIT_TERMINAL_PROMPT=0
  GIT_OPTIONAL_LOCKS=0
  export GIT_TERMINAL_PROMPT GIT_OPTIONAL_LOCKS
}
g() { git -C "$KP" "$@"; }
checkout_inputs() {
  ck_k=$(read_one "$J/checkout")
  case $ck_k in /*) ;; *) refuse "checkout must be an absolute path" ;; esac
  [ -d "$ck_k" ] || refuse "checkout is not a directory"
  KP=$(cd -P "$ck_k" && pwd -P)
  FROM=$(read_one "$J/from")
  valid_version "$FROM" || refuse "invalid from version"
  TO=$(read_one "$J/to")
  valid_version "$TO" || refuse "invalid to version"
  [ -L "$M/kumi-tabs" ] || refuse "mods/kumi-tabs is not a link"
  ck_t=$(readlink "$M/kumi-tabs")
  case $ck_t in /?*/mods/kumi-tabs) ;; *) refuse "mods/kumi-tabs does not link to <checkout>/mods/kumi-tabs" ;; esac
  KL=${ck_t%/mods/kumi-tabs}
  if [ ! -d "$KL" ] || [ "$(cd -P "$KL" && pwd -P)" != "$KP" ]; then
    refuse "mods/kumi-tabs does not link into the checkout"
  fi
  ck_top=$(g rev-parse --show-toplevel 2>/dev/null) || refuse "checkout is not a git work tree"
  [ "$(cd -P "$ck_top" && pwd -P)" = "$KP" ] || refuse "checkout is not the top of its work tree"
  if [ ! -f "$KL/link.sh" ] || [ -L "$KL/link.sh" ]; then refuse "link.sh is missing from the checkout"; fi
  case $(loc "$H/themes") in F) refuse "themes is not a real directory" ;; esac
}
tag_id() { g rev-parse --verify -q "refs/tags/v$1^{commit}" 2>/dev/null; }
# The detached HEAD commit, or "attached" when HEAD is on a branch.
head_state() {
  if g symbolic-ref -q HEAD >/dev/null 2>&1; then echo attached; return 0; fi
  g rev-parse --verify -q HEAD 2>/dev/null || echo none
}
tree_clean() {
  tc_s=$(g status --porcelain --untracked-files=no 2>/dev/null) || return 1
  [ -z "$tc_s" ]
}
# Whether tracked path $1 holds what an interrupted checkout between v<from>
# and v<to> leaves: a path CO_CHANGED lists, holding v<from>'s or v<to>'s
# version (absent where one of them lacks it). A path git quoted is never.
co_residue() {
  case $1 in '"'*) return 1 ;; esac
  in_list "$1" "$CO_CHANGED" || return 1
  if [ -L "$KP/$1" ]; then return 1; fi
  if [ -f "$KP/$1" ]; then
    cs_id=$(g hash-object -- "$1" 2>/dev/null) || return 1
    for cs_c in "$FROM_ID" "$TO_ID"; do
      if [ "$(g rev-parse -q --verify "$cs_c:$1" 2>/dev/null || :)" = "$cs_id" ]; then return 0; fi
    done
    return 1
  fi
  if [ -e "$KP/$1" ]; then return 1; fi
  ! g cat-file -e "$FROM_ID:$1" 2>/dev/null || ! g cat-file -e "$TO_ID:$1" 2>/dev/null
}
# Sets CR_MODE, how an in-flight rollback moves HEAD ($1) back to v<from>:
# skip (there, clean), plain (clean), force (only checkout residue differs);
# fails on any other change of a tracked file, which a force would destroy.
co_back_mode() {
  if tree_clean; then
    if [ "$1" = "$FROM_ID" ]; then CR_MODE=skip; else CR_MODE=plain; fi
    return 0
  fi
  cm_dirty=$(g -c core.quotePath=false diff --name-only --no-renames HEAD -- 2>/dev/null) ||
    fail "git diff failed: roll back by hand (git checkout v$FROM)"
  CO_CHANGED=$(g -c core.quotePath=false diff --name-only --no-renames "$FROM_ID" "$TO_ID" -- 2>/dev/null) ||
    fail "git diff v$FROM v$TO failed: roll back by hand (git checkout v$FROM)"
  [ -n "$cm_dirty" ] || fail "tracked files have local changes git diff doesn't show: roll back by hand"
  while IFS= read -r cm_p; do
    if [ -n "$cm_p" ] && ! co_residue "$cm_p"; then
      fail "tracked files have local changes ($cm_p): save them (git stash in $KP), then resume"
    fi
  done <<EOF
$cm_dirty
EOF
  CR_MODE=force
}
co_ids() {
  FROM_ID=$(read_one "$J/from-id")
  valid_hex "$FROM_ID" || fail "invalid from-id"
  TO_ID=$(read_one "$J/to-id")
  valid_hex "$TO_ID" || fail "invalid to-id"
}
links_into_k() {
  [ -L "$1" ] || return 1
  lk_t=$(readlink "$1") || return 1
  case $lk_t in "$KL"/*) return 0 ;; esac
  return 1
}
touch_links() {
  for tl_p in "$M"/kumi-* "$H"/themes/*.json; do
    if [ "$tl_p" != "$M/kumi-tabs" ] && links_into_k "$tl_p"; then touch -h "$tl_p"; fi
  done
  if links_into_k "$M/kumi-tabs"; then touch -h "$M/kumi-tabs"; fi
}
# A kumi link into K whose target is gone; for a mod, also a folder left with
# only Herdr's ignored gpui-kit.d.ts (git keeps a folder holding ignored files).
link_orphaned() {
  links_into_k "$1" || return 1
  case $1 in
    "$M/kumi-tabs") return 1 ;;
    "$M"/*) [ ! -f "$1/mod.json" ] ;;
    *) [ ! -e "$1" ] ;;
  esac
}
remove_orphan_links() {
  for ro_p in "$M"/kumi-* "$H"/themes/*.json; do
    if link_orphaned "$ro_p"; then
      ro_t=$(readlink "$ro_p")
      log_step unlink "$(rel "$ro_p")"
      printf '%s\t%s\n' "$(rel "$ro_p")" "$ro_t" >> "$J/removed-links"
      rm -f "$ro_p"
      log "removed link $(rel "$ro_p") -> $ro_t"
      checkpoint
    fi
  done
}
# co_install <label> <failure handler>: link.sh, then touch -h the links.
co_install() {
  log_step link "$1"
  HERDR_APP_HOME=$HOME_GIVEN sh "$KL/link.sh" </dev/null >>"$J/link.log" 2>&1 ||
    "$2" "link.sh failed (see link.log)"
  checkpoint
  log_step touch "$1"
  touch_links
  checkpoint
}
co_swap_failed() {
  log "swap failed: $1; rolling back"
  note_error "$1"
  co_rollback
  exit 3
}
co_rollback() {
  co_ids
  cr_st=$(get_file_word state)
  cr_h=$(head_state)
  [ "$cr_h" != attached ] || fail "HEAD is on a branch: roll back by hand (git checkout v$FROM)"
  CR_MODE=plain
  case $cr_st in
    done)
      [ "$cr_h" = "$TO_ID" ] || fail "HEAD is not at v$TO: undo by hand"
      tree_clean || fail "tracked files have local changes: undo by hand" ;;
    rolled-back)
      [ "$cr_h" = "$FROM_ID" ] || fail "HEAD is not at v$FROM"
      tree_clean || fail "tracked files have local changes" ;;
    *)
      if [ "$cr_h" != "$TO_ID" ] && [ "$cr_h" != "$FROM_ID" ]; then
        fail "HEAD is neither at v$FROM nor at v$TO: roll back by hand"
      fi
      co_back_mode "$cr_h" ;;
  esac
  set_state rolling-back
  log_step checkout from
  case $CR_MODE in
    skip) log "HEAD is already at v$FROM" ;;
    force)
      log "forcing v$FROM over what an interrupted checkout left"
      g -c advice.detachedHead=false checkout -q --force --detach "$FROM_ID" || fail "git checkout v$FROM failed" ;;
    *) g -c advice.detachedHead=false checkout -q --detach "$FROM_ID" || fail "git checkout v$FROM failed" ;;
  esac
  checkpoint
  co_install rollback fail
  remove_orphan_links
  set_state rolled-back
}
co_await() {
  wait_ack
  if [ "$ACK" = ok ]; then
    set_state finishing
    co_finish
    exit 0
  fi
  log "$ACK_MSG; rolling back"
  note_error "$ACK_MSG"
  co_rollback
  exit 3
}
co_finish() {
  remove_orphan_links
  set_state "done"
}

cmd_checkout_swap() {
  checkout_inputs
  require_kind checkout
  cs_st=$(get_file_word state)
  [ "$cs_st" = none ] || refuse "already started (state $cs_st): use resume or checkout-rollback"
  FROM_ID=$(tag_id "$FROM") || refuse "tag v$FROM not found in the checkout"
  TO_ID=$(tag_id "$TO") || refuse "tag v$TO not found in the checkout"
  cs_c=$(read_one "$J/commit")
  valid_hex "$cs_c" || refuse "invalid commit id"
  [ "$TO_ID" = "$cs_c" ] || refuse "v$TO is $TO_ID, not the verified $cs_c"
  [ "$FROM_ID" != "$TO_ID" ] || refuse "v$FROM and v$TO are the same commit"
  cs_h=$(head_state)
  [ "$cs_h" != attached ] || refuse "HEAD is on a branch: update by hand"
  [ "$cs_h" = "$FROM_ID" ] || refuse "HEAD is not at v$FROM"
  tree_clean || refuse "tracked files have local changes"
  rm -f "$J/ack" "$J/steps" "$J/removed-links" "$J/link.log"
  printf '%s\n' "$FROM_ID" > "$J/from-id"
  printf '%s\n' "$TO_ID" > "$J/to-id"
  printf 'checkout\n' > "$J/kind"
  set_state swapping
  log_step checkout to
  g -c advice.detachedHead=false checkout -q --detach "$TO_ID" || co_swap_failed "git checkout v$TO failed"
  checkpoint
  co_install forward co_swap_failed
  set_state swapped
  co_await
}
cmd_checkout_rollback() {
  checkout_inputs
  require_kind checkout
  cb_st=$(get_file_word state)
  case $cb_st in
    none) log "nothing to roll back" ;;
    swapping|swapped|finishing|done|rolling-back|rolled-back) co_rollback ;;
    *) fail "unknown state $cb_st" ;;
  esac
  exit 0
}
resume_checkout() {
  checkout_inputs
  rk_st=$(get_file_word state)
  case $rk_st in
    none|done) log "nothing to resume (state $rk_st)"; exit 0 ;;
    rolled-back) log "nothing to resume (state rolled-back)"; exit 3 ;;
  esac
  co_ids
  case $rk_st in
    swapping|swapped)
      if [ "$(head_state)" = "$TO_ID" ] && tree_clean; then
        if [ "$rk_st" = swapping ]; then
          co_install forward co_swap_failed
          set_state swapped
        fi
        co_await
      fi
      log "HEAD is not cleanly at v$TO; rolling back"
      co_rollback
      exit 3 ;;
    finishing) co_finish; exit 0 ;;
    rolling-back) co_rollback; exit 3 ;;
    *) fail "unknown state $rk_st" ;;
  esac
}
cmd_resume() {
  re_k=$(get_file_word kind)
  case $re_k in
    copy) resume_copy ;;
    checkout) resume_checkout ;;
    none) log "nothing to resume"; exit 0 ;;
    *) fail "unknown kind $re_k" ;;
  esac
}

# --- main ------------------------------------------------------------------
[ $# -eq 2 ] || usage
CMD=$1
case $CMD in swap|rollback|resume|checkout-swap|checkout-rollback) ;; *) usage ;; esac
case $2 in /*) ;; *) refuse "the journal dir must be an absolute path" ;; esac
if [ ! -d "$2" ] || [ -L "$2" ]; then refuse "the journal dir is not a directory"; fi
J=$(cd -P "$2" && pwd -P)
HOME_GIVEN=$(read_one "$J/home")
case $HOME_GIVEN in /*) ;; *) refuse "home must be an absolute path" ;; esac
while [ "$HOME_GIVEN" != / ] && [ "${HOME_GIVEN%/}" != "$HOME_GIVEN" ]; do HOME_GIVEN=${HOME_GIVEN%/}; done
[ -d "$HOME_GIVEN" ] || refuse "home is not a directory"
H=$(cd -P "$HOME_GIVEN" && pwd -P)
[ "$H" != / ] || refuse "home cannot be /"
ID=${J##*/}
valid_component "$ID" || refuse "invalid journal id"
[ "$J" = "$H/kumi/update/$ID" ] || refuse "the journal dir must be <home>/kumi/update/<id>"
JOK=1
M=$H/mods

trap unlock EXIT
lock
rm -f "$J/error"
[ "$(loc "$M")" = D ] || refuse "mods is not a real directory"
if [ -e "$J/test-stop-after" ]; then STOP_AT=$(read_int "$J/test-stop-after" 100000); fi
if [ -e "$J/ack-timeout" ]; then TIMEOUT=$(read_int "$J/ack-timeout" 3600); fi
log "$CMD (pid $$)"
git_env
case $CMD in
  swap) cmd_swap ;;
  rollback) cmd_rollback ;;
  resume) cmd_resume ;;
  checkout-swap) cmd_checkout_swap ;;
  checkout-rollback) cmd_checkout_rollback ;;
esac
