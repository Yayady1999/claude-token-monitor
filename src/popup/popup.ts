import { formatTokenCount } from '../engine/estimator.js';
import { computeHistoricalSummary } from '../engine/tracker.js';
import { loadState, resetAllStats, updateSettings } from '../storage/index.js';
import type { ThemePreference } from '../types/index.js';

function $(id: string): HTMLElement {
  return document.getElementById(id)!;
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function render(): Promise<void> {
  const state = await loadState();
  const summary = computeHistoricalSummary(state.conversations);

  $('s-total').textContent = formatTokenCount(summary.totalTokens);
  $('s-convs').textContent = String(summary.conversationCount);
  $('s-avg').textContent = formatTokenCount(summary.avgPerConversation);
  $('s-io').textContent = `${formatTokenCount(summary.totalInput)} / ${formatTokenCount(summary.totalOutput)}`;

  const list = $('top-list');
  if (summary.topConversations.length === 0) {
    list.innerHTML = '<li class="empty">No tracked conversations yet.</li>';
  } else {
    list.innerHTML = summary.topConversations
      .map(
        (c) =>
          `<li><span class="title" title="${escapeHtml(c.title)}">${escapeHtml(c.title)}</span><span class="tok">${formatTokenCount(c.totalTokens)}</span></li>`
      )
      .join('');
  }

  ($('opt-visible') as HTMLInputElement).checked = state.settings.visible;
  ($('opt-expanded') as HTMLInputElement).checked = state.settings.defaultExpanded;
  ($('opt-source') as HTMLInputElement).checked = state.settings.showSourceLabels;
  ($('opt-badge') as HTMLInputElement).checked = state.settings.showBadge;
  ($('opt-theme') as HTMLSelectElement).value = state.settings.theme;
  ($('opt-yellow') as HTMLInputElement).value = String(state.settings.thresholds.yellow);
  ($('opt-orange') as HTMLInputElement).value = String(state.settings.thresholds.orange);
  ($('opt-red') as HTMLInputElement).value = String(state.settings.thresholds.red);
  ($('opt-retention') as HTMLInputElement).value = String(state.settings.retentionDays);
}

function wireEvents(): void {
  // Tabs
  document.querySelectorAll<HTMLButtonElement>('.tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
      document.querySelectorAll('.panel').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      $(`tab-${btn.dataset.tab}`).classList.add('active');
    });
  });

  const saveToggles = async () => {
    const yellow = Math.max(10, Math.min(99, Number(($('opt-yellow') as HTMLInputElement).value) || 70));
    const orange = Math.max(yellow, Math.min(99, Number(($('opt-orange') as HTMLInputElement).value) || 85));
    const red = Math.max(orange, Math.min(100, Number(($('opt-red') as HTMLInputElement).value) || 95));
    const retentionDays = Math.max(1, Math.min(365, Number(($('opt-retention') as HTMLInputElement).value) || 30));

    await updateSettings({
      visible: ($('opt-visible') as HTMLInputElement).checked,
      defaultExpanded: ($('opt-expanded') as HTMLInputElement).checked,
      showSourceLabels: ($('opt-source') as HTMLInputElement).checked,
      showBadge: ($('opt-badge') as HTMLInputElement).checked,
      theme: ($('opt-theme') as HTMLSelectElement).value as ThemePreference,
      thresholds: { yellow, orange, red },
      retentionDays,
    });
  };

  [
    'opt-visible',
    'opt-expanded',
    'opt-source',
    'opt-badge',
    'opt-theme',
    'opt-yellow',
    'opt-orange',
    'opt-red',
    'opt-retention',
  ].forEach((id) => {
    $(id).addEventListener('change', () => {
      void saveToggles();
    });
  });

  $('btn-reset').addEventListener('click', async () => {
    await resetAllStats();
    await render();
  });
}

wireEvents();
void render();
