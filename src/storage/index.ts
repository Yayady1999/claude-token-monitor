import {
  DEFAULT_SETTINGS,
  STORAGE_KEY,
  type ExtensionSettings,
  type PersistedState,
} from '../types/index.js';
import { createEmptyState, pruneOldConversations } from '../engine/tracker.js';

export async function loadState(): Promise<PersistedState> {
  try {
    const raw = await chrome.storage.local.get(STORAGE_KEY);
    const data = raw[STORAGE_KEY] as PersistedState | undefined;
    if (!data || typeof data !== 'object') {
      return createEmptyState();
    }
    return {
      ...createEmptyState(),
      ...data,
      settings: {
        ...DEFAULT_SETTINGS,
        ...(data.settings ?? {}),
        thresholds: {
          ...DEFAULT_SETTINGS.thresholds,
          ...(data.settings?.thresholds ?? {}),
        },
      },
      conversations: data.conversations ?? {},
    };
  } catch {
    return createEmptyState();
  }
}

export async function saveState(state: PersistedState): Promise<void> {
  try {
    const pruned: PersistedState = {
      ...state,
      conversations: pruneOldConversations(
        state.conversations,
        state.settings.retentionDays
      ),
    };
    await chrome.storage.local.set({ [STORAGE_KEY]: pruned });
  } catch {
    // Storage quota or context invalidated; fail silently without breaking Claude UI
  }
}

export async function updateSettings(
  patch: Partial<ExtensionSettings>
): Promise<ExtensionSettings> {
  const state = await loadState();
  const nextSettings: ExtensionSettings = {
    ...state.settings,
    ...patch,
    thresholds: {
      ...state.settings.thresholds,
      ...(patch.thresholds ?? {}),
    },
  };
  await saveState({ ...state, settings: nextSettings });
  return nextSettings;
}

export async function resetAllStats(): Promise<PersistedState> {
  const current = await loadState();
  const empty = createEmptyState();
  empty.settings = current.settings;
  await saveState(empty);
  return empty;
}
