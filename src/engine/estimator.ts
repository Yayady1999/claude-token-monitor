/**
 * Heuristic BPE-inspired token estimator for local, zero-dependency estimation.
 * Used ONLY when Claude does not expose exact token counts in its API response.
 * Always labeled as 'estimated' in the UI.
 */

const CJK_REGEX = /[\u3000-\u9fff\uac00-\ud7af\uf900-\ufaff]/g;
const CODE_HINT_REGEX = /[{}[\];:=><()]{3,}|```|^\s*(?:const|let|var|function|def|class|import|export|return)\b/m;
const URL_REGEX = /https?:\/\/\S+/g;
const NUMBER_REGEX = /\d+/g;
const PUNCT_REGEX = /[^\w\s\u3000-\u9fff\uac00-\ud7af\uf900-\ufaff]/g;

/** Approximate overhead per non-text attachment (image/file thumbnail) when exact tokens are unavailable. */
export const ATTACHMENT_OVERHEAD_TOKENS = 1_000;

/** Base per-message chat formatting overhead (role markers, separators). */
export const MESSAGE_FRAMING_TOKENS = 4;

export function estimateTokens(text: string): number {
  if (!text) return 0;

  const trimmed = text.trim();
  if (!trimmed) return 0;

  let remaining = trimmed;
  let tokens = 0;

  // CJK characters generally consume ~1.3–1.8 tokens per character
  const cjkMatches = remaining.match(CJK_REGEX);
  if (cjkMatches) {
    tokens += cjkMatches.length * 1.5;
    remaining = remaining.replace(CJK_REGEX, ' ');
  }

  // URLs tend to tokenize densely (~1 token per 2.8 chars)
  const urlMatches = remaining.match(URL_REGEX);
  if (urlMatches) {
    for (const url of urlMatches) {
      tokens += Math.ceil(url.length / 2.8);
    }
    remaining = remaining.replace(URL_REGEX, ' ');
  }

  // Long numeric sequences split into ~3-digit chunks
  const numMatches = remaining.match(NUMBER_REGEX);
  if (numMatches) {
    for (const num of numMatches) {
      tokens += Math.ceil(num.length / 3);
    }
    remaining = remaining.replace(NUMBER_REGEX, ' ');
  }

  // Punctuation / symbols
  const punctMatches = remaining.match(PUNCT_REGEX);
  if (punctMatches) {
    tokens += punctMatches.length * 0.65;
    remaining = remaining.replace(PUNCT_REGEX, ' ');
  }

  // Remaining alphanumeric words
  const isCodeLike = CODE_HINT_REGEX.test(trimmed);
  const charsPerToken = isCodeLike ? 3.4 : 4.0;
  const wordChars = remaining.replace(/\s+/g, ' ').trim().length;
  tokens += wordChars / charsPerToken;

  return Math.max(1, Math.ceil(tokens));
}

export function estimateMessageTokens(
  text: string,
  attachmentCount = 0
): number {
  const textTokens = estimateTokens(text);
  const attachmentTokens = Math.max(0, attachmentCount) * ATTACHMENT_OVERHEAD_TOKENS;
  return textTokens + attachmentTokens + (textTokens > 0 || attachmentTokens > 0 ? MESSAGE_FRAMING_TOKENS : 0);
}

/**
 * Formats token counts compactly for dashboard display (e.g., 1,240 or 12.4k).
 */
export function formatTokenCount(value: number | null | undefined, compact = true): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  const rounded = Math.max(0, Math.round(value));
  if (!compact || rounded < 1_000) {
    return rounded.toLocaleString('en-US');
  }
  if (rounded < 10_000) {
    return `${(rounded / 1_000).toFixed(1)}k`;
  }
  if (rounded < 1_000_000) {
    return `${Math.round(rounded / 1_000)}k`;
  }
  return `${(rounded / 1_000_000).toFixed(2)}M`;
}
