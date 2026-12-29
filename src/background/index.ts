/**
 * Minimal MV3 background service worker.
 * Updates the toolbar badge with the current conversation's context usage %
 * and handles settings broadcasts if needed.
 */

chrome.runtime.onMessage.addListener((message, sender) => {
  if (!message || typeof message !== 'object') return;

  if (message.type === 'CTM_BADGE_UPDATE' && sender.tab?.id !== undefined) {
    const tabId = sender.tab.id;
    const { showBadge, percentUsed, status } = message as {
      showBadge: boolean;
      percentUsed: number | null;
      status: string;
    };

    if (!showBadge || percentUsed === null) {
      chrome.action.setBadgeText({ tabId, text: '' }).catch(() => {});
      return;
    }

    const text = `${Math.round(percentUsed)}%`;
    const colorMap: Record<string, string> = {
      normal: '#10b981',
      warning: '#eab308',
      high: '#f97316',
      critical: '#ef4444',
      unknown: '#71717a',
    };

    chrome.action.setBadgeText({ tabId, text }).catch(() => {});
    chrome.action
      .setBadgeBackgroundColor({ tabId, color: colorMap[status] ?? '#71717a' })
      .catch(() => {});
  }
});
