/**
 * Project-scoped in-memory lock store for protecting confirmed EpisodeSegments
 * (e.g. an approved episode Intro) from accidental AI edit dispatches.
 *
 * Resets cleanly when switching projects; never writes to localStorage.
 */

import { create } from "zustand";

interface TimelineLockState {
  projectEpoch: number | null;
  projectPath: string | null;
  lockedSegmentIds: string[];
  syncProject: (projectEpoch: number, projectPath: string | null) => void;
  toggleSegmentLock: (segmentId: string) => void;
  setSegmentLocked: (segmentId: string, locked: boolean) => void;
  isSegmentLocked: (segmentId: string) => boolean;
  resetForTest: () => void;
}

export const useTimelineLockStore = create<TimelineLockState>((set, get) => ({
  projectEpoch: null,
  projectPath: null,
  lockedSegmentIds: [],

  syncProject: (projectEpoch, projectPath) =>
    set((state) => {
      if (state.projectEpoch === projectEpoch && state.projectPath === projectPath) {
        return state;
      }
      return {
        projectEpoch,
        projectPath,
        lockedSegmentIds: [],
      };
    }),

  toggleSegmentLock: (segmentId) =>
    set((state) => {
      const exists = state.lockedSegmentIds.includes(segmentId);
      return {
        lockedSegmentIds: exists
          ? state.lockedSegmentIds.filter((id) => id !== segmentId)
          : [...state.lockedSegmentIds, segmentId],
      };
    }),

  setSegmentLocked: (segmentId, locked) =>
    set((state) => {
      const exists = state.lockedSegmentIds.includes(segmentId);
      if (locked && !exists) {
        return { lockedSegmentIds: [...state.lockedSegmentIds, segmentId] };
      }
      if (!locked && exists) {
        return { lockedSegmentIds: state.lockedSegmentIds.filter((id) => id !== segmentId) };
      }
      return state;
    }),

  isSegmentLocked: (segmentId) => get().lockedSegmentIds.includes(segmentId),

  resetForTest: () =>
    set({
      projectEpoch: null,
      projectPath: null,
      lockedSegmentIds: [],
    }),
}));
