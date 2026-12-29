/**
 * Passive MAIN-world fetch interceptor for claude.ai.
 * Observes Claude's own JSON/SSE responses to extract real token usage metadata
 * when exposed (input_tokens, output_tokens, cache_read_input_tokens, etc.)
 * and emits privacy-safe numeric summaries over window.postMessage.
 *
 * Strictly read-only: never alters requests/responses and never emits raw text.
 */

const CHANNEL = 'CTM_INTERCEPTOR_V1';
const CONVERSATION_ID_RE = /\/chat_conversations\/([a-f0-9-]{8,})/i;

function estimateTextLenTokens(text: string | null | undefined): number {
  if (!text) return 0;
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return Math.max(1, Math.ceil(trimmed.length / 4));
}

function extractTextFromContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  let out = '';
  for (const block of content) {
    if (block && typeof block === 'object') {
      const b = block as Record<string, unknown>;
      if (typeof b.text === 'string') out += b.text + '\n';
      else if (typeof b.thinking === 'string') out += b.thinking + '\n';
    }
  }
  return out;
}

function emit(payload: Record<string, unknown>): void {
  try {
    window.postMessage({ channel: CHANNEL, ...payload }, window.location.origin);
  } catch {
    // Ignore postMessage failures
  }
}

function numOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null;
}

function handleConversationJson(url: string, data: Record<string, unknown>): void {
  const match = url.match(CONVERSATION_ID_RE);
  const conversationId =
    (typeof data.uuid === 'string' && data.uuid) || (match ? match[1] : null);
  if (!conversationId) return;

  const title = typeof data.name === 'string' && data.name.trim() ? data.name.trim() : 'Conversation';
  const model = typeof data.model === 'string' ? data.model : null;
  const rawMessages = Array.isArray(data.chat_messages) ? data.chat_messages : [];

  const messages = rawMessages
    .map((m) => {
      if (!m || typeof m !== 'object') return null;
      const msg = m as Record<string, unknown>;
      const id = typeof msg.uuid === 'string' ? msg.uuid : '';
      if (!id) return null;
      const role: 'user' | 'assistant' = msg.sender === 'human' ? 'user' : 'assistant';
      const usage = (msg.usage ?? msg.token_usage ?? null) as Record<string, unknown> | null;
      const text =
        typeof msg.text === 'string' && msg.text.length > 0
          ? msg.text
          : extractTextFromContent(msg.content);
      const attachments = Array.isArray(msg.attachments) ? msg.attachments : [];
      const files = Array.isArray(msg.files) ? msg.files : [];
      const attachmentCount = attachments.length + files.length;
      const ts =
        typeof msg.created_at === 'string' ? Date.parse(msg.created_at) || Date.now() : Date.now();

      return {
        id,
        role,
        inputTokens: usage ? numOrNull(usage.input_tokens) : null,
        outputTokens: usage ? numOrNull(usage.output_tokens) : null,
        cacheReadTokens: usage ? numOrNull(usage.cache_read_input_tokens) : null,
        cacheCreationTokens: usage ? numOrNull(usage.cache_creation_input_tokens) : null,
        thinkingTokens: usage ? numOrNull(usage.thinking_tokens) : null,
        estimatedTextTokens: estimateTextLenTokens(text),
        hasAttachments: attachmentCount > 0,
        attachmentCount,
        timestamp: ts,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  emit({
    type: 'CONVERSATION_SNAPSHOT',
    conversationId,
    title,
    model,
    messages,
    timestamp: Date.now(),
  });
}

function handleSseChunk(conversationId: string, model: string | null, rawJson: string, msgId: string): void {
  try {
    const evt = JSON.parse(rawJson) as Record<string, unknown>;
    const usage =
      (evt.usage as Record<string, unknown> | undefined) ??
      ((evt.message as Record<string, unknown> | undefined)?.usage as Record<string, unknown> | undefined) ??
      null;

    const detectedModel =
      (typeof evt.model === 'string' && evt.model) ||
      (typeof (evt.message as Record<string, unknown> | undefined)?.model === 'string'
        ? ((evt.message as Record<string, unknown>).model as string)
        : null) ||
      model;

    if (detectedModel) {
      emit({
        type: 'MODEL_DETECTED',
        conversationId,
        model: detectedModel,
        timestamp: Date.now(),
      });
    }

    if (usage) {
      emit({
        type: 'USAGE_OBSERVED',
        conversationId,
        messageId:
          (typeof evt.message_id === 'string' && evt.message_id) ||
          (typeof (evt.message as Record<string, unknown> | undefined)?.id === 'string'
            ? ((evt.message as Record<string, unknown>).id as string)
            : msgId),
        role: 'assistant',
        inputTokens: numOrNull(usage.input_tokens),
        outputTokens: numOrNull(usage.output_tokens),
        cacheReadTokens: numOrNull(usage.cache_read_input_tokens),
        cacheCreationTokens: numOrNull(usage.cache_creation_input_tokens),
        thinkingTokens: numOrNull(usage.thinking_tokens),
        estimatedTextTokens: 0,
        model: detectedModel,
        timestamp: Date.now(),
      });
    }
  } catch {
    // Non-JSON SSE event line; ignore
  }
}

(function installInterceptor() {
  const w = window as unknown as { __ctmInterceptorInstalled?: boolean };
  if (w.__ctmInterceptorInstalled) return;
  w.__ctmInterceptorInstalled = true;

  const originalFetch = window.fetch.bind(window);

  window.fetch = async function patchedFetch(
    input: RequestInfo | URL,
    init?: RequestInit
  ): Promise<Response> {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const response = await originalFetch(input, init);

    try {
      if (!url.includes('/api/') || !url.includes('chat_conversations')) {
        return response;
      }

      const contentType = response.headers.get('content-type') || '';

      // 1. Conversation history / metadata JSON response
      if (contentType.includes('application/json') && !url.includes('/completion')) {
        const clone = response.clone();
        clone
          .json()
          .then((data) => {
            if (data && typeof data === 'object') {
              handleConversationJson(url, data as Record<string, unknown>);
            }
          })
          .catch(() => {});
        return response;
      }

      // 2. Streaming completion SSE response
      if (
        contentType.includes('text/event-stream') &&
        url.includes('/completion') &&
        response.body
      ) {
        const match = url.match(CONVERSATION_ID_RE);
        const conversationId = match ? match[1] : null;
        if (!conversationId) return response;

        let reqModel: string | null = null;
        if (init?.body && typeof init.body === 'string') {
          try {
            const parsed = JSON.parse(init.body) as Record<string, unknown>;
            if (typeof parsed.model === 'string') reqModel = parsed.model;
          } catch {
            // ignore
          }
        }

        const msgId = `sse-${Date.now()}`;
        const clone = response.clone();
        const reader = clone.body?.getReader();
        if (reader) {
          const decoder = new TextDecoder();
          let buffer = '';
          (async () => {
            try {
              while (true) {
                const { value, done } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split('\n');
                buffer = lines.pop() ?? '';
                for (const line of lines) {
                  if (line.startsWith('data:')) {
                    const dataStr = line.slice(5).trim();
                    if (dataStr && dataStr !== '[DONE]') {
                      handleSseChunk(conversationId, reqModel, dataStr, msgId);
                    }
                  }
                }
              }
            } catch {
              // Stream aborted by user/navigation
            }
          })();
        }
      }
    } catch {
      // Never break Claude's fetch calls
    }

    return response;
  };
})();
