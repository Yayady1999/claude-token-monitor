import type {
  ContextMetrics,
  ContextStatus,
  ConversationStats,
  WarningThresholds,
} from '../types/index.js';

export function resolveContextStatus(
  percentUsed: number | null,
  thresholds: WarningThresholds
): ContextStatus {
  if (percentUsed === null || Number.isNaN(percentUsed)) return 'unknown';
  if (percentUsed >= thresholds.red) return 'critical';
  if (percentUsed >= thresholds.orange) return 'high';
  if (percentUsed >= thresholds.yellow) return 'warning';
  return 'normal';
}

export function buildEfficiencySuggestions(
  percentUsed: number | null,
  status: ContextStatus,
  messageCount: number,
  avgTokensPerExchange: number
): string[] {
  const suggestions: string[] = [];

  if (status === 'critical') {
    suggestions.push('Context is nearly full — start a fresh conversation to avoid truncation.');
    suggestions.push('Ask Claude to summarize key decisions and paste that summary into a new chat.');
  } else if (status === 'high') {
    suggestions.push('Consider summarizing previous discussion before continuing.');
    suggestions.push('Split remaining tasks into a focused follow-up conversation.');
  } else if (status === 'warning') {
    suggestions.push('Trim unnecessary pasted code or documents to preserve remaining context.');
  }

  if (avgTokensPerExchange > 6_000 && messageCount >= 4) {
    suggestions.push('High average tokens per exchange — reference only relevant snippets.');
  }

  return suggestions;
}

export function calculateContextMetrics(
  conversation: ConversationStats | null,
  thresholds: WarningThresholds
): ContextMetrics {
  if (!conversation) {
    return {
      usedTokens: 0,
      capacityTokens: null,
      remainingTokens: null,
      percentUsed: null,
      status: 'unknown',
      avgTokensPerExchange: 0,
      avgGrowthPerMessage: 0,
      suggestions: [],
    };
  }

  const usedTokens = Math.max(0, conversation.contextTokens);
  const capacityTokens = conversation.contextWindow;
  const remainingTokens =
    capacityTokens !== null ? Math.max(0, capacityTokens - usedTokens) : null;
  const percentUsed =
    capacityTokens !== null && capacityTokens > 0
      ? Math.min(100, Number(((usedTokens / capacityTokens) * 100).toFixed(1)))
      : null;

  const status = resolveContextStatus(percentUsed, thresholds);
  const avgTokensPerExchange =
    conversation.exchangeCount > 0
      ? Math.round(conversation.totalTokens / conversation.exchangeCount)
      : 0;
  const avgGrowthPerMessage =
    conversation.messageCount > 0
      ? Math.round(usedTokens / conversation.messageCount)
      : 0;

  return {
    usedTokens,
    capacityTokens,
    remainingTokens,
    percentUsed,
    status,
    avgTokensPerExchange,
    avgGrowthPerMessage,
    suggestions: buildEfficiencySuggestions(
      percentUsed,
      status,
      conversation.messageCount,
      avgTokensPerExchange
    ),
  };
}
