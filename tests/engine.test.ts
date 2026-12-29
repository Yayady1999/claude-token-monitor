import { describe, expect, it } from 'vitest';
import { calculateContextMetrics, resolveContextStatus } from '../src/engine/context.js';
import {
  estimateMessageTokens,
  estimateTokens,
  formatTokenCount,
} from '../src/engine/estimator.js';
import { resolveModelSpec } from '../src/engine/models.js';
import {
  computeHistoricalSummary,
  createConversationStats,
  pruneOldConversations,
  updateConversationModel,
  upsertMessageRecord,
} from '../src/engine/tracker.js';
import { DEFAULT_SETTINGS } from '../src/types/index.js';

describe('estimator', () => {
  it('returns 0 for empty text', () => {
    expect(estimateTokens('')).toBe(0);
    expect(estimateTokens('   ')).toBe(0);
  });

  it('estimates English prose and code reasonably', () => {
    const prose = estimateTokens('Hello world, this is a simple test sentence.');
    expect(prose).toBeGreaterThan(5);
    expect(prose).toBeLessThan(20);

    const code = estimateTokens('const sum = (a: number, b: number) => { return a + b; };');
    expect(code).toBeGreaterThan(prose);
  });

  it('adds attachment overhead when estimating messages', () => {
    const base = estimateMessageTokens('Look at this', 0);
    const withImg = estimateMessageTokens('Look at this', 2);
    expect(withImg - base).toBe(2000);
  });

  it('formats token counts compactly', () => {
    expect(formatTokenCount(0)).toBe('0');
    expect(formatTokenCount(950)).toBe('950');
    expect(formatTokenCount(1240)).toBe('1.2k');
    expect(formatTokenCount(145000)).toBe('145k');
    expect(formatTokenCount(null)).toBe('—');
  });
});

describe('models', () => {
  it('resolves known Claude models', () => {
    expect(resolveModelSpec('claude-3-5-sonnet-20241022').displayName).toBe('Claude 3.5 Sonnet');
    expect(resolveModelSpec('Claude Opus 4').isKnown).toBe(true);
  });

  it('marks unknown models honestly', () => {
    const spec = resolveModelSpec('custom-future-model-x');
    expect(spec.isKnown).toBe(false);
  });
});

describe('tracker', () => {
  it('deduplicates repeated updates and never downgrades API to estimated', () => {
    let conv = createConversationStats('c1', 'claude-3-5-sonnet', 'Test');
    conv = upsertMessageRecord(conv, {
      id: 'm1',
      role: 'assistant',
      inputTokens: 1000,
      outputTokens: 250,
      cacheReadTokens: 100,
      cacheCreationTokens: null,
      thinkingTokens: null,
      source: 'api',
      timestamp: 1000,
    });
    // Re-upserting an estimate for the same ID must NOT overwrite exact API data
    conv = upsertMessageRecord(conv, {
      id: 'm1',
      role: 'assistant',
      inputTokens: 50,
      outputTokens: 50,
      cacheReadTokens: null,
      cacheCreationTokens: null,
      thinkingTokens: null,
      source: 'estimated',
      timestamp: 1001,
    });

    expect(conv.messageCount).toBe(1);
    expect(conv.inputTokens).toBe(1000);
    expect(conv.outputTokens).toBe(250);
    expect(conv.cacheReadTokens).toBe(100);
    expect(conv.source).toBe('api');
  });

  it('tracks model switches and computes historical summaries', () => {
    let c1 = createConversationStats('c1', 'claude-3-5-haiku', 'Short');
    c1 = updateConversationModel(c1, 'claude-opus-4');
    expect(c1.modelDisplayName).toBe('Claude Opus 4');

    c1 = upsertMessageRecord(c1, {
      id: 'm1',
      role: 'user',
      inputTokens: 500,
      outputTokens: 0,
      cacheReadTokens: null,
      cacheCreationTokens: null,
      thinkingTokens: null,
      source: 'estimated',
      timestamp: 1000,
    });

    const summary = computeHistoricalSummary({ c1 });
    expect(summary.conversationCount).toBe(1);
    expect(summary.totalTokens).toBe(500);
  });

  it('prunes conversations older than retentionDays', () => {
    const now = 1_000_000_000_000;
    const oldConv = createConversationStats('old', null, 'Old', now - 40 * 86_400_000);
    const freshConv = createConversationStats('new', null, 'New', now - 2 * 86_400_000);
    const pruned = pruneOldConversations({ old: oldConv, new: freshConv }, 30, now);
    expect(Object.keys(pruned)).toEqual(['new']);
  });
});

describe('context', () => {
  it('applies threshold statuses accurately', () => {
    const t = DEFAULT_SETTINGS.thresholds;
    expect(resolveContextStatus(50, t)).toBe('normal');
    expect(resolveContextStatus(72, t)).toBe('warning');
    expect(resolveContextStatus(86, t)).toBe('high');
    expect(resolveContextStatus(96, t)).toBe('critical');
    expect(resolveContextStatus(null, t)).toBe('unknown');
  });

  it('generates actionable suggestions when context is high', () => {
    let conv = createConversationStats('c1', 'claude-3-5-sonnet', 'Big');
    conv = upsertMessageRecord(conv, {
      id: 'm1',
      role: 'assistant',
      inputTokens: 175_000,
      outputTokens: 20_000,
      cacheReadTokens: null,
      cacheCreationTokens: null,
      thinkingTokens: null,
      source: 'api',
      timestamp: 1000,
    });
    const metrics = calculateContextMetrics(conv, DEFAULT_SETTINGS.thresholds);
    expect(metrics.status).toBe('critical');
    expect(metrics.remainingTokens).toBe(5_000);
    expect(metrics.suggestions.length).toBeGreaterThan(0);
  });
});
