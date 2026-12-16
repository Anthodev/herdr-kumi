#!/bin/sh
# Prints Antigravity's quota as {"usage": "<agy /usage reply>"} and exits.
#
# Reads it the way pi-antigravity-acp-provider does (`/antigravity-acp quota`):
# a short-lived agy ACP server, signed in through the provider's own token file,
# answers `/usage` without a model turn. This script reads no token.
#
# Exit: 0 = printed the reply, 127 = provider not set up (no server, no sign-in
# or no node), 1 = no reply in 30 s.
# Override the server with AGY_ACP_BIN, like the provider.

command -v node >/dev/null 2>&1 || exit 127
root="${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}/antigravity-acp-provider"
gemini="$root/gemini"
# Signed in with an API key or through native agy instead: not handled here.
[ -f "$gemini/antigravity-acp/acp_token.json" ] || exit 127

server="${AGY_ACP_BIN:-$HOME/.local/opt/agy-acp/current/agy_acp_server.par}"
[ -x "$server" ] || exit 127

mkdir -p "$root/utility-cwd" || exit 1
exec node "$(dirname "$0")/antigravity-usage.mjs" "$server" "$gemini" "$root/utility-cwd"
