#!/usr/bin/env bash
set -euo pipefail

# This script downloads a page and then extracts engine.min.js URL from it
echo "Extracting engine.min.js URL from page: $1..." > /dev/stderr
curl -sSfo- -L --max-redirs 3 "$1" | grep -oP "https://[^'\"]+/engine\.min\.js[^'\"]*"
