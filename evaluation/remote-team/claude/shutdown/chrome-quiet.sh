#!/bin/sh
# Chrome's detached crash handler inherits stderr. Playwright waits for that pipe to close, so do not hand it over.
exec "${CHROME_BIN:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}" "$@" 2>"${CHROME_STDERR:-/dev/null}"
