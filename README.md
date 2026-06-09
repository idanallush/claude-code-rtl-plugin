# RTL Support for Claude Code

A Claude Code plugin that adds automatic Right-to-Left (RTL) text direction support for Hebrew, Arabic, Persian, and other RTL languages.

Works across **Claude Desktop App (macOS)**, **VS Code**, **Cursor**, **Windsurf**, **Antigravity IDE**, and other VS Code-based editors.

## What It Does

- **Auto-detects RTL text** in chat messages, assistant responses, and input boxes
- **Applies correct direction and alignment** per-paragraph (not per-message), so mixed Hebrew/English content renders properly
- **Keeps code blocks LTR** always. Code, terminal output, file paths, and tool calls stay left-to-right
- **Handles streaming** responses in real-time via MutationObserver
- **Input box detection** switches direction as you type based on the first character
- **Injects session context** so the AI model also formats its RTL responses correctly (paragraph flow, list formatting, headers)

## How It Works

The plugin uses two injection strategies depending on the environment:

### VS Code / Cursor / IDE Extensions

On `SessionStart`, the hook script finds all installed Claude Code extensions (`anthropic.claude-code-*`) across supported IDEs and appends the RTL webview script (`rtl-webview.js`) to the extension's `webview/index.js`. A backup of the original file is created automatically.

**Supported IDEs:**
- VS Code (`~/.vscode/extensions`)
- VS Code Insiders (`~/.vscode-insiders/extensions`)
- Cursor (`~/.cursor/extensions`)
- Windsurf (`~/.windsurf/extensions`)
- Antigravity IDE (`~/.antigravity-ide/extensions`, `~/.antigravity/extensions`)

### Claude Desktop App (macOS)

The plugin extracts the Electron `app.asar`, appends RTL injection code to the `mainView.js` preload script, and repacks the archive. This happens automatically on `SessionStart` if the injection marker isn't already present.

There's also a **CDP (Chrome DevTools Protocol) mode** for runtime injection without modifying the app bundle:

```bash
# Launch Claude Desktop with RTL (opens with debug port + injects)
/rtl launch

# Inject into an already-running Claude Desktop (must have debug port open)
/rtl inject
```

### Session Context

Beyond the visual injection, the plugin outputs a `SessionStart` hook payload that tells the AI model how to format RTL responses correctly:
- Respond in the same language the user writes in
- Keep code blocks and technical identifiers in English/LTR
- Use backticks for inline code in mixed-direction content
- Start RTL paragraphs with RTL characters for correct auto-detection
- No manual Unicode bidi markers needed

## Installation

```bash
claude plugin add github:idanallush/claude-code-rtl-plugin
```

After installation, restart Claude Code. The plugin activates automatically on every session start.

## Slash Commands

| Command | Description |
|---------|-------------|
| `/rtl` or `/rtl status` | Check RTL injection status across all environments |
| `/rtl launch` | Launch Claude Desktop with RTL support (CDP mode) |
| `/rtl inject` | Inject RTL into a running Claude Desktop instance |
| `/rtl diagnose` | Run full diagnostic across all environments |
| `/rtl setup-dock` | Guide for creating a macOS Dock shortcut that launches Claude with RTL |

## File Structure

```
.claude-plugin/
  plugin.json          # Plugin manifest

commands/
  rtl.md               # /rtl slash command definition

hooks/
  hooks.json           # SessionStart hook configuration

hooks-handlers/
  session-start.sh     # Main hook: injects RTL into IDE extensions and Desktop app
  launch-claude-rtl.sh # Launches Claude Desktop with CDP debug port for runtime injection

scripts/
  rtl-webview.js       # RTL script for VS Code/Cursor webview (class-based selectors)
  rtl-desktop.js       # RTL script for Claude Desktop (generic DOM selectors)
  rtl-cdp-inject.mjs   # CDP injector: connects via WebSocket, injects rtl-desktop.js
```

## Technical Details

### RTL Detection

Text direction is determined by scanning for Unicode characters in RTL ranges:

| Range | Script |
|-------|--------|
| U+0590 - U+05FF | Hebrew |
| U+0600 - U+06FF | Arabic |
| U+0750 - U+077F | Arabic Supplement |
| U+08A0 - U+08FF | Arabic Extended-A |
| U+0700 - U+074F | Syriac |
| U+0780 - U+07BF | Thaana (Maldivian) |

Detection is per-element: each paragraph, heading, and list item is evaluated independently based on its first meaningful text character. This means a single message can have both RTL and LTR paragraphs rendered correctly.

### Webview Script (VS Code)

Uses Claude Code-specific CSS class selectors (`userMessageContainer_`, `timelineMessage_`, `root_`) to target chat messages. Applies `direction: rtl`, `text-align: right`, and appropriate font stack. A `MutationObserver` watches for new messages and streaming content updates, processing them within 50ms.

### Desktop Script

Uses generic DOM selectors (`p`, `li`, `h1`-`h6`, `blockquote`, `[contenteditable]`) since it runs inside the claude.ai webview where class names may change. Same detection logic, same observer pattern.

### CDP Injector

A zero-dependency Node.js script that implements a minimal WebSocket client to communicate with Chrome DevTools Protocol. It:
1. Discovers CDP targets via `http://127.0.0.1:9222/json/list`
2. Finds the claude.ai page target
3. Connects via WebSocket and calls `Runtime.evaluate` to inject the RTL payload
4. Optionally calls `Page.addScriptToEvaluateOnNewDocument` for persistence across navigations

No `ws`, `puppeteer`, or other npm dependencies required.

## Requirements

- **macOS** (Desktop app injection uses `asar` and macOS-specific paths)
- **Node.js** (required for `asar` extraction and CDP injection)
- **Claude Code** CLI or VS Code extension

## Credits

Inspired by the RTL community around Claude Code:

- [shraga100/claude-desktop-rtl-patch](https://github.com/shraga100/claude-desktop-rtl-patch) - Original CSS patch for Claude Desktop on Windows
- [yechielby/claude-code-rtl](https://github.com/yechielby/claude-code-rtl) - Python script for VS Code RTL injection
- [yechielby/claude-code-rtl-extension](https://github.com/yechielby/claude-code-rtl-extension) - VS Code extension for Claude Code RTL
- [toboly/claude-desktop-rtl-patch-mac](https://github.com/toboly/claude-desktop-rtl-patch-mac) - macOS adaptation of the Desktop patch
- [AdirYad/claude-rtl-code](https://github.com/AdirYad/claude-rtl-code) - Zero-config RTL VS Code extension

## License

MIT
