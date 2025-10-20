#!/usr/bin/env bash
set -euo pipefail

PAGE_URL="${1}"
#TODO: Extract VENTURE_AND_LANG from page content
VENTURE_AND_LANG="asposecloud-en"

# Go to project root
pushd "$(dirname "$0")"

ENGINE_JS_URL=$(./scripts/extract-engine-js.bash "$PAGE_URL")

if [[ -z "$ENGINE_JS_URL" ]]; then
    echo "No engine.min.js URL found on the page: $PAGE_URL" > /dev/stderr
    exit 1
fi

echo "Collecting and checking URLs from $ENGINE_JS_URL with $VENTURE_AND_LANG..." > /dev/stderr
node bin/collect-urls.js --venture-and-lang "$VENTURE_AND_LANG" "$ENGINE_JS_URL" | python src/check-urls.py

popd >/dev/null
