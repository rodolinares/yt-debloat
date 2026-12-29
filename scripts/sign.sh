#!/usr/bin/env bash
# Signs extension/ through addons.mozilla.org as an unlisted add-on.
# Run it in your own terminal. The credentials stay outside the repository:
#   ~/.config/yt-debloat/amo.env   (permissions 600)
#     WEB_EXT_API_KEY=...
#     WEB_EXT_API_SECRET=...
# Every signed upload needs a new version number in extension/manifest.json.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
credentials="$HOME/.config/yt-debloat/amo.env"

fail() { echo "sign.sh: $1" >&2; exit 1; }

[[ -f "$credentials" ]] || fail "missing $credentials"
[[ "$(stat -c %a "$credentials")" == 600 ]] || fail "run: chmod 600 $credentials"

# Read as text, never executed. The values go to web-ext through the environment, not its arguments.
while IFS='=' read -r name value || [[ -n "$name" ]]; do
  value="${value%$'\r'}"
  case "$name" in
    WEB_EXT_API_KEY) export WEB_EXT_API_KEY="$value" ;;
    WEB_EXT_API_SECRET) export WEB_EXT_API_SECRET="$value" ;;
  esac
done < "$credentials"
[[ -n "${WEB_EXT_API_KEY:-}" ]] || fail "WEB_EXT_API_KEY is not set in the credentials file"
[[ -n "${WEB_EXT_API_SECRET:-}" ]] || fail "WEB_EXT_API_SECRET is not set in the credentials file"

cd "$root"
npx --no-install web-ext sign --channel=unlisted --source-dir extension --artifacts-dir web-ext-artifacts
ls -l web-ext-artifacts/*.xpi
