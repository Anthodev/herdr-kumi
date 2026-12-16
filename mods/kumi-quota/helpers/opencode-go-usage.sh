#!/bin/sh
# Prints OpenCode Go's usage meters, then {"http": <code>} on its own line, and exits.
#
# Go has no CLI that reports usage: this asks GET /inference/go/v1/usage with the
# Go API key, which needs reading it. The key stays in this script; it reaches curl
# on stdin, never in argv. Sources, first found: OpenCode's auth.json, then Pi's.
#
# Exit: 0 = got an HTTP reply, 127 = no Go key (or no curl/jq), 1 = no reply in 15 s.
# Override the URL with HERDR_USAGE_OPENCODE_GO_URL.

command -v curl >/dev/null 2>&1 || exit 127
command -v jq >/dev/null 2>&1 || exit 127

key=""
for f in "${XDG_DATA_HOME:-$HOME/.local/share}/opencode/auth.json" "${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}/auth.json"; do
  [ -r "$f" ] || continue
  key=$(jq -r '.["opencode-go"].key // empty' "$f" 2>/dev/null)
  [ -n "$key" ] && break
done
[ -n "$key" ] || exit 127

printf 'Authorization: Bearer %s\n' "$key" |
  curl -sS -m 15 -H @- -w '\n{"http":%{http_code}}\n' \
    "${HERDR_USAGE_OPENCODE_GO_URL:-https://opencode.ai/inference/go/v1/usage}" 2>/dev/null || exit 1
