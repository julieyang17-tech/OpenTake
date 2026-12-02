/**
 * Thin imperative actions bridging pure Style Pack presets (`stylePacks.ts`) to
 * editor UI tool switching (`uiStore`) and existing undoable `editActions`.
 */

import { resolveTransitionPair } from "../components/media/TransitionTab";
import { isTauri } from "./api";
import type { EpisodeSegment } from "./types";
import * as edit from "../store/editActions";
import { forceRefresh } from "../store/sync";
import { useEditorUiStore } from "../store/uiStore";
import {
  buildStylePackTitleEntry,
  getStylePack,
  resolvePresetTargetClips,
  transitionFramesForPack,
  type StylePackId,
  type StylePackQuickTool,
} from "./stylePacks";

/**
 * Sync the editor's active tool mode and inspector tab to a concrete Style Pack
 * without popping open hidden side panels unexpectedly.
 */
export function syncStylePackWorkspaceTools(packId: StylePackId): void {
  const pack = getStylePack(packId);
  if (!pack) return;
  const ui = useEditorUiStore.getState();
  ui.setToolMode(pack.defaultToolMode);
  ui.setInspectorTab(pack.defaultInspectorTab);
}

/**
 * Explicitly switch the editor workspace to one of the Style Pack's quick tools
 * (tool mode + target media/inspector panels & tabs).
 */
export function activateStylePackQuickTool(tool: StylePackQuickTool): void {
  const ui = useEditorUiStore.getState();
  ui.setToolMode(tool.toolMode);
  if (tool.openMediaPanel && !ui.mediaPanelVisible) {
    ui.toggleMediaPanel();
  }
  if (tool.mediaTab) {
    ui.setMediaTab(tool.mediaTab);
  }
  if (tool.mediaSubTab) {
    ui.setMediaSubTab(tool.mediaSubTab);
  }
  if (tool.openInspectorPanel && !ui.inspectorPanelVisible) {
    ui.toggleInspectorPanel();
  }
  if (tool.inspectorTab) {
    ui.setInspectorTab(tool.inspectorTab);
  }
}

/** Insert a styled title card at the playhead using the active Style Pack preset. */
export async function insertStylePackTitleCard(
  packId: StylePackId,
  locale: "zh-CN" | "en",
  customText?: string,
): Promise<{ addedClipIds: string[] }> {
  const pack = getStylePack(packId);
  if (!pack) return { addedClipIds: [] };
  const ui = useEditorUiStore.getState();
  const timeline = edit.currentTimeline();
  const entry = buildStylePackTitleEntry(pack, ui.activeFrame, timeline.fps, locale, customText);
  const result = await edit.addTextsAutoTrack([entry]);
  if (isTauri) await forceRefresh();
  const addedClipIds = result?.affectedClipIds ?? [];
  if (addedClipIds.length > 0) {
    ui.selectClips(new Set(addedClipIds));
  }
  return { addedClipIds };
}

/**
 * Apply the Style Pack's caption typography preset to selected text clips,
 * active-segment text clips, or caption clips — always respecting `protectedFields`.
 */
export async function applyStylePackCaptionStyle(
  packId: StylePackId,
  segment: EpisodeSegment | null,
): Promise<{ count: number }> {
  const pack = getStylePack(packId);
  if (!pack) return { count: 0 };
  const ui = useEditorUiStore.getState();
  const targets = resolvePresetTargetClips({
    timeline: edit.currentTimeline(),
    selectedClipIds: ui.selectedClipIds,
    segment,
    kind: "text",
  });
  if (targets.length === 0) return { count: 0 };
  await edit.setClipProperties(
    targets.map((clip) => clip.id),
    {
      textStylePatch: structuredClone(pack.captionPreset.textStylePatch),
      respectProtectedFields: true,
    },
  );
  return { count: targets.length };
}

/**
 * Apply the Style Pack's color grade preset to selected visual clips or visual
 * clips overlapping the active EpisodeSegment.
 */
export async function applyStylePackColorGrade(
  packId: StylePackId,
  segment: EpisodeSegment | null,
): Promise<{ count: number }> {
  const pack = getStylePack(packId);
  if (!pack) return { count: 0 };
  const ui = useEditorUiStore.getState();
  const targets = resolvePresetTargetClips({
    timeline: edit.currentTimeline(),
    selectedClipIds: ui.selectedClipIds,
    segment,
    kind: "visual",
  });
  if (targets.length === 0) return { count: 0 };
  await edit.setColorGrade(
    targets.map((clip) => clip.id),
    structuredClone(pack.colorGradePreset),
  );
  return { count: targets.length };
}

/** Apply the Style Pack's cross-dissolve duration preset to the selected cut pair. */
export async function applyStylePackTransition(
  packId: StylePackId,
): Promise<{ applied: boolean; durationFrames: number }> {
  const pack = getStylePack(packId);
  if (!pack) return { applied: false, durationFrames: 0 };
  const ui = useEditorUiStore.getState();
  const timeline = edit.currentTimeline();
  const pair = resolveTransitionPair(timeline, ui.selectedClipIds);
  if (!pair) return { applied: false, durationFrames: 0 };
  const durationFrames = transitionFramesForPack(pack, timeline.fps, pair.maximumDurationFrames);
  await edit.setTransition(pair.from.id, pair.to.id, pack.transitionPreset.kind, durationFrames);
  return { applied: true, durationFrames };
}
