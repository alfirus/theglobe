#!/bin/sh
# Smoke test for the packaged macOS app: launch it, confirm the embedded
# SvelteKit server answers over loopback, then shut everything down.
# Usage: sh scripts/smoke-test.sh
set -eu

FRONTEND_DIR="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
APP_SRC="$FRONTEND_DIR/dist/mac-arm64/The Globe.app"

# Launch a COPY from an isolated temp dir, never the dist/ original: from
# dist/, Node's module resolution walks up into frontend/node_modules and
# masks any package the packaged server bundle failed to ship (the
# ERR_MODULE_NOT_FOUND 'three' 500 that only showed up in /Applications).
TMP_DIR="$(mktemp -d /tmp/globe-smoke.XXXXXX)"
cp -R "$APP_SRC" "$TMP_DIR/The Globe.app"
APP="$TMP_DIR/The Globe.app"
LOG="/tmp/globe-test.log"

rm -f "$LOG"
"$APP/Contents/MacOS/The Globe" > "$LOG" 2>&1 &
APP_PID=$!

sleep 8

echo "=== app log ==="
cat "$LOG"

echo "=== server child ==="
CHILD="$(pgrep -f 'Resources/server/index.js' | head -1 || true)"
if [ -z "$CHILD" ]; then
	echo "FAIL: server child process not running"
else
	echo "child pid: $CHILD"
	LINE="$(lsof -a -p "$CHILD" -iTCP -sTCP:LISTEN -n -P | tail -1)"
	echo "listen: $LINE"
	PORT="$(echo "$LINE" | grep -oE '127\.0\.0\.1:[0-9]+' | head -1 | sed 's/.*://')"
	echo "=== HTTP check on 127.0.0.1:$PORT ==="
	CODE="$(curl -sS --max-time 10 -o /tmp/globe-home.html -w '%{http_code}' "http://127.0.0.1:$PORT/" || echo 'curl-error')"
	echo "HTTP $CODE"
	if [ "$CODE" != "200" ]; then
		echo "FAIL: expected HTTP 200 from /, got $CODE"
		kill "$APP_PID" 2>/dev/null || true
		pkill -f 'Resources/server/index.js' 2>/dev/null || true
		rm -rf "$TMP_DIR"
		exit 1
	fi
	grep -o '<title>[^<]*</title>' /tmp/globe-home.html || echo "(no <title> in response)"
fi

echo "=== shutting down ==="
kill "$APP_PID" 2>/dev/null || true
sleep 2
kill -9 "$APP_PID" 2>/dev/null || true
pkill -f 'Resources/server/index.js' 2>/dev/null || true
rm -rf "$TMP_DIR"
echo "done"
