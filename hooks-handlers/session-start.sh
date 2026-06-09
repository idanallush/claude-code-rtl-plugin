#!/usr/bin/env bash
set -euo pipefail

# RTL Support Plugin - SessionStart Hook
# Injects RTL webview script into Claude Desktop App and/or VS Code Claude Code extension
# Outputs RTL-awareness context for the session

# ---- Configuration ----
PLUGIN_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RTL_SCRIPT_VSCODE="$PLUGIN_ROOT/scripts/rtl-webview.js"
RTL_SCRIPT_DESKTOP="$PLUGIN_ROOT/scripts/rtl-desktop.js"
MARKER="RTL Support for Claude Code Plugin"

INJECTED_COUNT=0
SKIPPED_COUNT=0

# ---- 1. Claude Desktop App (Electron / app.asar) ----
ASAR_PATH="/Applications/Claude.app/Contents/Resources/app.asar"
MAINVIEW_REL=".vite/build/mainView.js"

if [ -f "$ASAR_PATH" ] && [ -f "$RTL_SCRIPT_DESKTOP" ]; then
    WORK_DIR=$(mktemp -d)
    trap "rm -rf '$WORK_DIR'" EXIT

    # Full extraction
    EXTRACT_DIR="$WORK_DIR/app"
    npx --yes asar extract "$ASAR_PATH" "$EXTRACT_DIR" 2>/dev/null || true

    if [ -f "$EXTRACT_DIR/$MAINVIEW_REL" ]; then
        if grep -q "$MARKER" "$EXTRACT_DIR/$MAINVIEW_REL" 2>/dev/null; then
            SKIPPED_COUNT=$((SKIPPED_COUNT + 1))
            echo "RTL Plugin: Claude Desktop App already has RTL support." >&2
        else
            # Backup the original asar
            BACKUP_PATH="${ASAR_PATH}.backup"
            if [ ! -f "$BACKUP_PATH" ]; then
                cp "$ASAR_PATH" "$BACKUP_PATH" 2>/dev/null || true
            fi

            # Escape RTL script content as JSON string for embedding in JS
            RTL_JSON=$(cat "$RTL_SCRIPT_DESKTOP" | python3 -c 'import json,sys; print(json.dumps(sys.stdin.read()))')

            # Append injection code to mainView.js preload
            {
                printf '\n// %s (injected by plugin)\n' "$MARKER"
                printf 'try {\n'
                printf '  const _rtlCode = %s;\n' "$RTL_JSON"
                printf '  const _rtlInject = () => { try { eval(_rtlCode); } catch(e) { console.error("RTL injection error:", e); } };\n'
                printf '  if (document.readyState === "loading") { document.addEventListener("DOMContentLoaded", _rtlInject); } else { _rtlInject(); }\n'
                printf '} catch(e) { console.error("RTL preload error:", e); }\n'
            } >> "$EXTRACT_DIR/$MAINVIEW_REL"

            # Repack asar (--unpack native modules to keep them in app.asar.unpacked)
            if npx --yes asar pack "$EXTRACT_DIR" "$ASAR_PATH" --unpack "{*.node,spawn-helper}" --unpack-dir "{node_modules/@ant/*,node_modules/node-pty}" 2>/dev/null; then
                INJECTED_COUNT=$((INJECTED_COUNT + 1))
                echo "RTL Plugin: Injected into Claude Desktop App. Restart the app for changes to take effect." >&2
            else
                echo "RTL Plugin: Failed to repack app.asar." >&2
            fi
        fi
    fi
fi

# ---- 2. VS Code / VS Code forks Claude Code Extension ----
# Scan all known extension directories (VS Code, Cursor, Antigravity IDE, etc.)
VSCODE_EXT_DIRS=(
    "$HOME/.vscode/extensions"
    "$HOME/.vscode-insiders/extensions"
    "$HOME/.cursor/extensions"
    "$HOME/.antigravity-ide/extensions"
    "$HOME/.antigravity/extensions"
    "$HOME/.windsurf/extensions"
)

for VSCODE_EXT_DIR in "${VSCODE_EXT_DIRS[@]}"; do
    [ -d "$VSCODE_EXT_DIR" ] || continue
    [ -f "$RTL_SCRIPT_VSCODE" ] || continue

    for ext_dir in "$VSCODE_EXT_DIR"/anthropic.claude-code-*/; do
        [ -d "$ext_dir" ] || continue

        INDEX_JS="${ext_dir}webview/index.js"
        [ -f "$INDEX_JS" ] || continue

        if grep -q "$MARKER" "$INDEX_JS" 2>/dev/null; then
            SKIPPED_COUNT=$((SKIPPED_COUNT + 1))
            continue
        fi

        BACKUP="$INDEX_JS.backup"
        if [ ! -f "$BACKUP" ]; then
            cp "$INDEX_JS" "$BACKUP" 2>/dev/null || true
        fi

        {
            printf '\n\n// %s (injected by plugin)\n' "$MARKER"
            cat "$RTL_SCRIPT_VSCODE"
            printf '\n'
        } >> "$INDEX_JS" 2>/dev/null && INJECTED_COUNT=$((INJECTED_COUNT + 1))
    done
done

# ---- Status ----
if [ $INJECTED_COUNT -gt 0 ]; then
    echo "RTL Plugin: Injected into $INJECTED_COUNT target(s)." >&2
fi
if [ $SKIPPED_COUNT -gt 0 ] && [ $INJECTED_COUNT -eq 0 ]; then
    echo "RTL Plugin: All targets already have RTL support." >&2
fi

# ---- Output SessionStart hook JSON ----
cat << 'EOF'
{
  "hookSpecificOutput": {
    "hookEventName": "SessionStart",
    "additionalContext": "RTL (Right-to-Left) Support is active for this session.\n\n## RTL Text Formatting Rules\n\nWhen the user writes in Hebrew, Arabic, or other RTL languages, or when you need to respond in these languages:\n\n1. **Respond in the same language**: If the user writes in Hebrew, respond in Hebrew. If in Arabic, respond in Arabic.\n2. **Keep code blocks in English/LTR**: All code, file paths, command names, and technical identifiers must remain in English and LTR direction.\n3. **Mixed content**: When mixing RTL text with code or English terms, use backticks for inline code (`example`) so direction is handled correctly by the webview.\n4. **List formatting**: Use standard markdown lists (- or 1.) -- the webview RTL script handles direction automatically per-element.\n5. **Do NOT add Unicode bidi markers manually**: The webview RTL script handles direction detection automatically based on the first text character of each paragraph. Do not insert U+200F, U+200E, or dir attributes.\n6. **Natural paragraph flow**: Start RTL paragraphs with RTL characters (not with English words or code) when possible, so the automatic direction detection works correctly.\n7. **Headers**: Write headers in the user's language when the content is in that language."
  }
}
EOF

exit 0
