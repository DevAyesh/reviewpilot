#!/usr/bin/env bash
set -euo pipefail

base_url="${1:?Usage: bash scripts/check-web-font.sh http://127.0.0.1:3000}"
repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
tmp_dir="$(mktemp -d)"
trap 'rm -rf -- "$tmp_dir"' EXIT

for asset in space-grotesk-latin.woff2 OFL-Space-Grotesk.txt; do
  curl --fail --silent --show-error --retry 12 --retry-connrefused \
    --retry-delay 1 --max-time 5 "${base_url%/}/fonts/$asset" -o "$tmp_dir/$asset"
  cmp "$repo_root/apps/web/public/fonts/$asset" "$tmp_dir/$asset"
  printf 'Verified /fonts/%s\n' "$asset"
done
