import type {
  ConversationStats,
  MessageTokenRecord,
  PersistedState,
  SessionStats,
  TokenSource,
} from '../types/index.js';
import { DEFAULT_SETTINGS } from '../types/index.js';
import { resolveModelSpec } from './models.js';

export function createEmptySession(now = Date.now()): SessionStats {
  return {
    startedAt: now,
    totalTokens: 0,
    inputTokens: 0,
    outputTokens: 0,
    messageCount: 0,
    conversationIds: [],
  };
}

export function createEmptyState(now = Date.now()): PersistedState {
  return {
    version: 1,
    settings: {
      ...DEFAULT_SETTINGS,
      thresholds: { ...DEFAULT_SETTINGS.thresholds },
    },
    conversations: {},
    session: createEmptySession(now),
  };
}

export function createConversationStats(
  id: string,
  modelRaw: string | null = null,
  title = 'New conversation',
  now = Date.now()
): ConversationStats {
  const spec = resolveModelSpec(modelRaw);
  return {
    id,
    title,
    modelId: modelRaw ? spec.id : null,
    modelDisplayName: modelRaw ? spec.displayName : 'Auto / Unknown',
    totalTokens: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: null,
    cacheCreationTokens: null,
    thinkingTokens: null,
    contextTokens: 0,
    contextWindow: spec.contextWindow,
    source: 'unavailable',
    messageCount: 0,
    exchangeCount: 0,
    messages: {},
    createdAt: now,
    updatedAt: now,
    lastTurnDelta: 0,
  };
}

/**
 * Recomputes aggregate conversation metrics strictly from the deduplicated `messages` map.
 * Prevents double-counting across streaming updates, page refreshes, and snapshot syncs.
 */
export function recomputeConversation(conv: ConversationStats): ConversationStats {
  const records = Object.values(conv.messages).sort((a, b) => a.timestamp - b.timestamp);

  let inputTokens = 0;
  let outputTokens = 0;
  let cacheReadTokens: number | null = null;
  let cacheCreationTokens: number | null = null;
  let thinkingTokens: number | null = null;
  let apiCount = 0;
  let estCount = 0;
  let userCount = 0;
  let assistantCount = 0;

  for (const msg of records) {
    inputTokens += msg.inputTokens;
    outputTokens += msg.outputTokens;
    if (msg.cacheReadTokens !== null) {
      cacheReadTokens = (cacheReadTokens ?? 0) + msg.cacheReadTokens;
    }
    if (msg.cacheCreationTokens !== null) {
      cacheCreationTokens = (cacheCreationTokens ?? 0) + msg.cacheCreationTokens;
    }
    if (msg.thinkingTokens !== null) {
      thinkingTokens = (thinkingTokens ?? 0) + msg.thinkingTokens;
    }
    if (msg.source === 'api') apiCount++;
    else if (msg.source === 'estimated') estCount++;
    if (msg.role === 'user') userCount++;
    else assistantCount++;
  }

  let source: TokenSource = 'unavailable';
  if (apiCount > 0 && estCount === 0) source = 'api';
  else if (apiCount > 0 && estCount > 0) source = 'hybrid';
  else if (estCount > 0) source = 'estimated';

  const totalTokens = inputTokens + outputTokens;
  const lastMsg = records[records.length - 1];
  const lastTurnDelta = lastMsg ? lastMsg.inputTokens + lastMsg.outputTokens : 0;

  // For context window utilization, total conversation input + output is used
  // (when API reports cumulative prompt input_tokens on the latest assistant message,
  // we prefer the latest record's input_tokens + output_tokens to avoid overcounting history).
  let contextTokens = totalTokens;
  const lastApiAssistant = [...records]
    .reverse()
    .find((m) => m.role === 'assistant' && m.source === 'api' && m.inputTokens > 0);
  if (lastApiAssistant) {
    contextTokens = lastApiAssistant.inputTokens + lastApiAssistant.outputTokens;
  }

  return {
    ...conv,
    totalTokens,
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheCreationTokens,
    thinkingTokens,
    contextTokens,
    source,
    messageCount: records.length,
    exchangeCount: Math.max(userCount, assistantCount),
    lastTurnDelta,
  };
}

/**
 * Upserts a message record into a conversation, strictly preferring exact 'api' data
 * over 'estimated' data for the same message ID.
 */
export function upsertMessageRecord(
  conv: ConversationStats,
  record: MessageTokenRecord,
  now = Date.now()
): ConversationStats {
  const existing = conv.messages[record.id];
  if (existing) {
    // Never downgrade an exact API measurement to an estimate
    if (existing.source === 'api' && record.source === 'estimated') {
      return conv;
    }
    // Keep the higher/newer value during streaming updates
    const merged: MessageTokenRecord = {
      ...existing,
      ...record,
      inputTokens: Math.max(existing.inputTokens, record.inputTokens),
      outputTokens: Math.max(existing.outputTokens, record.outputTokens),
      cacheReadTokens: record.cacheReadTokens ?? existing.cacheReadTokens,
      cacheCreationTokens: record.cacheCreationTokens ?? existing.cacheCreationTokens,
      thinkingTokens: record.thinkingTokens ?? existing.thinkingTokens,
      source: record.source === 'api' || existing.source === 'api' ? 'api' : record.source,
    };
    const next: ConversationStats = {
      ...conv,
      messages: { ...conv.messages, [record.id]: merged },
      updatedAt: now,
    };
    return recomputeConversation(next);
  }

  const next: ConversationStats = {
    ...conv,
    messages: { ...conv.messages, [record.id]: record },
    updatedAt: now,
  };
  return recomputeConversation(next);
}

/**
 * Updates the active model for a conversation and recalculates its context window limit.
 */
export function updateConversationModel(
  conv: ConversationStats,
  rawModel: string,
  now = Date.now()
): ConversationStats {
  const spec = resolveModelSpec(rawModel);
  if (conv.modelId === spec.id && conv.modelDisplayName === spec.displayName) {
    return conv;
  }
  return {
    ...conv,
    modelId: spec.id,
    modelDisplayName: spec.displayName,
    contextWindow: spec.contextWindow,
    updatedAt: now,
  };
}

/**
 * Prunes conversations older than `retentionDays`.
 */
export function pruneOldConversations(
  conversations: Record<string, ConversationStats>,
  retentionDays: number,
  now = Date.now()
): Record<string, ConversationStats> {
  if (retentionDays <= 0) return conversations;
  const cutoff = now - retentionDays * 86_400_000;
  const next: Record<string, ConversationStats> = {};
  for (const [id, conv] of Object.entries(conversations)) {
    if (conv.updatedAt >= cutoff) {
      next[id] = conv;
    }
  }
  return next;
}

/**
 * Aggregates historical usage insights across stored conversations.
 */
export function computeHistoricalSummary(conversations: Record<string, ConversationStats>) {
  const list = Object.values(conversations).sort((a, b) => b.updatedAt - a.updatedAt);
  const totalTokens = list.reduce((sum, c) => sum + c.totalTokens, 0);
  const totalInput = list.reduce((sum, c) => sum + c.inputTokens, 0);
  const totalOutput = list.reduce((sum, c) => sum + c.outputTokens, 0);
  const avgPerConversation = list.length > 0 ? Math.round(totalTokens / list.length) : 0;
  const topConversations = [...list]
    .sort((a, b) => b.totalTokens - a.totalTokens)
    .slice(0, 5);

  return {
    conversationCount: list.length,
    totalTokens,
    totalInput,
    totalOutput,
    avgPerConversation,
    topConversations,
  };
}
