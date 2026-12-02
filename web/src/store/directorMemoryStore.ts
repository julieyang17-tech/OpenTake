/**
 * Cross-Episode Director Memory store backed by localStorage under
 * `opentake.directorMemory.v1`.
 *
 * Important invariants:
 * - Never writes to `localStorage` during initialization, `resetForTest()`, or
 *   component mount/render. Persistence only happens on explicit user mutations.
 * - All stored strings pass through `sanitizeMemoryText` / `deriveSafeEpisodeLabel`
 *   so absolute host file paths never reach browser storage.
 */

import { create } from "zustand";
import {
  decodeDirectorMemory,
  deriveSafeEpisodeLabel,
  DIRECTOR_MEMORY_STORAGE_KEY,
  emptyDirectorMemorySnapshot,
  MAX_DIRECTOR_MEMORY_EPISODES,
  MAX_DIRECTOR_MEMORY_NOTES,
  sanitizeMemoryText,
  summarizeTimelineSegmentsForMemory,
  type DirectorMemoryCategory,
  type DirectorMemoryEntry,
  type DirectorMemorySnapshot,
  type DirectorSeriesProfile,
  type EpisodeDirectorSummary,
} from "../lib/directorMemory";
import type { StylePackId } from "../lib/stylePacks";
import type { Timeline } from "../lib/types";

function readInitialSnapshot(): DirectorMemorySnapshot {
  if (typeof localStorage === "undefined") return emptyDirectorMemorySnapshot();
  try {
    return decodeDirectorMemory(localStorage.getItem(DIRECTOR_MEMORY_STORAGE_KEY));
  } catch {
    return emptyDirectorMemorySnapshot();
  }
}

function persistSnapshot(snapshot: DirectorMemorySnapshot): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(DIRECTOR_MEMORY_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Sandboxed/private browsing can deny storage; keep in-memory state working.
  }
}

function removePersistedSnapshot(): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.removeItem(DIRECTOR_MEMORY_STORAGE_KEY);
  } catch {
    // Ignore storage denial.
  }
}

function snapshotFromState(state: DirectorMemorySnapshot): DirectorMemorySnapshot {
  return {
    version: 1,
    preferredStyleId: state.preferredStyleId,
    includeInPrompts: state.includeInPrompts,
    autoSwitchWorkspaceTools: state.autoSwitchWorkspaceTools,
    seriesProfile: { ...state.seriesProfile },
    notes: [...state.notes],
    recentEpisodes: [...state.recentEpisodes],
  };
}

let memoryIdCounter = 0;
function nextMemoryId(prefix: string): string {
  memoryIdCounter += 1;
  return `${prefix}-${Date.now()}-${memoryIdCounter}`;
}

export interface DirectorMemoryStoreState extends DirectorMemorySnapshot {
  setPreferredStyleId: (styleId: StylePackId | null) => void;
  setIncludeInPrompts: (includeInPrompts: boolean) => void;
  setAutoSwitchWorkspaceTools: (autoSwitchWorkspaceTools: boolean) => void;
  updateSeriesProfile: (patch: Partial<DirectorSeriesProfile>) => void;
  addMemoryNote: (category: DirectorMemoryCategory, text: string) => boolean;
  removeMemoryNote: (id: string) => void;
  saveEpisodeSummary: (input: {
    projectPath: string | null;
    fallbackLabel: string;
    styleId: StylePackId | null;
    timeline: Pick<Timeline, "fps" | "episodeSegments">;
    takeaway: string;
    locale?: "zh-CN" | "en";
  }) => EpisodeDirectorSummary;
  removeEpisodeSummary: (id: string) => void;
  clearAllMemory: () => void;
  reloadFromStorage: () => void;
  resetForTest: () => void;
}

