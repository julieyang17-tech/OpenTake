/**
 * Compact horizontal segment & range-lock bar rendered above the timeline tracks
 * when the root timeline has named episode segments, a marked I/O range, or
 * selected clips.
 *
 * Provides:
 * - Clickable segment jump/mark pills + per-segment Lock/Unlock toggle + single-segment export
 * - One-click "Range-Locked AI Patch" button for the current selection or marked range
 * - One-click "Slot Swap" mode toggle for dragging replacement media onto existing clip slots
 */

import { Lock, Unlock } from "lucide-react";
import { useT } from "../../i18n";
import { formatTimecode } from "../../lib/geometry";
import { buildRangeLockedAiPrompt } from "../../lib/rangeLockedPatch";
import { validRange } from "../../lib/timelineRange";
import type { EpisodeSegment } from "../../lib/types";
import { useChatStore } from "../../store/chatStore";
import { useDirectorMemoryStore } from "../../store/directorMemoryStore";
import { useDirectorStore } from "../../store/directorStore";
import { useProjectStore } from "../../store/projectStore";
import { useTimelineLockStore } from "../../store/timelineLockStore";
import { useEditorUiStore } from "../../store/uiStore";
import { Icon } from "../ui/Icon";

export function TimelineSegmentStrip({
  segments,
  fps,
  hasClips,
}: {
  segments: readonly EpisodeSegment[];
  fps: number;
  hasClips: boolean;
}) {
  const t = useT();
  const locale: "zh-CN" | "en" = t("director.title") === "AI Director flow" ? "en" : "zh-CN";
  const timeline = useProjectStore((state) => state.timeline);
  const activeFrame = useEditorUiStore((state) => state.activeFrame);
  const activeSegmentId = useEditorUiStore((state) => state.activeSegmentId);
  const selectedClipIds = useEditorUiStore((state) => state.selectedClipIds);
  const selectedTimelineRange = useEditorUiStore((state) => state.selectedTimelineRange);
  const focusEpisodeSegment = useEditorUiStore((state) => state.focusEpisodeSegment);
  const openExportDialogForSegment = useEditorUiStore(
    (state) => state.openExportDialogForSegment,
  );
  const slotSwapMode = useEditorUiStore((state) => state.slotSwapMode);
  const toggleSlotSwapMode = useEditorUiStore((state) => state.toggleSlotSwapMode);
  const pushToast = useEditorUiStore((state) => state.pushToast);

  const lockedSegmentIds = useTimelineLockStore((state) => state.lockedSegmentIds);
  const lockedTrackIds = useTimelineLockStore((state) => state.lockedTrackIds);
  const toggleSegmentLock = useTimelineLockStore((state) => state.toggleSegmentLock);

  const hasMarkedRange = validRange(selectedTimelineRange) !== null;
  const hasSelection = selectedClipIds.size > 0;
  if (segments.length === 0 && !hasMarkedRange && !hasSelection) return null;

  const safeFps = Number.isFinite(fps) && fps >= 1 ? Math.trunc(fps) : 30;

  const handleRangeLockedAi = () => {
    const result = buildRangeLockedAiPrompt({
      timeline,
      selectedClipIds,
      selectedTimelineRange,
      lockedSegmentIds,
      lockedTrackIds,
      styleHint: useDirectorStore.getState().styleHint,
      memory: useDirectorMemoryStore.getState(),
      locale,
    });
    if (!result.ok) {
      if (result.reason === "locked") {
        pushToast(
          t("rangePatch.blockedLocked", {
            names: (result.lockedSegmentNames ?? []).join("、"),
          }),
        );
      } else {
        pushToast(t("rangePatch.needTarget"));
      }
      return;
    }
    useChatStore.getState().setComposerDraft(result.prompt);
    const ui = useEditorUiStore.getState();
    if (!ui.agentPanelVisible) ui.toggleAgentPanel();
  };

  return (
    <div
      role="region"
      aria-label={t("segments.stripLabel")}
      data-testid="timeline-segment-strip"
      style={{
        flex: "0 0 auto",
        minHeight: 28,
        display: "flex",
        alignItems: "center",
        gap: 6,
        padding: "3px 10px",
        overflowX: "auto",
        borderBottom: "var(--bw-thin) solid var(--border-primary)",
        background: "var(--bg-surface)",
      }}
    >
      {segments.map((segment) => {
        const containsPlayhead =
          activeFrame >= segment.startFrame && activeFrame < segment.endFrame;
        const active = activeSegmentId === segment.id || containsPlayhead;
        const locked = lockedSegmentIds.includes(segment.id);
        const timeRange = `${formatTimecode(segment.startFrame, safeFps)}–${formatTimecode(segment.endFrame, safeFps)}`;
        return (
          <div
            key={segment.id}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              flex: "0 0 auto",
            }}
          >
            <button
              type="button"
              data-timeline-segment-id={segment.id}
              aria-pressed={active}
              onClick={() => focusEpisodeSegment(segment)}
              style={{
                minHeight: 24,
                padding: "2px 8px",
                borderRadius: "var(--radius-sm)",
                border: active
                  ? "var(--bw-thin) solid var(--accent-primary)"
                  : "var(--bw-thin) solid var(--border-primary)",
                background: active ? "var(--bg-elevated)" : "var(--bg-raised)",
                color: "var(--text-primary)",
                fontSize: "var(--fs-xs)",
                cursor: "pointer",
                whiteSpace: "nowrap",
              }}
            >
              {t(`segments.role.${segment.role}`)} · {segment.name} ({timeRange})
            </button>
            <button
              type="button"
              data-segment-lock-id={segment.id}
              aria-pressed={locked}
              aria-label={
                locked
                  ? t("rangePatch.unlockSegment", { name: segment.name })
                  : t("rangePatch.lockSegment", { name: segment.name })
              }
              title={
                locked
                  ? t("rangePatch.unlockSegment", { name: segment.name })
                  : t("rangePatch.lockSegment", { name: segment.name })
              }
              onClick={() => toggleSegmentLock(segment.id)}
              style={{
                minHeight: 24,
                padding: "2px 6px",
                borderRadius: "var(--radius-xs-sm)",
                border: locked
                  ? "var(--bw-thin) solid var(--accent-primary)"
                  : "var(--bw-thin) solid var(--border-primary)",
                background: locked ? "var(--bg-elevated)" : "var(--bg-base)",
                color: locked ? "var(--text-primary)" : "var(--text-secondary)",
                fontSize: "var(--fs-xs)",
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 3,
                whiteSpace: "nowrap",
              }}
            >
              <Icon icon={locked ? Lock : Unlock} size={11} />
            </button>
            {hasClips ? (
              <button
                type="button"
                aria-label={`${t("segments.export")}: ${segment.name}`}
                onClick={() => openExportDialogForSegment(segment.id)}
                style={{
                  minHeight: 24,
                  padding: "2px 6px",
                  borderRadius: "var(--radius-xs-sm)",
                  border: "var(--bw-thin) solid var(--border-primary)",
                  background: "var(--bg-base)",
                  color: "var(--text-secondary)",
                  fontSize: "var(--fs-xs)",
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                }}
              >
                {t("segments.export")}
              </button>
            ) : null}
          </div>
        );
      })}

      <div style={{ flex: 1, minWidth: 8 }} />

      {(hasSelection || hasMarkedRange) ? (
        <button
          type="button"
          data-testid="range-locked-ai-btn"
          onClick={handleRangeLockedAi}
          style={{
            minHeight: 24,
            padding: "2px 8px",
            borderRadius: "var(--radius-sm)",
            border: "var(--bw-thin) solid var(--accent-primary)",
            background: "var(--bg-elevated)",
            color: "var(--text-primary)",
            fontSize: "var(--fs-xs)",
            cursor: "pointer",
            whiteSpace: "nowrap",
            flex: "0 0 auto",
          }}
        >
          {t("rangePatch.askAiScoped")}
        </button>
      ) : null}

      {hasClips ? (
        <button
          type="button"
          data-testid="slot-swap-mode-toggle"
          aria-pressed={slotSwapMode}
          title={t("slotSwap.toggleHint")}
          onClick={toggleSlotSwapMode}
          style={{
            minHeight: 24,
            padding: "2px 8px",
            borderRadius: "var(--radius-sm)",
            border: slotSwapMode
              ? "var(--bw-thin) solid var(--accent-primary)"
              : "var(--bw-thin) solid var(--border-primary)",
            background: slotSwapMode ? "var(--bg-elevated)" : "var(--bg-base)",
            color: slotSwapMode ? "var(--text-primary)" : "var(--text-secondary)",
            fontSize: "var(--fs-xs)",
            cursor: "pointer",
            whiteSpace: "nowrap",
            flex: "0 0 auto",
          }}
        >
          {slotSwapMode ? t("slotSwap.modeOn") : t("slotSwap.modeOff")}
        </button>
      ) : null}
    </div>
  );
}
