/**
 * Origin of a token measurement.
 * - 'api': Exact count observed from Claude's network/API response.
 * - 'estimated': Computed locally via heuristic tokenizer from text lengths.
 * - 'hybrid': Mix of exact API counts and estimated counts for some turns.
 * - 'unavailable': No data observed yet.
 */
export type TokenSource = 'api' | 'estimated' | 'hybrid' | 'unavailable';

export type ContextStatus = 'normal' | 'warning' | 'high' | 'critical' | 'unknown';

export type ThemePreference = 'auto' | 'light' | 'dark';

export interface ModelSpec {
  id: string;
  displayName: string;
  contextWindow: number;
  maxOutputTokens: number;
  /** True if context window is dynamically confirmed or well-known for this model family. */
  isKnown: boolean;
}

export interface MessageTokenRecord {
  id: string;
  role: 'user' | 'assistant';
  inputTokens: number;
  outputTokens: number;
  /** Exposed only if returned by Claude's API. Never fabricated. */
  cacheReadTokens: number | null;
  cacheCreationTokens: number | null;
  thinkingTokens: number | null;
  source: TokenSource;
  timestamp: number;
  hasAttachments?: boolean;
  attachmentCount?: number;
}

export interface ConversationStats {
  id: string;
  title: string;
  modelId: string | null;
  modelDisplayName: string;
  /** Cumulative tokens across all recorded messages in this conversation (input + output). */
  totalTokens: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number | null;
  cacheCreationTokens: number | null;
  thinkingTokens: number | null;
  /** Estimated/measured tokens currently occupying the active context window. */
  contextTokens: number;
  contextWindow: number | null;
  source: TokenSource;
  messageCount: number;
  exchangeCount: number;
  /** Token records keyed by message ID for strict deduplication. */
  messages: Record<string, MessageTokenRecord>;
  createdAt: number;
  updatedAt: number;
  lastTurnDelta: number;
}

export interface SessionStats {
  startedAt: number;
  totalTokens: number;
  inputTokens: number;
  outputTokens: number;
  messageCount: number;
  conversationIds: string[];
}

export interface WarningThresholds {
  yellow: number; // default 70
  orange: number; // default 85
  red: number;    // default 95
}

export interface ExtensionSettings {
  visible: boolean;
  defaultExpanded: boolean;
  showSourceLabels: boolean;
  theme: ThemePreference;
  thresholds: WarningThresholds;
  retentionDays: number;
  showBadge: boolean;
}

export interface ContextMetrics {
  usedTokens: number;
  capacityTokens: number | null;
  remainingTokens: number | null;
  percentUsed: number | null;
  status: ContextStatus;
  avgTokensPerExchange: number;
  avgGrowthPerMessage: number;
  suggestions: string[];
}

export interface PersistedState {
  version: number;
  settings: ExtensionSettings;
  conversations: Record<string, ConversationStats>;
  session: SessionStats;
}

/**
 * Minimal, privacy-safe message emitted from the MAIN-world interceptor
 * to the ISOLATED-world content script. Never includes raw message text.
 */
export type InterceptorEvent =
  | {
      channel: 'CTM_INTERCEPTOR_V1';
      type: 'MODEL_DETECTED';
      conversationId: string | null;
      model: string;
      timestamp: number;
    }
  | {
      channel: 'CTM_INTERCEPTOR_V1';
      type: 'USAGE_OBSERVED';
      conversationId: string;
      messageId: string;
      role: 'user' | 'assistant';
      inputTokens: number | null;
      outputTokens: number | null;
      cacheReadTokens: number | null;
      cacheCreationTokens: number | null;
      thinkingTokens: number | null;
      estimatedTextTokens: number;
      model: string | null;
      timestamp: number;
    }
  | {
      channel: 'CTM_INTERCEPTOR_V1';
      type: 'CONVERSATION_SNAPSHOT';
      conversationId: string;
      title: string;
      model: string | null;
      messages: Array<{
        id: string;
        role: 'user' | 'assistant';
        inputTokens: number | null;
        outputTokens: number | null;
        cacheReadTokens: number | null;
        cacheCreationTokens: number | null;
        thinkingTokens: number | null;
        estimatedTextTokens: number;
        hasAttachments: boolean;
        attachmentCount: number;
        timestamp: number;
      }>;
      timestamp: number;
    };

export const DEFAULT_SETTINGS: ExtensionSettings = {
  visible: true,
  defaultExpanded: false,
  showSourceLabels: true,
  theme: 'auto',
  thresholds: {
    yellow: 70,
    orange: 85,
    red: 95,
  },
  retentionDays: 30,
  showBadge: true,
};

export const STORAGE_KEY = 'ctm_state_v1';
export const INTERCEPTOR_CHANNEL = 'CTM_INTERCEPTOR_V1';
