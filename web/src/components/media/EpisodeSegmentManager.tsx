/**
 * Episode segment management controls. Lets the user create, rename, re-range,
 * locate, delete, single-segment export, and scope AI edits to named intro /
 * main sections (`upsertEpisodeSegment` / `removeEpisodeSegment`).
 */

import { useMemo, useState } from "react";
import { useT } from "../../i18n";
import { buildDirectorScopedExecutePrompt } from "../../lib/directorWorkflow";
import {
  formatSegmentRangeSummary,
  mainSegmentDurationStatus,
  nextEpisodeSegmentId,
  orderedEpisodeSegments,
  suggestEpisodeSegmentDraft,
  validateEpisodeSegmentDraft,
} from "../../lib/episodeSegments";
import { totalFrames } from "../../lib/geometry";
import { validRange } from "../../lib/timelineRange";
import type { EpisodeSegment, EpisodeSegmentRole } from "../../lib/types";
import { useChatStore } from "../../store/chatStore";
import { useDirectorMemoryStore } from "../../store/directorMemoryStore";
import { useDirectorStore } from "../../store/directorStore";
import * as edit from "../../store/editActions";
import { useProjectStore } from "../../store/projectStore";
import { useTimelineLockStore } from "../../store/timelineLockStore";
import { useEditorUiStore } from "../../store/uiStore";

const compactButtonStyle = {
  minHeight: 24,
  padding: "2px 6px",
  borderRadius: "var(--radius-xs-sm)",
  border: "var(--bw-thin) solid var(--border-primary)",
  background: "var(--bg-raised)",
  color: "var(--text-primary)",
  fontSize: "var(--fs-xs)",
  cursor: "pointer",
} as const;

