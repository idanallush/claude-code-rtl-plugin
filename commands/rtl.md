---
description: RTL support status and management for Hebrew/Arabic text
argument-hint: "[status|inject|diagnose]"
allowed-tools: [Bash]
---

# RTL Support Command

The user invoked the /rtl command with arguments: $ARGUMENTS

## Actions

Based on the argument provided, perform ONE of the following:

### status (default - use when no argument or "status")
Check the current RTL injection status:

1. Run: `ls -d ~/.vscode/extensions/anthropic.claude-code-*/webview/index.js 2>/dev/null`
2. For each found index.js, check if it contains "RTL Support for Claude Code Plugin" using grep
3. Report which installations have RTL injected and which do not
4. Also check if backup files (index.js.backup) exist

### inject
Manually trigger RTL injection by running:
```
bash "${CLAUDE_PLUGIN_ROOT}/hooks-handlers/session-start.sh" 2>&1
```
Report the results. Remind the user to reload VS Code (Cmd+Shift+P > "Developer: Reload Window") if injection was performed.

### diagnose
Run a comprehensive diagnostic:
1. List all Claude Code extension versions found in ~/.vscode/extensions/
2. Check injection status for each version
3. Check if backup files exist
4. Verify the RTL webview script exists at `${CLAUDE_PLUGIN_ROOT}/scripts/rtl-webview.js`
5. Check if the old RTL VS Code extension (rtl-for-vs-code-agents) is also installed
6. Report any issues found

## Response Format
Always respond in the user's language. If the session has been in Hebrew, respond in Hebrew.
