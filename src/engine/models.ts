import type { ModelSpec } from '../types/index.js';

/**
 * Known Claude model specifications.
 * Context window values are used only when Claude's API does not dynamically report a limit.
 * Unknown models explicitly return isKnown: false so the UI labels capacity accurately.
 */
const MODEL_PATTERNS: Array<{ pattern: RegExp; spec: ModelSpec }> = [
  {
    pattern: /claude[-_\s]*(?:opus[-_\s]*4|4[-_\s]*opus)/i,
    spec: {
      id: 'claude-opus-4',
      displayName: 'Claude Opus 4',
      contextWindow: 200_000,
      maxOutputTokens: 32_000,
      isKnown: true,
    },
  },
  {
    pattern: /claude[-_\s]*(?:sonnet[-_\s]*4|4[-_\s]*sonnet)/i,
    spec: {
      id: 'claude-sonnet-4',
      displayName: 'Claude Sonnet 4',
      contextWindow: 200_000,
      maxOutputTokens: 64_000,
      isKnown: true,
    },
  },
  {
    pattern: /claude[-_\s]*3[._\-\s]*7[-_\s]*sonnet/i,
    spec: {
      id: 'claude-3-7-sonnet',
      displayName: 'Claude 3.7 Sonnet',
      contextWindow: 200_000,
      maxOutputTokens: 64_000,
      isKnown: true,
    },
  },
  {
    pattern: /claude[-_\s]*3[._\-\s]*5[-_\s]*sonnet/i,
    spec: {
      id: 'claude-3-5-sonnet',
      displayName: 'Claude 3.5 Sonnet',
      contextWindow: 200_000,
      maxOutputTokens: 8_192,
      isKnown: true,
    },
  },
  {
    pattern: /claude[-_\s]*3[._\-\s]*5[-_\s]*haiku/i,
    spec: {
      id: 'claude-3-5-haiku',
      displayName: 'Claude 3.5 Haiku',
      contextWindow: 200_000,
      maxOutputTokens: 8_192,
      isKnown: true,
    },
  },
  {
    pattern: /claude[-_\s]*3[-_\s]*opus/i,
    spec: {
      id: 'claude-3-opus',
      displayName: 'Claude 3 Opus',
      contextWindow: 200_000,
      maxOutputTokens: 4_096,
      isKnown: true,
    },
  },
  {
    pattern: /claude[-_\s]*3[-_\s]*sonnet/i,
    spec: {
      id: 'claude-3-sonnet',
      displayName: 'Claude 3 Sonnet',
      contextWindow: 200_000,
      maxOutputTokens: 4_096,
      isKnown: true,
    },
  },
  {
    pattern: /claude[-_\s]*3[-_\s]*haiku/i,
    spec: {
      id: 'claude-3-haiku',
      displayName: 'Claude 3 Haiku',
      contextWindow: 200_000,
      maxOutputTokens: 4_096,
      isKnown: true,
    },
  },
  {
    pattern: /\bopus\b/i,
    spec: {
      id: 'claude-opus',
      displayName: 'Claude Opus',
      contextWindow: 200_000,
      maxOutputTokens: 32_000,
      isKnown: true,
    },
  },
  {
    pattern: /\bsonnet\b/i,
    spec: {
      id: 'claude-sonnet',
      displayName: 'Claude Sonnet',
      contextWindow: 200_000,
      maxOutputTokens: 16_384,
      isKnown: true,
    },
  },
  {
    pattern: /\bhaiku\b/i,
    spec: {
      id: 'claude-haiku',
      displayName: 'Claude Haiku',
      contextWindow: 200_000,
      maxOutputTokens: 8_192,
      isKnown: true,
    },
  },
];

export const UNKNOWN_MODEL_SPEC: ModelSpec = {
  id: 'unknown',
  displayName: 'Unknown model',
  contextWindow: 200_000,
  maxOutputTokens: 8_192,
  isKnown: false,
};

/**
 * Resolves a raw model identifier or UI label into a ModelSpec.
 * Never fabricates a specific version if unrecognized.
 */
export function resolveModelSpec(rawModel: string | null | undefined): ModelSpec {
  if (!rawModel || !rawModel.trim()) return UNKNOWN_MODEL_SPEC;
  const cleaned = rawModel.trim();
  for (const entry of MODEL_PATTERNS) {
    if (entry.pattern.test(cleaned)) {
      return entry.spec;
    }
  }
  return {
    id: cleaned.toLowerCase().replace(/\s+/g, '-'),
    displayName: cleaned.length > 28 ? `${cleaned.slice(0, 25)}…` : cleaned,
    contextWindow: 200_000,
    maxOutputTokens: 8_192,
    isKnown: false,
  };
}
