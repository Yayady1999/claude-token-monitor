/**
 * Shadow-DOM-isolated dashboard mounted immediately above Claude's chat input bar.
 * Minimalist Linear/Raycast/Claude-native aesthetic with zero CSS leakage.
 */

import { formatTokenCount } from '../engine/estimator.js';
import type {
  ContextMetrics,
  ConversationStats,
  ExtensionSettings,
  TokenSource,
} from '../types/index.js';
import { detectDarkMode } from './dom.js';

export interface DashboardCallbacks {
  onRecalculate: () => void;
  onResetConversation: () => void;
  onToggleExpand: (expanded: boolean) => void;
  onOpenSettings: () => void;
}

const DASHBOARD_HOST_ID = 'ctm-dashboard-host';

const STYLES = `
  :host {
    display: block;
    width: 100%;
    margin: 0 0 8px 0;
    font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;
    font-size: 12px;
    line-height: 1.4;
    z-index: 10;
    box-sizing: border-box;
  }

  * {
    box-sizing: border-box;
  }

  .ctm-root {
    --bg: rgba(24, 24, 27, 0.92);
    --bg-subtle: rgba(39, 39, 42, 0.72);
    --border: rgba(255, 255, 255, 0.09);
    --text: #f4f4f5;
    --text-muted: #a1a1aa;
    --accent: #d97757;
    --bar-track: rgba(255, 255, 255, 0.08);
    --green: #10b981;
    --yellow: #eab308;
    --orange: #f97316;
    --red: #ef4444;

    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 10px;
    color: var(--text);
    padding: 6px 10px;
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.16);
    transition: border-color 150ms ease;
  }

  .ctm-root.light {
    --bg: rgba(250, 249, 246, 0.95);
    --bg-subtle: rgba(235, 232, 226, 0.75);
    --border: rgba(24, 24, 27, 0.1);
    --text: #18181b;
    --text-muted: #52525b;
    --bar-track: rgba(24, 24, 27, 0.08);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.05);
  }

  .ctm-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: nowrap;
    min-height: 24px;
  }

  .ctm-left, .ctm-right {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }

  .ctm-progress-wrap {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 112px;
  }

  .ctm-bar {
    position: relative;
    width: 68px;
    height: 6px;
    border-radius: 999px;
    background: var(--bar-track);
    overflow: hidden;
    flex-shrink: 0;
  }

  .ctm-bar-fill {
    height: 100%;
    border-radius: 999px;
    background: var(--green);
    transition: width 220ms ease, background-color 220ms ease;
  }

  .ctm-bar-fill.warning { background: var(--yellow); }
  .ctm-bar-fill.high { background: var(--orange); }
  .ctm-bar-fill.critical { background: var(--red); }
  .ctm-bar-fill.unknown { background: var(--text-muted); }

  .ctm-pct {
    font-variant-numeric: tabular-nums;
    font-weight: 600;
    font-size: 11px;
    min-width: 34px;
  }

  .ctm-metrics {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }

  .ctm-metric {
    display: inline-flex;
    align-items: baseline;
    gap: 4px;
    white-space: nowrap;
    cursor: default;
  }

  .ctm-label {
    color: var(--text-muted);
    font-size: 11px;
  }

  .ctm-val {
    font-variant-numeric: tabular-nums;
    font-weight: 600;
    font-size: 11.5px;
  }

  .ctm-badge {
    display: inline-flex;
    align-items: center;
    padding: 1px 6px;
    border-radius: 999px;
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.01em;
    background: var(--bg-subtle);
    color: var(--text-muted);
    border: 1px solid var(--border);
    white-space: nowrap;
  }

  .ctm-badge.api { color: var(--green); border-color: rgba(16, 185, 129, 0.3); }
  .ctm-badge.estimated { color: var(--yellow); border-color: rgba(234, 179, 8, 0.3); }
  .ctm-badge.hybrid { color: var(--accent); border-color: rgba(217, 119, 87, 0.35); }

  .ctm-model {
    max-width: 120px;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .ctm-actions {
    display: flex;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
  }

  .ctm-btn {
    appearance: none;
    background: transparent;
    border: none;
    color: var(--text-muted);
    width: 22px;
    height: 22px;
    border-radius: 6px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    padding: 0;
    font-size: 12px;
    transition: background-color 120ms ease, color 120ms ease;
  }

  .ctm-btn:hover {
    background: var(--bg-subtle);
    color: var(--text);
  }

  .ctm-drawer {
    margin-top: 8px;
    padding-top: 8px;
    border-top: 1px solid var(--border);
    display: none;
  }

  .ctm-drawer.open {
    display: block;
  }

  .ctm-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(112px, 1fr));
    gap: 6px;
  }

  .ctm-card {
    background: var(--bg-subtle);
    border: 1px solid var(--border);
    border-radius: 7px;
    padding: 6px 8px;
  }

  .ctm-card-label {
    color: var(--text-muted);
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .ctm-card-val {
    margin-top: 2px;
    font-variant-numeric: tabular-nums;
    font-weight: 600;
    font-size: 12.5px;
  }

  .ctm-card-sub {
    margin-top: 1px;
    color: var(--text-muted);
    font-size: 10px;
  }

  .ctm-tips {
    margin-top: 8px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .ctm-tip {
    background: rgba(217, 119, 87, 0.12);
    border: 1px solid rgba(217, 119, 87, 0.28);
    color: var(--text);
    border-radius: 6px;
    padding: 5px 8px;
    font-size: 11px;
  }

  .ctm-foot {
    margin-top: 6px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    color: var(--text-muted);
    font-size: 10px;
  }

  @media (max-width: 720px) {
    .ctm-hide-sm { display: none; }
  }
`;