export function EpisodeSegmentManager() {
  const t = useT();
  const timeline = useProjectStore((state) => state.timeline);
  const compatibilityReadOnly = useProjectStore((state) => state.compatibilityReadOnly);
  const activeFrame = useEditorUiStore((state) => state.activeFrame);
  const selectedTimelineRange = useEditorUiStore((state) => state.selectedTimelineRange);
  const activeSegmentId = useEditorUiStore((state) => state.activeSegmentId);
  const focusEpisodeSegment = useEditorUiStore((state) => state.focusEpisodeSegment);
  const openExportDialogForSegment = useEditorUiStore(
    (state) => state.openExportDialogForSegment,
  );

  const segments = useMemo(() => orderedEpisodeSegments(timeline), [timeline]);
  const hasClips = useMemo(
    () => timeline.tracks.some((track) => track.clips.length > 0),
    [timeline.tracks],
  );
  const markedRange = useMemo(
    () => validRange(selectedTimelineRange),
    [selectedTimelineRange],
  );

  const initialDraft = useMemo(
    () =>
      suggestEpisodeSegmentDraft(timeline, selectedTimelineRange, {
        introName: t("segments.role.intro"),
        mainPrefix: t("segments.role.main"),
      }),
    // Seed initial form once on mount; explicit quick-fill buttons update on demand.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState(initialDraft.name);
  const [role, setRole] = useState<EpisodeSegmentRole>(initialDraft.role);
  const [startInput, setStartInput] = useState(String(initialDraft.startFrame));
  const [endInput, setEndInput] = useState(String(initialDraft.endFrame));
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const editingSegment = editingId
    ? segments.find((segment) => segment.id === editingId) ?? null
    : null;

  const resetToNextSuggested = (nextSegments: EpisodeSegment[] = segments) => {
    const suggested = suggestEpisodeSegmentDraft(
      { ...timeline, episodeSegments: nextSegments },
      selectedTimelineRange,
      {
        introName: t("segments.role.intro"),
        mainPrefix: t("segments.role.main"),
      },
    );
    setEditingId(null);
    setName(suggested.name);
    setRole(suggested.role);
    setStartInput(String(suggested.startFrame));
    setEndInput(String(suggested.endFrame));
  };

  const beginEdit = (segment: EpisodeSegment) => {
    setEditingId(segment.id);
    setName(segment.name);
    setRole(segment.role);
    setStartInput(String(segment.startFrame));
    setEndInput(String(segment.endFrame));
    setErrorMessage(null);
    setStatusMessage(null);
  };

  const fillFromMarkedRange = () => {
    if (!markedRange) return;
    setStartInput(String(markedRange.startFrame));
    setEndInput(String(markedRange.endFrame));
    setErrorMessage(null);
  };

  const fillAfterLastToEnd = () => {
    const others = editingId
      ? segments.filter((segment) => segment.id !== editingId)
      : segments;
    const start = others.reduce((maxEnd, segment) => Math.max(maxEnd, segment.endFrame), 0);
    const tlEnd = totalFrames(timeline);
    const fallbackEnd =
      start +
      (role === "intro"
        ? 5 * Math.max(1, timeline.fps)
        : role === "outro"
          ? 20 * Math.max(1, timeline.fps)
          : 4 * 60 * Math.max(1, timeline.fps));
    setStartInput(String(start));
    setEndInput(String(tlEnd > start ? tlEnd : fallbackEnd));
    setErrorMessage(null);
  };

  const handleSave = async () => {
    if (busy || compatibilityReadOnly) return;
    const parsedStart = Number(startInput);
    const parsedEnd = Number(endInput);
    const segmentId = editingId ?? nextEpisodeSegmentId(role, segments);
    const validation = validateEpisodeSegmentDraft(
      {
        id: segmentId,
        name,
        role,
        startFrame: parsedStart,
        endFrame: parsedEnd,
      },
      segments,
    );
    if (!validation.ok) {
      setStatusMessage(null);
      if (validation.reason === "emptyName" || validation.reason === "emptyId") {
        setErrorMessage(t("segments.error.emptyName"));
      } else if (validation.reason === "overlap") {
        setErrorMessage(
          t("segments.error.overlap", { name: validation.conflict?.name ?? "" }),
        );
      } else {
        setErrorMessage(t("segments.error.invalidRange"));
      }
      return;
    }

    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await edit.upsertEpisodeSegment(validation.segment);
      const nextSegments = [
        ...segments.filter((segment) => segment.id !== validation.segment.id),
        validation.segment,
      ].sort((left, right) => left.startFrame - right.startFrame || left.id.localeCompare(right.id));
      setStatusMessage(t("segments.saved", { name: validation.segment.name }));
      resetToNextSuggested(nextSegments);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (segment: EpisodeSegment) => {
    if (busy || compatibilityReadOnly) return;
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await edit.removeEpisodeSegment(segment.id);
      if (editingId === segment.id) {
        resetToNextSuggested(segments.filter((item) => item.id !== segment.id));
      }
      if (activeSegmentId === segment.id) {
        useEditorUiStore.getState().setActiveSegmentId(null);
      }
      setStatusMessage(t("segments.removed", { name: segment.name }));
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const handleAskAi = (segment: EpisodeSegment) => {
    if (useTimelineLockStore.getState().isSegmentLocked(segment.id)) {
      setErrorMessage(t("rangePatch.segmentLockedNotice", { name: segment.name }));
      return;
    }
    const director = useDirectorStore.getState();
    director.prepareSegmentExecution(segment.id);
    const locale: "zh-CN" | "en" = t("director.title") === "AI Director flow" ? "en" : "zh-CN";
    useChatStore.getState().setComposerDraft(
      buildDirectorScopedExecutePrompt({
        segment,
        fps: timeline.fps,
        styleHint: director.styleHint,
        episodeNote: director.episodeNote,
        memory: useDirectorMemoryStore.getState(),
        locale,
      }),
    );
    const ui = useEditorUiStore.getState();
    ui.focusEpisodeSegment(segment);
    if (!ui.agentPanelVisible) ui.toggleAgentPanel();
  };

  const draftStart = Number(startInput);
  const draftEnd = Number(endInput);
  const draftDurationStatus = mainSegmentDurationStatus(role, draftStart, draftEnd, timeline.fps);

  return (
    <section
      aria-label={t("segments.title")}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 6,
        paddingTop: 8,
        marginTop: 4,
        borderTop: "var(--bw-thin) solid var(--border-primary)",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
        <strong style={{ fontSize: "var(--fs-sm)" }}>
          {t("segments.title")} ({segments.length})
        </strong>
      </div>
      <p
        style={{
          margin: 0,
          fontSize: "var(--fs-xs)",
          color: "var(--text-tertiary)",
          lineHeight: 1.4,
        }}
      >
        {t("segments.rule")}
      </p>

      {segments.length === 0 ? (
        <p style={{ margin: 0, fontSize: "var(--fs-xs)", color: "var(--text-secondary)" }}>
          {t("segments.empty")}
        </p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {segments.map((segment, index) => {
            const previous = index > 0 ? segments[index - 1] : null;
            const contiguous = previous !== null && previous.endFrame === segment.startFrame;
            const isSelected = activeSegmentId === segment.id;
            const durationStatus = mainSegmentDurationStatus(
              segment.role,
              segment.startFrame,
              segment.endFrame,
              timeline.fps,
            );
            return (
              <div
                key={segment.id}
                data-episode-segment-id={segment.id}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 4,
                  padding: "6px 8px",
                  borderRadius: "var(--radius-sm)",
                  border: isSelected
                    ? "var(--bw-thin) solid var(--accent-primary)"
                    : "var(--bw-thin) solid var(--border-primary)",
                  background: "var(--bg-surface)",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  <span
                    style={{
                      fontSize: "var(--fs-xs)",
                      padding: "1px 5px",
                      borderRadius: "var(--radius-xs-sm)",
                      background: "var(--bg-raised)",
                      color: "var(--text-primary)",
                      fontWeight: "var(--fw-medium)",
                    }}
                  >
                    {t(`segments.role.${segment.role}`)}
                  </span>
                  <span style={{ fontSize: "var(--fs-xs)", fontWeight: 600 }}>
                    {segment.name}
                  </span>
                  {contiguous ? (
                    <span style={{ fontSize: "var(--fs-xs)", color: "var(--text-tertiary)" }}>
                      · {t("segments.contiguous")}
                    </span>
                  ) : null}
                </div>
                <div style={{ fontSize: "var(--fs-xs)", color: "var(--text-secondary)" }}>
                  {formatSegmentRangeSummary(segment, timeline.fps)}
                </div>
                {durationStatus ? (
                  <div style={{ fontSize: "var(--fs-xs)", color: "var(--text-tertiary)" }}>
                    {durationStatus === "inRange"
                      ? t("segments.hintMainInRange")
                      : t("segments.hintMainAdvisory")}
                  </div>
                ) : null}
                <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                  <button
                    type="button"
                    style={compactButtonStyle}
                    onClick={() => focusEpisodeSegment(segment)}
                  >
                    {t("segments.locate")}
                  </button>
                  <button
                    type="button"
                    style={compactButtonStyle}
                    disabled={busy || compatibilityReadOnly}
                    onClick={() => beginEdit(segment)}
                  >
                    {t("segments.edit")}
                  </button>
                  <button
                    type="button"
                    style={compactButtonStyle}
                    disabled={!hasClips}
                    onClick={() => openExportDialogForSegment(segment.id)}
                  >
                    {t("segments.export")}
                  </button>
                  <button
                    type="button"
                    style={compactButtonStyle}
                    onClick={() => handleAskAi(segment)}
                  >
                    {t("segments.askAi")}
                  </button>
                  <button
                    type="button"
                    style={compactButtonStyle}
                    disabled={busy || compatibilityReadOnly}
                    onClick={() => void handleRemove(segment)}
                  >
                    {t("segments.remove")}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {editingSegment ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 6,
            fontSize: "var(--fs-xs)",
            color: "var(--text-secondary)",
          }}
        >
          <span>{t("segments.editing", { name: editingSegment.name })}</span>
          <button
            type="button"
            style={compactButtonStyle}
            onClick={() => resetToNextSuggested()}
          >
            {t("segments.cancelEdit")}
          </button>
        </div>
      ) : null}

      <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 6 }}>
        <label style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: "var(--fs-xs)" }}>
          {t("segments.name")}
          <input
            aria-label={t("segments.name")}
            value={name}
            disabled={busy || compatibilityReadOnly}
            onChange={(event) => setName(event.target.value)}
            placeholder={
              role === "intro"
                ? t("segments.namePlaceholderIntro")
                : role === "outro"
                  ? t("segments.namePlaceholderOutro")
                  : t("segments.namePlaceholderMain")
            }
          />
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: "var(--fs-xs)" }}>
          {t("segments.role")}
          <select
            aria-label={t("segments.role")}
            value={role}
            disabled={busy || compatibilityReadOnly}
            onChange={(event) => setRole(event.target.value as EpisodeSegmentRole)}
          >
            <option value="intro">{t("segments.role.intro")}</option>
            <option value="main">{t("segments.role.main")}</option>
            <option value="outro">{t("segments.role.outro")}</option>
          </select>
        </label>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
        <label style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: "var(--fs-xs)" }}>
          {t("segments.startFrame")}
          <input
            aria-label={t("segments.startFrame")}
            type="number"
            min={0}
            step={1}
            value={startInput}
            disabled={busy || compatibilityReadOnly}
            onChange={(event) => setStartInput(event.target.value)}
          />
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: "var(--fs-xs)" }}>
          {t("segments.endFrame")}
          <input
            aria-label={t("segments.endFrame")}
            type="number"
            min={1}
            step={1}
            value={endInput}
            disabled={busy || compatibilityReadOnly}
            onChange={(event) => setEndInput(event.target.value)}
          />
        </label>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
        <button
          type="button"
          style={compactButtonStyle}
          disabled={!markedRange || busy || compatibilityReadOnly}
          onClick={fillFromMarkedRange}
        >
          {t("segments.useRange")}
        </button>
        <button
          type="button"
          style={compactButtonStyle}
          disabled={busy || compatibilityReadOnly}
          onClick={fillAfterLastToEnd}
        >
          {t("segments.useAfterLast")}
        </button>
        <button
          type="button"
          style={compactButtonStyle}
          disabled={busy || compatibilityReadOnly}
          onClick={() => {
            setStartInput(String(Math.max(0, Math.round(activeFrame))));
            setErrorMessage(null);
          }}
        >
          {t("segments.setStartPlayhead")}
        </button>
        <button
          type="button"
          style={compactButtonStyle}
          disabled={busy || compatibilityReadOnly}
          onClick={() => {
            setEndInput(String(Math.max(1, Math.round(activeFrame))));
            setErrorMessage(null);
          }}
        >
          {t("segments.setEndPlayhead")}
        </button>
      </div>

      {draftDurationStatus ? (
        <p style={{ margin: 0, fontSize: "var(--fs-xs)", color: "var(--text-tertiary)" }}>
          {draftDurationStatus === "inRange"
            ? t("segments.hintMainInRange")
            : t("segments.hintMainAdvisory")}
        </p>
      ) : null}

      <button
        type="button"
        style={compactButtonStyle}
        disabled={busy || compatibilityReadOnly}
        onClick={() => void handleSave()}
      >
        {editingId ? t("segments.update") : t("segments.create")}
      </button>

      {errorMessage ? (
        <p role="alert" style={{ margin: 0, fontSize: "var(--fs-xs)", color: "var(--accent-danger, #ff6b6b)" }}>
          {errorMessage}
        </p>
      ) : null}
      {statusMessage ? (
        <p role="status" style={{ margin: 0, fontSize: "var(--fs-xs)", color: "var(--text-secondary)" }}>
          {statusMessage}
        </p>
      ) : null}
    </section>
  );
}
