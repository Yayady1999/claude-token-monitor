# Claude Token Monitor

A lightweight, privacy-first **Chrome & Microsoft Edge (Manifest V3)** browser extension that displays real-time token consumption, context window utilization, and conversation analytics directly above Claude's (`claude.ai`) chat input bar.

## Key Features

- **Shadow-DOM Dashboard above Input Bar**: Compact, Claude/Linear/Raycast-inspired bar with zero CSS leakage and no interference with typing, sending, or attachments.
- **Exact vs. Estimated Transparency**:
  - `Exact` (`api`): Real token counts observed from Claude's own JSON/SSE network responses.
  - `Est.` (`estimated`): Local heuristic BPE-inspired token estimation when Claude does not expose exact counts.
  - `Hybrid`: Mix of exact API counts and estimated counts within the same conversation.
  - Unsupported metrics (e.g., cache or thinking tokens when absent from the API payload) are shown as `N/A` rather than fabricated.
- **Context Window Monitoring**: Progress bar, percentage used, remaining capacity, and configurable color-coded thresholds (`70%` yellow, `85%` orange, `95%` red).
- **Expandable Analytics Drawer**: Last turn delta, average tokens per exchange, cache/thinking token breakdown (when exposed), and actionable efficiency suggestions.
- **Popup Insights & Settings**: Top token-intensive conversations, totals, averages, visibility toggle, theme (`auto` / `dark` / `light`), thresholds, retention days, badge toggle, and one-click reset.
- **Privacy-First**: 100% local processing in `chrome.storage.local`. Never stores raw conversation text and never transmits data externally.

## Architecture

```text
claude-token-monitor/
├── manifest.json              # MV3 manifest (Chrome & Edge)
├── scripts/build.mjs          # Zero-dependency esbuild + PNG icon generator
├── src/
│   ├── types/index.ts         # Data models, settings, interceptor event types
│   ├── engine/
│   │   ├── models.ts          # Model registry & context-window resolver
│   │   ├── estimator.ts       # Heuristic BPE-like estimator & formatter
│   │   ├── context.ts         # Utilization, thresholds, efficiency tips
│   │   └── tracker.ts         # Deduplicated conversation tracking & summaries
│   ├── storage/index.ts       # Typed chrome.storage.local wrapper
│   ├── content/
│   │   ├── interceptor.ts     # Passive MAIN-world fetch/SSE observer
│   │   ├── dom.ts             # Resilient claude.ai DOM adapter
│   │   ├── dashboard.ts       # Shadow-DOM compact/expanded dashboard UI
│   │   └── index.ts           # Main ISOLATED-world content script
│   ├── background/index.ts    # Minimal MV3 service worker (badge updates)
│   └── popup/                 # Popup HTML/CSS/TS (Insights & Settings)
└── tests/engine.test.ts       # Vitest unit tests
```

## Development

```bash
npm install
npm run typecheck
npm test
npm run build
```

The production extension bundle is emitted to `dist/`.

## Chrome / Edge Installation (Developer Mode)

1. Run `npm run build` (generates `dist/`).
2. Open `chrome://extensions` (Chrome) or `edge://extensions` (Edge).
3. Enable **Developer mode**.
4. Click **Load unpacked** and select the `dist/` folder.
5. Open `https://claude.ai` — the dashboard appears automatically above the chat input bar.

## What Is Stored Locally

Only numeric metadata is saved in `chrome.storage.local`:
- Conversation ID, title, detected model name
- Per-message ID, role (`user`/`assistant`), input/output/cache/thinking token counts, timestamp, source (`api`/`estimated`)
- User settings (thresholds, theme, visibility, retention days)

No message text, attachments, cookies, or personal identifiers are stored.

## Known Limitations

- Claude's web app (`claude.ai`) does not always expose exact token counts, cache tokens, or thinking tokens in every response. When unavailable, the extension falls back to local estimation and explicitly labels it `Est.` or `N/A`.
- Context window sizes are resolved from known model families when Claude does not dynamically return a limit.
- Future DOM changes on `claude.ai` may require selector updates in `src/content/dom.ts`.
