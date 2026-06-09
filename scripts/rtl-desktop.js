/**
 * RTL Support for Claude Desktop App
 * Auto-detects and applies RTL direction for Hebrew, Arabic, Persian
 * Injected into mainView.js preload via webFrame.executeJavaScript()
 *
 * This script runs in the claude.ai webview context and uses generic
 * selectors that work regardless of claude.ai's specific class names.
 */
(function() {
    'use strict';

    const RTL_RANGES = [
        { start: 0x0590, end: 0x05FF }, // Hebrew
        { start: 0x0600, end: 0x06FF }, // Arabic
        { start: 0x0750, end: 0x077F }, // Arabic Supplement
        { start: 0x08A0, end: 0x08FF }, // Arabic Extended-A
        { start: 0x0700, end: 0x074F }, // Syriac
        { start: 0x0780, end: 0x07BF }  // Thaana
    ];

    function isRTLChar(char) {
        const code = char.charCodeAt(0);
        return RTL_RANGES.some(r => code >= r.start && code <= r.end);
    }

    function containsRTL(text) {
        if (!text) return false;
        for (let i = 0; i < text.length; i++) {
            if (isRTLChar(text[i])) return true;
        }
        return false;
    }

    function getFirstMeaningfulText(el) {
        if (el.tagName === 'PRE' || el.tagName === 'CODE') return '';
        for (const node of el.childNodes) {
            if (node.nodeType === Node.TEXT_NODE) {
                const t = node.textContent.trim();
                if (t) return t;
            }
        }
        for (const child of el.children) {
            if (child.tagName === 'PRE' || child.tagName === 'CODE') continue;
            const t = getFirstMeaningfulText(child);
            if (t) return t;
        }
        return '';
    }

    function applyRTLToElement(el) {
        if (el.getAttribute('data-rtl-processed') === 'true') return;
        el.style.direction = 'rtl';
        el.style.textAlign = 'right';
        el.style.unicodeBidi = 'plaintext';
        el.setAttribute('data-rtl-processed', 'true');
    }

    function ensureCodeLTR(root) {
        root.querySelectorAll('pre, code, [class*="code"], [data-language]').forEach(el => {
            el.style.direction = 'ltr';
            el.style.textAlign = 'left';
            el.style.unicodeBidi = 'embed';
        });
    }

    function processTextElements(root) {
        const targets = root.querySelectorAll('p, li, h1, h2, h3, h4, h5, h6, blockquote, td, th, dt, dd, summary, figcaption, label, span.whitespace-pre-wrap');
        targets.forEach(el => {
            // Skip elements inside code blocks
            if (el.closest('pre') || el.closest('code') || el.closest('[class*="code"]')) return;
            if (el.getAttribute('data-rtl-processed') === 'true') return;

            const text = getFirstMeaningfulText(el);
            if (containsRTL(text)) {
                applyRTLToElement(el);
            }
        });

        // Handle lists
        root.querySelectorAll('ul, ol').forEach(el => {
            if (el.closest('pre') || el.closest('code')) return;
            if (el.getAttribute('data-rtl-processed') === 'true') return;

            if (containsRTL(el.textContent)) {
                el.style.direction = 'rtl';
                el.style.textAlign = 'right';
                el.style.paddingRight = '20px';
                el.style.paddingLeft = '0';
                el.setAttribute('data-rtl-processed', 'true');
            }
        });

        ensureCodeLTR(root);
    }

    function processInputs() {
        // Find contenteditable elements (chat input)
        document.querySelectorAll('[contenteditable="true"], [role="textbox"], textarea').forEach(input => {
            const text = input.textContent || input.value || '';
            const hasRTL = containsRTL(text);
            const wasRTL = input.getAttribute('data-rtl-input') === 'true';

            if (hasRTL && !wasRTL) {
                input.style.direction = 'rtl';
                input.style.textAlign = 'right';
                input.setAttribute('data-rtl-input', 'true');
            } else if (!hasRTL && wasRTL) {
                input.style.direction = 'ltr';
                input.style.textAlign = 'left';
                input.removeAttribute('data-rtl-input');
            }

            if (!input.hasAttribute('data-rtl-listener')) {
                input.setAttribute('data-rtl-listener', 'true');
                input.addEventListener('input', function() {
                    const t = this.textContent || this.value || '';
                    if (containsRTL(t)) {
                        this.style.direction = 'rtl';
                        this.style.textAlign = 'right';
                        this.setAttribute('data-rtl-input', 'true');
                    } else {
                        this.style.direction = 'ltr';
                        this.style.textAlign = 'left';
                        this.removeAttribute('data-rtl-input');
                    }
                });
            }
        });
    }

    function processAll() {
        processTextElements(document.body);
        processInputs();
    }

    function init() {
        processAll();

        const observer = new MutationObserver((mutations) => {
            let shouldProcess = false;

            for (const mutation of mutations) {
                if (mutation.addedNodes.length > 0) {
                    shouldProcess = true;
                    // Immediately fix code blocks in new nodes
                    mutation.addedNodes.forEach(node => {
                        if (node.nodeType === 1) {
                            if (node.tagName === 'PRE' || node.tagName === 'CODE') {
                                node.style.direction = 'ltr';
                                node.style.textAlign = 'left';
                                node.style.unicodeBidi = 'embed';
                            }
                            ensureCodeLTR(node);
                        }
                    });
                }
                if (mutation.type === 'characterData') {
                    shouldProcess = true;
                }
            }

            if (shouldProcess) {
                clearTimeout(window._rtlDesktopTimeout);
                window._rtlDesktopTimeout = setTimeout(processAll, 50);
            }
        });

        observer.observe(document.body, {
            childList: true,
            subtree: true,
            characterData: true
        });

        setInterval(processInputs, 300);

        console.log('RTL Support (Claude Desktop Plugin): Initialized');
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    window.refreshRTL = function() {
        // Reset processed flags so re-processing can occur
        document.querySelectorAll('[data-rtl-processed]').forEach(el => {
            el.removeAttribute('data-rtl-processed');
        });
        processAll();
        console.log('RTL Support (Claude Desktop Plugin): Refreshed');
    };
})();
