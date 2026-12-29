/**
 * Resilient DOM adapter for claude.ai.
 * Uses multiple fallback selectors to locate the chat input bar,
 * detect the active conversation ID, model label, and theme without coupling
 * tightly to obfuscated Tailwind class names.
 */

import { estimateMessageTokens } from '../engine/estimator.js';

export interface DomMessageSnapshot {
  id: string;
  role: 'user' | 'assistant';
  estimatedTokens: number;
  hasAttachments: boolean;
}

const CHAT_ID_URL_RE = /\/chat\/([a-f0-9-]{8,})/i;

export function getConversationIdFromUrl(url = window.location.href): string | null {
  const match = url.match(CHAT_ID_URL_RE);
  return match ? match[1] : null;
}

export function getConversationTitleFromDom(): string {
  const raw = document.title.replace(/\s*[-–|]\s*Claude\s*$/i, '').trim();
  return raw && raw.toLowerCase() !== 'claude' ? raw : 'Conversation';
}

/**
 * Locates the container element immediately wrapping the chat input box
 * so we can mount our Shadow DOM dashboard right above it without interfering
 * with typing, sending, or attachments.
 */
export function findInputBarAnchor(): HTMLElement | null {
  const candidates: Array<() => HTMLElement | null> = [
    () => {
      const editor = document.querySelector<HTMLElement>(
        '[contenteditable="true"].ProseMirror, div[contenteditable="true"][role="textbox"], textarea[placeholder*="Claude" i], textarea[placeholder*="reply" i]'
      );
      if (!editor) return null;
      // Walk up to the rounded composer form / fieldset container
      return (
        editor.closest('fieldset') ??
        editor.closest('form') ??
        editor.parentElement?.parentElement?.parentElement ??
        null
      );
    },
    () => document.querySelector<HTMLElement>('fieldset'),
    () => document.querySelector<HTMLElement>('main form'),
  ];

  for (const get of candidates) {
    const el = get();
    if (el && el.parentElement) {
      return el;
    }
  }
  return null;
}

/**
 * Attempts to read the currently selected Claude model from the composer toolbar.
 */
export function detectModelFromDom(): string | null {
  const selector = document.querySelector<HTMLElement>(
    '[data-testid="model-selector-dropdown"], button[aria-label*="model" i]'
  );
  if (selector?.textContent?.trim()) {
    return selector.textContent.trim();
  }

  // Fallback: look for buttons near the composer containing known model family names
  const anchor = findInputBarAnchor();
  if (anchor) {
    const buttons = anchor.querySelectorAll('button');
    for (const btn of buttons) {
      const txt = btn.textContent?.trim() ?? '';
      if (/\b(?:claude|opus|sonnet|haiku)\b/i.test(txt) && txt.length < 40) {
        return txt;
      }
    }
  }
  return null;
}

/**
 * Detects whether Claude is currently rendered in dark mode.
 */
export function detectDarkMode(): boolean {
  const html = document.documentElement;
  if (html.classList.contains('dark') || html.dataset.theme === 'dark' || html.dataset.mode === 'dark') {
    return true;
  }
  if (html.classList.contains('light') || html.dataset.theme === 'light' || html.dataset.mode === 'light') {
    return false;
  }
  const bg = window.getComputedStyle(document.body).backgroundColor;
  const rgb = bg.match(/\d+/g);
  if (rgb && rgb.length >= 3) {
    const luminance = (0.299 * +rgb[0] + 0.587 * +rgb[1] + 0.114 * +rgb[2]) / 255;
    return luminance < 0.5;
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true;
}

/**
 * Fallback DOM scan used when API interception hasn't observed message counts yet
 * (for example, right after a fresh page load before a new API call).
 */
export function scanDomMessages(conversationId: string): DomMessageSnapshot[] {
  const results: DomMessageSnapshot[] = [];

  const userNodes = document.querySelectorAll<HTMLElement>('[data-testid="user-message"]');
  const assistantNodes = document.querySelectorAll<HTMLElement>(
    '.font-claude-message, [data-testid="assistant-message"]'
  );

  // If Claude's test IDs are present, preserve DOM order
  if (userNodes.length > 0 || assistantNodes.length > 0) {
    const all = Array.from(
      document.querySelectorAll<HTMLElement>(
        '[data-testid="user-message"], .font-claude-message, [data-testid="assistant-message"]'
      )
    );
    all.forEach((el, idx) => {
      const isUser = el.matches('[data-testid="user-message"]');
      const text = el.innerText || el.textContent || '';
      const imgCount = el.querySelectorAll('img').length;
      results.push({
        id: `dom-${conversationId}-${idx}-${isUser ? 'u' : 'a'}`,
        role: isUser ? 'user' : 'assistant',
        estimatedTokens: estimateMessageTokens(text, imgCount),
        hasAttachments: imgCount > 0,
      });
    });
  }

  return results;
}
