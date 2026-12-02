/**
 * In-memory, project-scoped runtime state for the AI Director workflow.
 * Never persisted to localStorage so private project/media metadata stays out
 * of browser storage.
 */

import { create } from "zustand";
import type {
  DirectorMediaScope,
  DirectorStage,
  DirectorStyleId,
} from "../lib/directorWorkflow";
import { isConcreteStylePackId } from "../lib/stylePacks";
import { syncStylePackWorkspaceTools } from "../lib/stylePackActions";
import { useDirectorMemoryStore } from "./directorMemoryStore";

interface DirectorStoreState {
  projectEpoch: number | null;
  projectPath: string | null;
  expanded: boolean;
  stage: DirectorStage;
  styleHint: DirectorStyleId;
  mediaScope: DirectorMediaScope;
  workbenchSelectedIds: string[];
  episodeNote: string;
  targetSegmentId: string;
  syncProject: (projectEpoch: number, projectPath: string | null) => void;
  setExpanded: (expanded: boolean) => void;
  setStage: (stage: DirectorStage) => void;
  setStyleHint: (styleHint: DirectorStyleId) => void;
  selectStylePack: (styleHint: DirectorStyleId) => void;
  setMediaScope: (mediaScope: DirectorMediaScope) => void;
  setWorkbenchSelectedIds: (ids: string[]) => void;
  setEpisodeNote: (episodeNote: string) => void;
  setTargetSegmentId: (targetSegmentId: string) => void;
  prepareFromWorkbench: (selectedIds: string[]) => void;
  prepareSegmentExecution: (segmentId: string) => void;
  resetForTest: () => void;
}

const INITIAL_PROJECT_STATE = {
  stage: "watch" as DirectorStage,
  styleHint: "auto" as DirectorStyleId,
  mediaScope: "all" as DirectorMediaScope,
  workbenchSelectedIds: [] as string[],
  episodeNote: "",
  targetSegmentId: "",
};

export const useDirectorStore = create<DirectorStoreState>((set) => ({
  projectEpoch: null,
  projectPath: null,
  expanded: true,
  ...INITIAL_PROJECT_STATE,

  syncProject: (projectEpoch, projectPath) =>
    set((state) => {
      if (state.projectEpoch === projectEpoch && state.projectPath === projectPath) {
        return state;
      }
      const memory = useDirectorMemoryStore.getState();
      const carriedStyle: DirectorStyleId = memory.preferredStyleId ?? "auto";
      if (memory.preferredStyleId && memory.autoSwitchWorkspaceTools) {
        syncStylePackWorkspaceTools(memory.preferredStyleId);
      }
      return {
        ...state,
        projectEpoch,
        projectPath,
        ...INITIAL_PROJECT_STATE,
        styleHint: carriedStyle,
      };
    }),
  setExpanded: (expanded) => set({ expanded }),
  setStage: (stage) => set({ stage }),
  setStyleHint: (styleHint) => set({ styleHint }),
  selectStylePack: (styleHint) => {
    set({ styleHint });
    if (
      isConcreteStylePackId(styleHint) &&
      useDirectorMemoryStore.getState().autoSwitchWorkspaceTools
    ) {
      syncStylePackWorkspaceTools(styleHint);
    }
  },
  setMediaScope: (mediaScope) => set({ mediaScope }),
  setWorkbenchSelectedIds: (workbenchSelectedIds) => set({ workbenchSelectedIds }),
  setEpisodeNote: (episodeNote) => set({ episodeNote }),
  setTargetSegmentId: (targetSegmentId) => set({ targetSegmentId }),
  prepareFromWorkbench: (selectedIds) =>
    set({
      expanded: true,
      stage: "watch",
      workbenchSelectedIds: [...selectedIds],
      mediaScope: selectedIds.length > 0 ? "selected" : "all",
    }),
  prepareSegmentExecution: (segmentId) =>
    set({
      expanded: true,
      stage: "execute",
      targetSegmentId: segmentId,
    }),
  resetForTest: () =>
    set({
      projectEpoch: null,
      projectPath: null,
      expanded: true,
      ...INITIAL_PROJECT_STATE,
    }),
}));
