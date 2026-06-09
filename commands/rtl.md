---
description: RTL support status and management for Hebrew/Arabic text
argument-hint: "[status|launch|inject|diagnose|setup-dock]"
allowed-tools: [Bash]
---

# RTL Support Command

The user invoked the /rtl command with arguments: $ARGUMENTS

## Platform Detection

First, detect the current platform:
- Run: `node -e "console.log(process.platform)"` to get `darwin`, `win32`, or `linux`
- Adapt all paths and commands accordingly:
  - **macOS**: `~/.vscode/extensions/`, `/Applications/Claude.app/`
  - **Windows**: `%USERPROFILE%\.vscode\extensions\`, Claude Desktop via MSIX
  - **Linux**: `~/.vscode/extensions/`

## Actions

Based on the argument provided, perform ONE of the following:

### status (default - use when no argument or "status")
Check the current RTL injection status for ALL environments:

**VS Code / Cursor / IDE Extensions (all platforms):**
1. Search for Claude Code extensions in the relevant directories for the current OS:
   - `~/.vscode/extensions/anthropic.claude-code-*/webview/index.js`
   - `~/.cursor/extensions/anthropic.claude-code-*/webview/index.js`
   - `~/.windsurf/extensions/anthropic.claude-code-*/webview/index.js`
   - (On Windows, use `%USERPROFILE%` instead of `~`)
2. For each found index.js, check if it contains "RTL Support for Claude Code Plugin" using grep (or findstr on Windows)
3. Report which installations have RTL injected and which do not
4. Also check if backup files (index.js.backup) exist

**Claude Desktop App (macOS only):**
1. Check if Claude Desktop is running: `pgrep -x "Claude"`
2. Check if CDP port 9222 is open: `/usr/bin/nc -z 127.0.0.1 9222`
3. Report the status:
   - Running with CDP port: RTL injection possible
   - Running without CDP port: needs `/rtl launch`
   - Not running: suggest `/rtl launch` to start with RTL

### launch (macOS only)
Launch Claude Desktop with RTL support:
```bash
bash "${CLAUDE_PLUGIN_ROOT}/hooks-handlers/launch-claude-rtl.sh"
```
Report the results. If Claude is already running without the debug port, inform the user they need to close it first or use `--kill-first`.

If on Windows or Linux, inform the user this command is only available on macOS.

### inject
Manually trigger RTL injection by running:
```
node "${CLAUDE_PLUGIN_ROOT}/hooks-handlers/session-start.mjs" 2>&1
```
Report the results. Remind the user to reload their IDE:
- VS Code/Cursor: Cmd+Shift+P (or Ctrl+Shift+P) > "Developer: Reload Window"

### diagnose
Run a comprehensive diagnostic:

**VS Code / IDE Extensions (all platforms):**
1. List all Claude Code extension versions found across all IDE extension directories
2. Check injection status for each version
3. Check if backup files exist
4. Verify the RTL webview script exists at `${CLAUDE_PLUGIN_ROOT}/scripts/rtl-webview.js`

**Claude Desktop App (macOS only):**
1. Check if `/Applications/Claude.app` exists
2. Check if Claude is running and with which flags
3. Check if CDP port 9222 is responsive
4. Try to list CDP targets: `curl -s http://127.0.0.1:9222/json/list 2>/dev/null | head -20`
5. Verify scripts exist:
   - `${CLAUDE_PLUGIN_ROOT}/scripts/rtl-desktop.js`
   - `${CLAUDE_PLUGIN_ROOT}/scripts/rtl-cdp-inject.mjs`
6. Check if Node.js is available

**General:**
1. Report the current platform (macOS/Windows/Linux)
2. Check if the old RTL VS Code extension (rtl-for-vs-code-agents) is also installed
3. Report any issues found

### setup-dock (macOS only)
Guide the user through creating a macOS Automator app for launching Claude with RTL from the Dock:

1. Instruct to open Automator (Applications > Automator)
2. Choose "Application" as document type
3. Add "Run Shell Script" action
4. Set the script content to:
```bash
"$HOME/.claude/plugins/cache/local-desktop-app-uploads/rtl-support/1.0.0/hooks-handlers/launch-claude-rtl.sh" --kill-first 2>&1 | logger -t "Claude RTL"
```
5. Save as "Claude RTL" in Applications folder
6. Optionally set a custom icon (right-click > Get Info > drag Claude icon onto the icon in the info window)
7. Drag to Dock

Provide these instructions step by step.

If on Windows or Linux, inform the user this command is only available on macOS.

## Response Format
Always respond in the user's language. If the session has been in Hebrew, respond in Hebrew.
