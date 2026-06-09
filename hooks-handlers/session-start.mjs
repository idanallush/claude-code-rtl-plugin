#!/usr/bin/env node

/**
 * RTL Support Plugin - SessionStart Hook (Cross-Platform)
 *
 * Injects RTL webview script into Claude Code extensions across all platforms:
 * - VS Code, Cursor, Windsurf, Antigravity IDE, VS Code Insiders
 * - Claude Desktop App asar injection (macOS only)
 *
 * Outputs RTL-awareness context for the session as JSON to stdout.
 */

import { readFileSync, writeFileSync, copyFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import { homedir, platform, tmpdir } from 'node:os';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const PLUGIN_ROOT = join(__dirname, '..');

const MARKER = 'RTL Support for Claude Code Plugin';
const HOME = homedir();
const PLATFORM = platform(); // 'darwin', 'win32', 'linux'

let injectedCount = 0;
let skippedCount = 0;

function log(msg) {
  process.stderr.write(`RTL Plugin: ${msg}\n`);
}

// ──────────────────────────────────────────────────────────
// 1. Claude Desktop App (macOS only — asar injection)
// ──────────────────────────────────────────────────────────

function injectDesktopMac() {
  const asarPath = '/Applications/Claude.app/Contents/Resources/app.asar';
  const rtlScript = join(PLUGIN_ROOT, 'scripts', 'rtl-desktop.js');
  const mainViewRel = '.vite/build/mainView.js';

  if (!existsSync(asarPath) || !existsSync(rtlScript)) return;

  let workDir;
  try {
    workDir = join(tmpdir(), `claude-rtl-asar-${Date.now()}`);
    execSync(`mkdir -p "${workDir}"`, { stdio: 'pipe' });

    const extractDir = join(workDir, 'app');
    try {
      execSync(`npx --yes @electron/asar extract "${asarPath}" "${extractDir}"`, {
        stdio: 'pipe',
        timeout: 60000,
      });
    } catch {
      // Try legacy asar package
      try {
        execSync(`npx --yes asar extract "${asarPath}" "${extractDir}"`, {
          stdio: 'pipe',
          timeout: 60000,
        });
      } catch {
        log('Failed to extract app.asar');
        return;
      }
    }

    const mainViewPath = join(extractDir, mainViewRel);
    if (!existsSync(mainViewPath)) return;

    const content = readFileSync(mainViewPath, 'utf8');
    if (content.includes(MARKER)) {
      skippedCount++;
      log('Claude Desktop App already has RTL support.');
      return;
    }

    // Backup original asar
    const backupPath = `${asarPath}.backup`;
    if (!existsSync(backupPath)) {
      try { copyFileSync(asarPath, backupPath); } catch { /* ok */ }
    }

    // Read RTL script and embed as JSON string
    const rtlCode = readFileSync(rtlScript, 'utf8');
    const rtlJson = JSON.stringify(rtlCode);

    const injection = [
      '',
      `// ${MARKER} (injected by plugin)`,
      'try {',
      `  const _rtlCode = ${rtlJson};`,
      '  const _rtlInject = () => { try { eval(_rtlCode); } catch(e) { console.error("RTL injection error:", e); } };',
      '  if (document.readyState === "loading") { document.addEventListener("DOMContentLoaded", _rtlInject); } else { _rtlInject(); }',
      '} catch(e) { console.error("RTL preload error:", e); }',
      '',
    ].join('\n');

    writeFileSync(mainViewPath, content + injection, 'utf8');

    // Repack asar
    try {
      execSync(
        `npx --yes @electron/asar pack "${extractDir}" "${asarPath}" --unpack "{*.node,spawn-helper}" --unpack-dir "{node_modules/@ant/*,node_modules/node-pty}"`,
        { stdio: 'pipe', timeout: 60000 }
      );
      injectedCount++;
      log('Injected into Claude Desktop App. Restart the app for changes to take effect.');
    } catch {
      try {
        execSync(
          `npx --yes asar pack "${extractDir}" "${asarPath}" --unpack "{*.node,spawn-helper}" --unpack-dir "{node_modules/@ant/*,node_modules/node-pty}"`,
          { stdio: 'pipe', timeout: 60000 }
        );
        injectedCount++;
        log('Injected into Claude Desktop App. Restart the app for changes to take effect.');
      } catch {
        log('Failed to repack app.asar.');
      }
    }
  } finally {
    if (workDir) {
      try { execSync(`rm -rf "${workDir}"`, { stdio: 'pipe' }); } catch { /* ok */ }
    }
  }
}

// ──────────────────────────────────────────────────────────
// 2. VS Code / IDE Extensions (cross-platform)
// ──────────────────────────────────────────────────────────

function getExtensionDirs() {
  const dirs = [];

  if (PLATFORM === 'win32') {
    // Windows: extensions are under %USERPROFILE%\.vscode\extensions etc.
    const bases = [
      join(HOME, '.vscode', 'extensions'),
      join(HOME, '.vscode-insiders', 'extensions'),
      join(HOME, '.cursor', 'extensions'),
      join(HOME, '.windsurf', 'extensions'),
      join(HOME, '.antigravity-ide', 'extensions'),
      join(HOME, '.antigravity', 'extensions'),
    ];
    dirs.push(...bases);
  } else {
    // macOS and Linux
    const bases = [
      join(HOME, '.vscode', 'extensions'),
      join(HOME, '.vscode-insiders', 'extensions'),
      join(HOME, '.cursor', 'extensions'),
      join(HOME, '.windsurf', 'extensions'),
      join(HOME, '.antigravity-ide', 'extensions'),
      join(HOME, '.antigravity', 'extensions'),
    ];
    dirs.push(...bases);
  }

  return dirs.filter(d => existsSync(d));
}

function injectVSCodeExtensions() {
  const rtlScript = join(PLUGIN_ROOT, 'scripts', 'rtl-webview.js');
  if (!existsSync(rtlScript)) return;

  const rtlContent = readFileSync(rtlScript, 'utf8');
  const extensionDirs = getExtensionDirs();

  for (const extDir of extensionDirs) {
    let entries;
    try {
      entries = readdirSync(extDir);
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (!entry.startsWith('anthropic.claude-code-')) continue;

      const fullPath = join(extDir, entry);
      try {
        if (!statSync(fullPath).isDirectory()) continue;
      } catch {
        continue;
      }

      const indexJs = join(fullPath, 'webview', 'index.js');
      if (!existsSync(indexJs)) continue;

      const content = readFileSync(indexJs, 'utf8');
      if (content.includes(MARKER)) {
        skippedCount++;
        continue;
      }

      // Backup
      const backup = `${indexJs}.backup`;
      if (!existsSync(backup)) {
        try { copyFileSync(indexJs, backup); } catch { /* ok */ }
      }

      // Inject
      const injection = `\n\n// ${MARKER} (injected by plugin)\n${rtlContent}\n`;
      writeFileSync(indexJs, content + injection, 'utf8');
      injectedCount++;
    }
  }
}

// ──────────────────────────────────────────────────────────
// 3. Main
// ──────────────────────────────────────────────────────────

try {
  // Desktop injection (macOS only)
  if (PLATFORM === 'darwin') {
    injectDesktopMac();
  }

  // VS Code extensions (all platforms)
  injectVSCodeExtensions();

  // Status
  if (injectedCount > 0) {
    log(`Injected into ${injectedCount} target(s).`);
  }
  if (skippedCount > 0 && injectedCount === 0) {
    log('All targets already have RTL support.');
  }
} catch (err) {
  log(`Error: ${err.message}`);
}

// ──────────────────────────────────────────────────────────
// 4. Output SessionStart hook JSON (always, even on error)
// ──────────────────────────────────────────────────────────

const context = {
  hookSpecificOutput: {
    hookEventName: 'SessionStart',
    additionalContext: `RTL (Right-to-Left) Support is active for this session.

## RTL Text Formatting Rules

When the user writes in Hebrew, Arabic, or other RTL languages, or when you need to respond in these languages:

1. **Respond in the same language**: If the user writes in Hebrew, respond in Hebrew. If in Arabic, respond in Arabic.
2. **Keep code blocks in English/LTR**: All code, file paths, command names, and technical identifiers must remain in English and LTR direction.
3. **Mixed content**: When mixing RTL text with code or English terms, use backticks for inline code (\`example\`) so direction is handled correctly by the webview.
4. **List formatting**: Use standard markdown lists (- or 1.) -- the webview RTL script handles direction automatically per-element.
5. **Do NOT add Unicode bidi markers manually**: The webview RTL script handles direction detection automatically based on the first text character of each paragraph. Do not insert U+200F, U+200E, or dir attributes.
6. **Natural paragraph flow**: Start RTL paragraphs with RTL characters (not with English words or code) when possible, so the automatic direction detection works correctly.
7. **Headers**: Write headers in the user's language when the content is in that language.`,
  },
};

process.stdout.write(JSON.stringify(context));
