/**
 * Project-scoped in-memory store for:
 * - Locking confirmed EpisodeSegments (e.g. an approved Intro) against AI edits
 * - Locking individual Timeline Tracks against AI edits
 * - Manual raw-media screening tags (`steady` / `shaky` / `introCandidate` / `broll`)
 *
 * Resets cleanly when switching projects; never writes to localStorage.
 */

import { create } from "zustand";

export type MediaScreeningTag = "steady" | "shaky" | "introCandidate" | "broll";

interface TimelineLockState {
  projectEpoch: number | null;
  projectPath: string | null;
  lockedSegmentIds: string[];
  lockedTrackIds: string[];
  mediaTags: Record<string, MediaScreeningTag[]>;
  syncProject: (projectEpoch: number, projectPath: string | null) => void;
  toggleSegmentLock: (segmentId: string) => void;
  setSegmentLocked: (segmentId: string, locked: boolean) => void;
  isSegmentLocked: (segmentId: string) => boolean;
  toggleTrackLock: (trackId: string) => void;
  isTrackLocked: (trackId: string) => boolean;
  toggleMediaTag: (mediaId: string, tag: MediaScreeningTag) => void;
  getMediaTags: (mediaId: string) => MediaScreeningTag[];
  resetForTest: () => void;
}

export const useTimelineLockStore = create<TimelineLockState>((set, get) => ({
  projectEpoch: null,
  projectPath: null,
  lockedSegmentIds: [],
  lockedTrackIds: [],
  mediaTags: {},

  syncProject: (projectEpoch, projectPath) =>
    set((state) => {
      if (state.projectEpoch === projectEpoch && state.projectPath === projectPath) {
        return state;
      }
      return {
        projectEpoch,
        projectPath,
        lockedSegmentIds: [],
        lockedTrackIds: [],
        mediaTags: {},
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

  toggleTrackLock: (trackId) =>
    set((state) => {
      const exists = state.lockedTrackIds.includes(trackId);
      return {
        lockedTrackIds: exists
          ? state.lockedTrackIds.filter((id) => id !== trackId)
          : [...state.lockedTrackIds, trackId],
      };
    }),

  isTrackLocked: (trackId) => get().lockedTrackIds.includes(trackId),

  toggleMediaTag: (mediaId, tag) =>
    set((state) => {
      const current = state.mediaTags[mediaId] ?? [];
      const exists = current.includes(tag);
      let nextTags = exists ? current.filter((t) => t !== tag) : [...current, tag];
      // Steady and shaky are mutually exclusive for clarity.
      if (!exists && tag === "steady") {
        nextTags = nextTags.filter((t) => t !== "shaky");
      } else if (!exists && tag === "shaky") {
        nextTags = nextTags.filter((t) => t !== "steady");
      }
      return {
        mediaTags: {
          ...state.mediaTags,
          [mediaId]: nextTags,
        },
      };
    }),

  getMediaTags: (mediaId) => get().mediaTags[mediaId] ?? [],

  resetForTest: () =>
    set({
      projectEpoch: null,
      projectPath: null,
      lockedSegmentIds: [],
      lockedTrackIds: [],
      mediaTags: {},
    }),
}));
