#!/bin/zsh
set -eu
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
runner="$(command -v node || true)"
if [[ -z "$runner" ]]; then runner="/Applications/ChatGPT.app/Contents/Resources/node"; fi
export CHROMIUM_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
export INSTRUMENT_REVIEW_DIR="$PWD/review/$(date +%Y%m%d-%H%M%S)"
mkdir -p "$INSTRUMENT_REVIEW_DIR"
echo "Saving local screenshots in $INSTRUMENT_REVIEW_DIR"
"$runner" node_modules/playwright/cli.js test tests/instrument-review.spec.mjs --workers=1 --output="$INSTRUMENT_REVIEW_DIR/results" --reporter=list