function sourceLabel(source: TokenSource): { text: string; cls: string; tip: string } {
  switch (source) {
    case 'api':
      return {
        text: 'Exact',
        cls: 'api',
        tip: 'Exact token counts observed from Claude API responses.',
      };
    case 'hybrid':
      return {
        text: 'Hybrid',
        cls: 'hybrid',
        tip: 'Mix of exact API token counts and local heuristic estimates.',
      };
    case 'estimated':
      return {
        text: 'Est.',
        cls: 'estimated',
        tip: 'Estimated locally from message text lengths; Claude did not expose exact counts.',
      };
    default:
      return {
        text: 'Idle',
        cls: '',
        tip: 'Send a message or open a conversation to begin tracking.',
      };
  }
}

export class TokenDashboard {
  private host: HTMLDivElement;
  private shadow: ShadowRoot;
  private rootEl: HTMLDivElement;
  private expanded = false;
  private callbacks: DashboardCallbacks;

  constructor(callbacks: DashboardCallbacks, initialExpanded = false) {
    this.callbacks = callbacks;
    this.expanded = initialExpanded;

    const existing = document.getElementById(DASHBOARD_HOST_ID);
    if (existing) existing.remove();

    this.host = document.createElement('div');
    this.host.id = DASHBOARD_HOST_ID;
    this.shadow = this.host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = STYLES;
    this.shadow.appendChild(style);

    this.rootEl = document.createElement('div');
    this.rootEl.className = 'ctm-root';
    this.rootEl.innerHTML = this.template();
    this.shadow.appendChild(this.rootEl);

    this.bindEvents();
  }

