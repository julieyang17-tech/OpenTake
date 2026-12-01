/**
 * Compact horizontal segment strip rendered above the timeline tracks when the
 * root timeline has named episode segments. Clicking a segment jumps the
 * playhead to its start and marks its `[startFrame, endFrame)` range.
 */

import { useT } from "../../i18n";
import { formatTimecode } from "../../lib/geometry";
import type { EpisodeSegment } from "../../lib/types";
import { useEditorUiStore } from "../../store/uiStore";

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
  const activeFrame = useEditorUiStore((state) => state.activeFrame);
  const activeSegmentId = useEditorUiStore((state) => state.activeSegmentId);
  const focusEpisodeSegment = useEditorUiStore((state) => state.focusEpisodeSegment);
  const openExportDialogForSegment = useEditorUiStore(
    (state) => state.openExportDialogForSegment,
  );

  if (segments.length === 0) return null;

  const safeFps = Number.isFinite(fps) && fps >= 1 ? Math.trunc(fps) : 30;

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
    </div>
  );
}
