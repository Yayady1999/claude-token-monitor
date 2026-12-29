/**
 * Main ISOLATED-world content script for claude.ai.
 * Connects the MAIN-world interceptor, resilient DOM adapter, tracking engine,
 * storage persistence, and Shadow-DOM dashboard.
 */

import { calculateContextMetrics } from '../engine/context.js';
import {
  createConversationStats,
  updateConversationModel,
  upsertMessageRecord,
} from '../engine/tracker.js';
import { loadState, saveState } from '../storage/index.js';
import {
  INTERCEPTOR_CHANNEL,
  STORAGE_KEY,
  type ConversationStats,
  type InterceptorEvent,
  type PersistedState,
} from '../types/index.js';
import { TokenDashboard } from './dashboard.js';
import {
  detectModelFromDom,
  findInputBarAnchor,
  getConversationIdFromUrl,
  getConversationTitleFromDom,
  scanDomMessages,
} from './dom.js';

let state: PersistedState;
let dashboard: TokenDashboard;
let currentConvId: string | null = null;
let saveTimer: number | null = null;
let lastUrl = window.location.href;

function getOrCreateConversation(id: string): ConversationStats {
  let conv = state.conversations[id];
  if (!conv) {
    const domModel = detectModelFromDom();
    conv = createConversationStats(id, domModel, getConversationTitleFromDom());
    state.conversations[id] = conv;
  }
  return conv;
}

function scheduleSave(): void {
  if (saveTimer !== null) window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    saveTimer = null;
    void saveState(state);
  }, 400);
}

function render(): void {
  const anchor = findInputBarAnchor();
  if (anchor) {
    dashboard.mountBefore(anchor);
  }

  const conv = currentConvId ? state.conversations[currentConvId] ?? null : null;
  const metrics = calculateContextMetrics(conv, state.settings.thresholds);
  dashboard.update(conv, metrics, state.settings);

  try {
    chrome.runtime.sendMessage({
      type: 'CTM_BADGE_UPDATE',
      showBadge: state.settings.showBadge,
      percentUsed: metrics.percentUsed,
      status: metrics.status,
    });
  } catch {
    // Extension context may be reloading
  }
}

function recalculateFromDom(): void {
  const id = currentConvId ?? getConversationIdFromUrl();
  if (!id) {
    render();
    return;
  }
  currentConvId = id;
  let conv = getOrCreateConversation(id);
  const domModel = detectModelFromDom();
  if (domModel) {
    conv = updateConversationModel(conv, domModel);
  }
  const title = getConversationTitleFromDom();
  if (title !== 'Conversation') {
    conv = { ...conv, title };
  }

  const domMsgs = scanDomMessages(id);
  for (const m of domMsgs) {
    conv = upsertMessageRecord(conv, {
      id: m.id,
      role: m.role,
      inputTokens: m.role === 'user' ? m.estimatedTokens : 0,
      outputTokens: m.role === 'assistant' ? m.estimatedTokens : 0,
      cacheReadTokens: null,
      cacheCreationTokens: null,
      thinkingTokens: null,
      source: 'estimated',
      timestamp: Date.now(),
      hasAttachments: m.hasAttachments,
    });
  }

  state.conversations[id] = conv;
  scheduleSave();
  render();
}