  private template(): string {
    return `
      <div class="ctm-row">
        <div class="ctm-left">
          <div class="ctm-progress-wrap" title="Percentage of available context window currently consumed">
            <div class="ctm-bar"><div class="ctm-bar-fill unknown" data-el="bar-fill" style="width:0%"></div></div>
            <span class="ctm-pct" data-el="pct">0%</span>
          </div>
          <div class="ctm-metrics">
            <span class="ctm-metric" title="Total conversation tokens (input + output)">
              <span class="ctm-label">Total</span>
              <span class="ctm-val" data-el="total">0</span>
            </span>
            <span class="ctm-metric" title="Input tokens sent by the user and context">
              <span class="ctm-label">In</span>
              <span class="ctm-val" data-el="input">0</span>
            </span>
            <span class="ctm-metric" title="Output tokens generated by Claude">
              <span class="ctm-label">Out</span>
              <span class="ctm-val" data-el="output">0</span>
            </span>
            <span class="ctm-metric ctm-hide-sm" title="Remaining context window capacity">
              <span class="ctm-label">Left</span>
              <span class="ctm-val" data-el="remaining">—</span>
            </span>
          </div>
        </div>
        <div class="ctm-right">
          <span class="ctm-badge ctm-model ctm-hide-sm" data-el="model" title="Detected Claude model">Auto</span>
          <span class="ctm-badge" data-el="source">Idle</span>
          <div class="ctm-actions">
            <button class="ctm-btn" data-action="refresh" title="Recalculate from visible messages" aria-label="Recalculate">↻</button>
            <button class="ctm-btn" data-action="reset" title="Reset this conversation's tracked stats" aria-label="Reset conversation">↺</button>
            <button class="ctm-btn" data-action="expand" title="Toggle detailed analytics" aria-label="Expand or collapse">▾</button>
          </div>
        </div>
      </div>
      <div class="ctm-drawer" data-el="drawer">
        <div class="ctm-grid">
          <div class="ctm-card">
            <div class="ctm-card-label">Context Used</div>
            <div class="ctm-card-val" data-el="d-context">0 / —</div>
            <div class="ctm-card-sub" data-el="d-context-sub">Estimated capacity</div>
          </div>
          <div class="ctm-card">
            <div class="ctm-card-label">Last Turn Delta</div>
            <div class="ctm-card-val" data-el="d-delta">+0</div>
            <div class="ctm-card-sub">Tokens added</div>
          </div>
          <div class="ctm-card">
            <div class="ctm-card-label">Avg / Exchange</div>
            <div class="ctm-card-val" data-el="d-avg-ex">0</div>
            <div class="ctm-card-sub" data-el="d-msgs">0 messages</div>
          </div>
          <div class="ctm-card">
            <div class="ctm-card-label">Cache Tokens</div>
            <div class="ctm-card-val" data-el="d-cache">N/A</div>
            <div class="ctm-card-sub" data-el="d-cache-sub">Not exposed by API</div>
          </div>
          <div class="ctm-card">
            <div class="ctm-card-label">Thinking Tokens</div>
            <div class="ctm-card-val" data-el="d-thinking">N/A</div>
            <div class="ctm-card-sub" data-el="d-thinking-sub">Not exposed by API</div>
          </div>
        </div>
        <div class="ctm-tips" data-el="tips"></div>
        <div class="ctm-foot">
          <span data-el="foot-note">Local-only · No conversation text is stored or transmitted.</span>
          <span data-el="foot-count"></span>
        </div>
      </div>
    `;
  }