export const useDirectorMemoryStore = create<DirectorMemoryStoreState>((set, get) => ({
  ...readInitialSnapshot(),

  setPreferredStyleId: (preferredStyleId) => {
    const next: DirectorMemorySnapshot = {
      ...snapshotFromState(get()),
      preferredStyleId,
    };
    persistSnapshot(next);
    set(next);
  },

  setIncludeInPrompts: (includeInPrompts) => {
    const next: DirectorMemorySnapshot = {
      ...snapshotFromState(get()),
      includeInPrompts,
    };
    persistSnapshot(next);
    set(next);
  },

  setAutoSwitchWorkspaceTools: (autoSwitchWorkspaceTools) => {
    const next: DirectorMemorySnapshot = {
      ...snapshotFromState(get()),
      autoSwitchWorkspaceTools,
    };
    persistSnapshot(next);
    set(next);
  },

  updateSeriesProfile: (patch) => {
    const current = get().seriesProfile;
    const nextProfile: DirectorSeriesProfile = {
      introFormula:
        patch.introFormula !== undefined
          ? sanitizeMemoryText(patch.introFormula)
          : current.introFormula,
      pacingRule:
        patch.pacingRule !== undefined ? sanitizeMemoryText(patch.pacingRule) : current.pacingRule,
      subtitleAndVisualRule:
        patch.subtitleAndVisualRule !== undefined
          ? sanitizeMemoryText(patch.subtitleAndVisualRule)
          : current.subtitleAndVisualRule,
      audioAndBgmRule:
        patch.audioAndBgmRule !== undefined
          ? sanitizeMemoryText(patch.audioAndBgmRule)
          : current.audioAndBgmRule,
      manualPolishBoundary:
        patch.manualPolishBoundary !== undefined
          ? sanitizeMemoryText(patch.manualPolishBoundary)
          : current.manualPolishBoundary,
    };
    const next: DirectorMemorySnapshot = {
      ...snapshotFromState(get()),
      seriesProfile: nextProfile,
    };
    persistSnapshot(next);
    set(next);
  },

  addMemoryNote: (category, rawText) => {
    const text = sanitizeMemoryText(rawText);
    if (!text) return false;
    const entry: DirectorMemoryEntry = {
      id: nextMemoryId("note"),
      category,
      text,
      updatedAt: Date.now(),
    };
    const nextNotes = [entry, ...get().notes].slice(0, MAX_DIRECTOR_MEMORY_NOTES);
    const next: DirectorMemorySnapshot = {
      ...snapshotFromState(get()),
      notes: nextNotes,
    };
    persistSnapshot(next);
    set(next);
    return true;
  },

  removeMemoryNote: (id) => {
    const nextNotes = get().notes.filter((entry) => entry.id !== id);
    const next: DirectorMemorySnapshot = {
      ...snapshotFromState(get()),
      notes: nextNotes,
    };
    persistSnapshot(next);
    set(next);
  },

  saveEpisodeSummary: (input) => {
    const episodeLabel = deriveSafeEpisodeLabel(input.projectPath, input.fallbackLabel);
    const segmentSummary = summarizeTimelineSegmentsForMemory(
      input.timeline,
      input.locale ?? "zh-CN",
    );
    const takeaway = sanitizeMemoryText(input.takeaway);
    const summary: EpisodeDirectorSummary = {
      id: nextMemoryId("ep"),
      episodeLabel,
      styleId: input.styleId,
      segmentSummary,
      takeaway,
      savedAt: Date.now(),
    };
    const remaining = get().recentEpisodes.filter(
      (existing) => existing.episodeLabel !== episodeLabel,
    );
    const nextEpisodes = [summary, ...remaining].slice(0, MAX_DIRECTOR_MEMORY_EPISODES);
    const next: DirectorMemorySnapshot = {
      ...snapshotFromState(get()),
      recentEpisodes: nextEpisodes,
    };
    persistSnapshot(next);
    set(next);
    return summary;
  },

  removeEpisodeSummary: (id) => {
    const nextEpisodes = get().recentEpisodes.filter((entry) => entry.id !== id);
    const next: DirectorMemorySnapshot = {
      ...snapshotFromState(get()),
      recentEpisodes: nextEpisodes,
    };
    persistSnapshot(next);
    set(next);
  },

  clearAllMemory: () => {
    removePersistedSnapshot();
    set(emptyDirectorMemorySnapshot());
  },

  reloadFromStorage: () => {
    set(readInitialSnapshot());
  },

  resetForTest: () => {
    set(emptyDirectorMemorySnapshot());
  },
}));