function handleInterceptorEvent(evt: InterceptorEvent): void {
  if (evt.channel !== INTERCEPTOR_CHANNEL) return;

  if (evt.type === 'MODEL_DETECTED') {
    const id = evt.conversationId ?? currentConvId;
    if (!id) return;
    let conv = getOrCreateConversation(id);
    conv = updateConversationModel(conv, evt.model, evt.timestamp);
    state.conversations[id] = conv;
    scheduleSave();
    render();
    return;
  }

  if (evt.type === 'USAGE_OBSERVED') {
    let conv = getOrCreateConversation(evt.conversationId);
    if (evt.model) {
      conv = updateConversationModel(conv, evt.model, evt.timestamp);
    }
    const hasExact = evt.inputTokens !== null || evt.outputTokens !== null;
    conv = upsertMessageRecord(
      conv,
      {
        id: evt.messageId,
        role: evt.role,
        inputTokens: evt.inputTokens ?? 0,
        outputTokens: evt.outputTokens ?? evt.estimatedTextTokens,
        cacheReadTokens: evt.cacheReadTokens,
        cacheCreationTokens: evt.cacheCreationTokens,
        thinkingTokens: evt.thinkingTokens,
        source: hasExact ? 'api' : 'estimated',
        timestamp: evt.timestamp,
      },
      evt.timestamp
    );
    state.conversations[evt.conversationId] = conv;
    if (!state.session.conversationIds.includes(evt.conversationId)) {
      state.session.conversationIds.push(evt.conversationId);
    }
    scheduleSave();
    render();
    return;
  }

  if (evt.type === 'CONVERSATION_SNAPSHOT') {
    let conv = getOrCreateConversation(evt.conversationId);
    conv = { ...conv, title: evt.title || conv.title };
    if (evt.model) {
      conv = updateConversationModel(conv, evt.model, evt.timestamp);
    }
    for (const m of evt.messages) {
      const hasExact = m.inputTokens !== null || m.outputTokens !== null;
      conv = upsertMessageRecord(
        conv,
        {
          id: m.id,
          role: m.role,
          inputTokens: m.inputTokens ?? (m.role === 'user' ? m.estimatedTextTokens : 0),
          outputTokens: m.outputTokens ?? (m.role === 'assistant' ? m.estimatedTextTokens : 0),
          cacheReadTokens: m.cacheReadTokens,
          cacheCreationTokens: m.cacheCreationTokens,
          thinkingTokens: m.thinkingTokens,
          source: hasExact ? 'api' : 'estimated',
          timestamp: m.timestamp,
          hasAttachments: m.hasAttachments,
          attachmentCount: m.attachmentCount,
        },
        m.timestamp
      );
    }
    state.conversations[evt.conversationId] = conv;
    currentConvId = evt.conversationId;
    scheduleSave();
    render();
  }
}

function handleNavigationCheck(): void {
  if (window.location.href === lastUrl) return;
  lastUrl = window.location.href;
  const nextId = getConversationIdFromUrl(lastUrl);
  currentConvId = nextId;
  if (nextId) {
    getOrCreateConversation(nextId);
    window.setTimeout(recalculateFromDom, 600);
  }
  render();
}

async function init(): Promise<void> {
  state = await loadState();
  currentConvId = getConversationIdFromUrl();

  dashboard = new TokenDashboard(
    {
      onRecalculate: recalculateFromDom,
      onResetConversation: () => {
        if (!currentConvId) return;
        delete state.conversations[currentConvId];
        scheduleSave();
        render();
      },
      onToggleExpand: () => {
        // UI state only; keeps bar compact by default
      },
      onOpenSettings: () => {
        // Users configure settings from the extension popup
      },
    },
    state.settings.defaultExpanded
  );

  // Listen to MAIN-world interceptor
  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    if (event.data && event.data.channel === INTERCEPTOR_CHANNEL) {
      handleInterceptorEvent(event.data as InterceptorEvent);
    }
  });

  // React to settings/reset changes from the popup
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[STORAGE_KEY]) return;
    const next = changes[STORAGE_KEY].newValue as PersistedState | undefined;
    if (next) {
      state = next;
      render();
    }
  });

  // Watch DOM for SPA re-renders / composer remounts
  let rafPending = false;
  const observer = new MutationObserver(() => {
    if (rafPending) return;
    rafPending = true;
    window.requestAnimationFrame(() => {
      rafPending = false;
      handleNavigationCheck();
      const anchor = findInputBarAnchor();
      if (anchor) {
        dashboard.mountBefore(anchor);
      }
    });
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });

  // Initial mount & DOM fallback scan
  render();
  if (currentConvId) {
    window.setTimeout(recalculateFromDom, 800);
  }
}

void init();
