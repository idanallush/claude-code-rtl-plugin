#!/usr/bin/env bash
set -euo pipefail

# ============================================================
# RTL Launcher for Claude Desktop App
# Opens Claude with --remote-debugging-port and injects RTL support
#
# Usage:
#   launch-claude-rtl.sh [--port=9222] [--inject-only] [--kill-first]
#
# Options:
#   --port=N        CDP port (default: 9222)
#   --inject-only   Don't launch Claude, just inject into running instance
#   --kill-first    Kill existing Claude process before launching
# ============================================================

PLUGIN_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CDP_PORT=9222
INJECT_ONLY=false
KILL_FIRST=false
CLAUDE_APP="/Applications/Claude.app"
CLAUDE_BIN="$CLAUDE_APP/Contents/MacOS/Claude"

# Parse arguments
for arg in "$@"; do
    case "$arg" in
        --port=*) CDP_PORT="${arg#*=}" ;;
        --inject-only) INJECT_ONLY=true ;;
        --kill-first) KILL_FIRST=true ;;
    esac
done

# ---- Helper functions ----

log() {
    echo "[RTL Launcher] $*"
}

error() {
    echo "[RTL Launcher ERROR] $*" >&2
}

is_port_open() {
    local port=$1
    /usr/bin/nc -z 127.0.0.1 "$port" 2>/dev/null
}

is_claude_running() {
    pgrep -x "Claude" >/dev/null 2>&1
}

wait_for_cdp() {
    local port=$1
    local max_attempts=30
    local attempt=0

    while [ $attempt -lt $max_attempts ]; do
        if is_port_open "$port"; then
            return 0
        fi
        attempt=$((attempt + 1))
        sleep 1
    done
    return 1
}

# ---- Main flow ----

# Check if Claude app exists
if [ ! -d "$CLAUDE_APP" ]; then
    error "Claude Desktop not found at $CLAUDE_APP"
    exit 1
fi

# Check if Node.js is available
if ! command -v node >/dev/null 2>&1; then
    error "Node.js is required but not found. Install it from https://nodejs.org/"
    exit 1
fi

# Kill existing if requested
if [ "$KILL_FIRST" = true ] && is_claude_running; then
    log "Killing existing Claude process..."
    pkill -x "Claude" 2>/dev/null || true
    sleep 2
fi

# If inject-only mode, just inject
if [ "$INJECT_ONLY" = true ]; then
    if ! is_port_open "$CDP_PORT"; then
        error "CDP port $CDP_PORT is not open. Is Claude running with --remote-debugging-port=$CDP_PORT?"
        error "Hint: Run without --inject-only to launch Claude with the debug port."
        exit 1
    fi
    log "Injecting RTL into running Claude Desktop..."
    node "$PLUGIN_ROOT/scripts/rtl-cdp-inject.mjs" --port="$CDP_PORT"
    exit $?
fi

# Check if Claude is already running
if is_claude_running; then
    if is_port_open "$CDP_PORT"; then
        log "Claude Desktop already running with CDP port $CDP_PORT"
        log "Injecting RTL..."
        node "$PLUGIN_ROOT/scripts/rtl-cdp-inject.mjs" --port="$CDP_PORT"
        exit $?
    else
        log "Claude Desktop is running but without debug port."
        log "To use RTL injection, Claude needs to be restarted with the debug port."
        log ""
        log "Options:"
        log "  1. Run with --kill-first to restart Claude with debug port"
        log "  2. Close Claude manually and run this script again"
        exit 1
    fi
fi

# Launch Claude with debugging port
log "Launching Claude Desktop with CDP port $CDP_PORT..."
"$CLAUDE_BIN" --remote-debugging-port="$CDP_PORT" &
CLAUDE_PID=$!
disown $CLAUDE_PID 2>/dev/null || true

# Wait for CDP to be ready
log "Waiting for Claude to start..."
if ! wait_for_cdp "$CDP_PORT"; then
    error "Claude started but CDP port $CDP_PORT is not responding after 30 seconds."
    error "The app might not support the --remote-debugging-port flag in this version."
    exit 1
fi

# Give the app a moment to fully load the page
log "Claude started. Waiting for page to load..."
sleep 3

# Inject RTL
log "Injecting RTL support..."
node "$PLUGIN_ROOT/scripts/rtl-cdp-inject.mjs" --port="$CDP_PORT"

log ""
log "✓ Claude Desktop is running with RTL support!"
log "  CDP port: $CDP_PORT"
log "  RTL will auto-apply to new pages."
log ""
log "To inject again later: $0 --inject-only"