  private bindEvents(): void {
    this.rootEl.addEventListener('click', (e) => {
      const target = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-action]');
      if (!target) return;
      e.preventDefault();
      e.stopPropagation();
      const action = target.dataset.action;
      if (action === 'refresh') this.callbacks.onRecalculate();
      else if (action === 'reset') this.callbacks.onResetConversation();
      else if (action === 'expand') {
        this.expanded = !this.expanded;
        this.applyExpanded();
        this.callbacks.onToggleExpand(this.expanded);
      }
    });
    this.applyExpanded();
  }

  private applyExpanded(): void {
    const drawer = this.shadow.querySelector('[data-el="drawer"]');
    const btn = this.shadow.querySelector('[data-action="expand"]');
    if (drawer) drawer.classList.toggle('open', this.expanded);
    if (btn) btn.textContent = this.expanded ? '▴' : '▾';
  }

  mountBefore(anchor: HTMLElement): void {
    if (this.host.parentElement === anchor.parentElement && this.host.nextElementSibling === anchor) {
      return;
    }
    anchor.parentElement?.insertBefore(this.host, anchor);
  }

  setVisible(visible: boolean): void {
    this.host.style.display = visible ? 'block' : 'none';
  }

  setTheme(pref: ExtensionSettings['theme']): void {
    const isDark = pref === 'dark' ? true : pref === 'light' ? false : detectDarkMode();
    this.rootEl.classList.toggle('light', !isDark);
  }

  update(
    conv: ConversationStats | null,
    metrics: ContextMetrics,
    settings: ExtensionSettings
  ): void {
    this.setVisible(settings.visible);
    this.setTheme(settings.theme);

    const $ = <T extends HTMLElement = HTMLElement>(key: string) =>
      this.shadow.querySelector<T>(`[data-el="${key}"]`);

    const pct = metrics.percentUsed;
    const fill = $('bar-fill');
    if (fill) {
      fill.style.width = `${pct !== null ? Math.min(100, Math.max(0, pct)) : 0}%`;
      fill.className = `ctm-bar-fill ${metrics.status}`;
    }

    const pctEl = $('pct');
    if (pctEl) pctEl.textContent = pct !== null ? `${pct.toFixed(pct < 10 ? 1 : 0)}%` : '—';

    const totalEl = $('total');
    if (totalEl) totalEl.textContent = formatTokenCount(conv?.totalTokens ?? 0);

    const inputEl = $('input');
    if (inputEl) inputEl.textContent = formatTokenCount(conv?.inputTokens ?? 0);

    const outputEl = $('output');
    if (outputEl) outputEl.textContent = formatTokenCount(conv?.outputTokens ?? 0);

    const remEl = $('remaining');
    if (remEl) {
      remEl.textContent =
        metrics.remainingTokens !== null ? formatTokenCount(metrics.remainingTokens) : '—';
    }

    const modelEl = $('model');
    if (modelEl) {
      modelEl.textContent = conv?.modelDisplayName ?? 'Auto';
      modelEl.title = `Active model: ${conv?.modelDisplayName ?? 'Not yet detected'}`;
    }

    const srcEl = $('source');
    if (srcEl) {
      if (settings.showSourceLabels) {
        const info = sourceLabel(conv?.source ?? 'unavailable');
        srcEl.style.display = 'inline-flex';
        srcEl.textContent = info.text;
        srcEl.className = `ctm-badge ${info.cls}`;
        srcEl.title = info.tip;
      } else {
        srcEl.style.display = 'none';
      }
    }

    // Drawer fields
    const dCtx = $('d-context');
    if (dCtx) {
      dCtx.textContent = `${formatTokenCount(metrics.usedTokens, false)} / ${
        metrics.capacityTokens !== null ? formatTokenCount(metrics.capacityTokens, false) : '—'
      }`;
    }
    const dDelta = $('d-delta');
    if (dDelta) dDelta.textContent = `+${formatTokenCount(conv?.lastTurnDelta ?? 0)}`;

    const dAvgEx = $('d-avg-ex');
    if (dAvgEx) dAvgEx.textContent = formatTokenCount(metrics.avgTokensPerExchange);

    const dMsgs = $('d-msgs');
    if (dMsgs) dMsgs.textContent = `${conv?.messageCount ?? 0} messages · ${conv?.exchangeCount ?? 0} turns`;

    const dCache = $('d-cache');
    const dCacheSub = $('d-cache-sub');
    const hasCache =
      conv && (conv.cacheReadTokens !== null || conv.cacheCreationTokens !== null);
    if (dCache && dCacheSub) {
      if (hasCache) {
        dCache.textContent = formatTokenCount(
          (conv.cacheReadTokens ?? 0) + (conv.cacheCreationTokens ?? 0)
        );
        dCacheSub.textContent = `Read ${formatTokenCount(conv.cacheReadTokens ?? 0)} · Write ${formatTokenCount(conv.cacheCreationTokens ?? 0)}`;
      } else {
        dCache.textContent = 'N/A';
        dCacheSub.textContent = 'Not exposed by API';
      }
    }

    const dThink = $('d-thinking');
    const dThinkSub = $('d-thinking-sub');
    if (dThink && dThinkSub) {
      if (conv && conv.thinkingTokens !== null) {
        dThink.textContent = formatTokenCount(conv.thinkingTokens);
        dThinkSub.textContent = 'Observed from API';
      } else {
        dThink.textContent = 'N/A';
        dThinkSub.textContent = 'Not exposed by API';
      }
    }

    const tipsEl = $('tips');
    if (tipsEl) {
      tipsEl.innerHTML = metrics.suggestions
        .map((s) => `<div class="ctm-tip">${escapeHtml(s)}</div>`)
        .join('');
    }
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
