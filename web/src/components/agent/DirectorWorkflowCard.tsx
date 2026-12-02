/**
 * Collapsible 3-stage AI Director Workflow bar rendered inside AgentPanel:
 *  1. Watch raw footage first (read-only inspect_media / transcript review)
 *  2. Discuss & lock style (Cozy Vlog vs Knowledge / Talking-Head) and narrative
 *  3. Execute inside one chosen named EpisodeSegment (`editScope.segmentId`)
 *
 * Uses no <textarea> and no role="tab" so AgentPanel's composer and session-tab
 * accessibility contracts remain unchanged.
 */

import { useMemo } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useT } from "../../i18n";
import {
  buildDirectorDiscussPrompt,
  buildDirectorScopedExecutePrompt,
  buildDirectorWatchPrompt,
  deriveDirectorInspectionState,
  inspectableRawMedia,
  resolveDirectorTargetMedia,
  type DirectorDiscussionPreset,
  type DirectorMediaScope,
  type DirectorStage,
  type DirectorStyleId,
} from "../../lib/directorWorkflow";
import {
  formatSegmentRangeSummary,
  orderedEpisodeSegments,
} from "../../lib/episodeSegments";
import type { ChatMessage } from "../../lib/types";
import { useDirectorStore } from "../../store/directorStore";
import { useMediaStore } from "../../store/mediaStore";
import { useProjectStore } from "../../store/projectStore";
import { useEditorUiStore } from "../../store/uiStore";

const chipStyle = {
  minHeight: 24,
  padding: "2px 7px",
  borderRadius: "var(--radius-xs-sm)",
  border: "var(--bw-thin) solid var(--border-primary)",
  background: "var(--bg-raised)",
  color: "var(--text-primary)",
  fontSize: "var(--fs-xs)",
  cursor: "pointer",
} as const;

export function DirectorWorkflowCard({
  messages,
  interactionLocked,
  canSendDirect,
  onSendPrompt,
  onFillComposer,
}: {
  messages: readonly ChatMessage[];
  interactionLocked: boolean;
  canSendDirect: boolean;
  onSendPrompt: (text: string) => Promise<void> | void;
  onFillComposer: (text: string) => void;
}) {
  const t = useT();
  const locale: "zh-CN" | "en" = t("director.title") === "AI Director flow" ? "en" : "zh-CN";
  const items = useMediaStore((state) => state.items);
  const folders = useMediaStore((state) => state.folders);
  const timeline = useProjectStore((state) => state.timeline);
  const selectedMediaAssetIds = useEditorUiStore((state) => state.selectedMediaAssetIds);

  const expanded = useDirectorStore((state) => state.expanded);
  const stage = useDirectorStore((state) => state.stage);
  const styleHint = useDirectorStore((state) => state.styleHint);
  const mediaScope = useDirectorStore((state) => state.mediaScope);
  const workbenchSelectedIds = useDirectorStore((state) => state.workbenchSelectedIds);
  const episodeNote = useDirectorStore((state) => state.episodeNote);
  const targetSegmentId = useDirectorStore((state) => state.targetSegmentId);

  const setExpanded = useDirectorStore((state) => state.setExpanded);
  const setStage = useDirectorStore((state) => state.setStage);
  const setStyleHint = useDirectorStore((state) => state.setStyleHint);
  const setMediaScope = useDirectorStore((state) => state.setMediaScope);
  const setEpisodeNote = useDirectorStore((state) => state.setEpisodeNote);
  const setTargetSegmentId = useDirectorStore((state) => state.setTargetSegmentId);

  const allMedia = useMemo(() => inspectableRawMedia(items), [items]);
  const effectiveSelectedIds = useMemo(
    () =>
      workbenchSelectedIds.length > 0
        ? new Set(workbenchSelectedIds)
        : selectedMediaAssetIds,
    [workbenchSelectedIds, selectedMediaAssetIds],
  );
  const selectedMedia = useMemo(
    () => resolveDirectorTargetMedia(items, "selected", effectiveSelectedIds),
    [items, effectiveSelectedIds],
  );
  const effectiveScope: DirectorMediaScope =
    mediaScope === "selected" && selectedMedia.length > 0 ? "selected" : "all";
  const targetMedia = effectiveScope === "selected" ? selectedMedia : allMedia;

  const inspection = useMemo(() => deriveDirectorInspectionState(messages), [messages]);
  const orderedSegments = useMemo(() => orderedEpisodeSegments(timeline), [timeline]);
  const activeSegment =
    orderedSegments.find((segment) => segment.id === targetSegmentId) ??
    orderedSegments[0] ??
    null;

  const openSegmentsPanel = () => {
    const ui = useEditorUiStore.getState();
    if (!ui.mediaPanelVisible) ui.toggleMediaPanel();
    ui.setMediaTab("material");
    ui.focusPanel("media", true);
  };

  const watchPrompt = useMemo(
    () =>
      buildDirectorWatchPrompt({
        media: targetMedia,
        folders,
        styleHint,
        episodeNote,
        locale,
      }),
    [targetMedia, folders, styleHint, episodeNote, locale],
  );

  const executePrompt = useMemo(
    () =>
      activeSegment
        ? buildDirectorScopedExecutePrompt({
            segment: activeSegment,
            fps: timeline.fps,
            styleHint,
            episodeNote,
            locale,
          })
        : "",
    [activeSegment, timeline.fps, styleHint, episodeNote, locale],
  );

  const applyDiscussionPreset = (preset: DirectorDiscussionPreset) => {
    let nextStyle: DirectorStyleId = styleHint;
    if (preset === "confirmCozyVlog") {
      nextStyle = "cozyVlog";
      setStyleHint("cozyVlog");
    } else if (preset === "confirmKnowledge") {
      nextStyle = "knowledgeTalkingHead";
      setStyleHint("knowledgeTalkingHead");
    }
    const prompt = buildDirectorDiscussPrompt({
      preset,
      styleHint: nextStyle,
      episodeNote,
      locale,
    });
    onFillComposer(prompt);
  };

  const stages: ReadonlyArray<{ id: DirectorStage; label: string }> = [
    { id: "watch", label: t("director.stage.watch") },
    { id: "discuss", label: t("director.stage.discuss") },
    { id: "execute", label: t("director.stage.execute") },
  ];

  return (
    <section
      aria-label={t("director.title")}
      data-testid="director-workflow-card"
      style={{
        flexShrink: 0,
        borderBottom: "var(--bw-hairline) solid var(--border-subtle)",
        background: "var(--bg-surface)",
        padding: "6px var(--space-md)",
        display: "flex",
        flexDirection: "column",
        gap: 6,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 6,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, flexWrap: "wrap" }}>
          <strong style={{ fontSize: "var(--fs-xs)", color: "var(--text-primary)" }}>
            {t("director.title")}
          </strong>
          <span
            data-testid="director-inspection-status"
            style={{
              fontSize: "var(--fs-xs)",
              padding: "1px 6px",
              borderRadius: "var(--radius-xs-sm)",
              background: "var(--bg-elevated)",
              color:
                inspection.inspectedCount > 0
                  ? "var(--text-primary)"
                  : "var(--text-secondary)",
            }}
          >
            {inspection.inspectedCount > 0
              ? t("director.status.inspected", { count: inspection.inspectedCount })
              : t("director.status.pending")}
          </span>
        </div>
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={expanded ? t("director.collapse") : t("director.expand")}
          onClick={() => setExpanded(!expanded)}
          style={{
            ...chipStyle,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            minWidth: 24,
            padding: "2px 4px",
          }}
        >
          {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        </button>
      </div>

      {expanded ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
            {stages.map((entry) => {
              const active = stage === entry.id;
              return (
                <button
                  key={entry.id}
                  type="button"
                  data-director-stage={entry.id}
                  aria-pressed={active}
                  onClick={() => setStage(entry.id)}
                  style={{
                    ...chipStyle,
                    border: active
                      ? "var(--bw-thin) solid var(--accent-primary)"
                      : "var(--bw-thin) solid var(--border-primary)",
                    background: active ? "var(--bg-elevated)" : "var(--bg-raised)",
                    fontWeight: active ? 600 : 400,
                  }}
                >
                  {entry.label}
                </button>
              );
            })}
          </div>

          <label style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: "var(--fs-xs)" }}>
            {t("director.style")}
            <select
              aria-label={t("director.style")}
              value={styleHint}
              disabled={interactionLocked}
              onChange={(event) => setStyleHint(event.target.value as DirectorStyleId)}
            >
              <option value="auto">{t("director.style.auto")}</option>
              <option value="cozyVlog">{t("director.style.cozyVlog")}</option>
              <option value="knowledgeTalkingHead">
                {t("director.style.knowledgeTalkingHead")}
              </option>
            </select>
          </label>

          <label style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: "var(--fs-xs)" }}>
            {t("director.note")}
            <input
              type="text"
              aria-label={t("director.note")}
              value={episodeNote}
              disabled={interactionLocked}
              onChange={(event) => setEpisodeNote(event.target.value)}
              placeholder={t("director.notePlaceholder")}
            />
          </label>

          {stage === "watch" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <label
                style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: "var(--fs-xs)" }}
              >
                {t("director.mediaScope")}
                <select
                  aria-label={t("director.mediaScope")}
                  value={effectiveScope}
                  disabled={interactionLocked}
                  onChange={(event) => setMediaScope(event.target.value as DirectorMediaScope)}
                >
                  <option value="all">
                    {t("director.mediaScope.all", { count: allMedia.length })}
                  </option>
                  {selectedMedia.length > 0 ? (
                    <option value="selected">
                      {t("director.mediaScope.selected", { count: selectedMedia.length })}
                    </option>
                  ) : null}
                </select>
              </label>
              <p
                style={{
                  margin: 0,
                  fontSize: "var(--fs-xs)",
                  color: "var(--text-tertiary)",
                  lineHeight: 1.4,
                }}
              >
                {targetMedia.length === 0
                  ? t("director.watchNeedMedia")
                  : t("director.watchRule")}
              </p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                <button
                  type="button"
                  style={chipStyle}
                  disabled={!canSendDirect || interactionLocked || targetMedia.length === 0}
                  onClick={() => void onSendPrompt(watchPrompt)}
                >
                  {t("director.watchSend")}
                </button>
                <button
                  type="button"
                  style={chipStyle}
                  disabled={interactionLocked || targetMedia.length === 0}
                  onClick={() => onFillComposer(watchPrompt)}
                >
                  {t("director.fillComposer")}
                </button>
              </div>
            </div>
          ) : stage === "discuss" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <p
                style={{
                  margin: 0,
                  fontSize: "var(--fs-xs)",
                  color: "var(--text-tertiary)",
                  lineHeight: 1.4,
                }}
              >
                {t("director.discussRule")}
              </p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                <button
                  type="button"
                  style={chipStyle}
                  disabled={interactionLocked}
                  onClick={() => applyDiscussionPreset("confirmCozyVlog")}
                >
                  {t("director.discuss.confirmCozyVlog")}
                </button>
                <button
                  type="button"
                  style={chipStyle}
                  disabled={interactionLocked}
                  onClick={() => applyDiscussionPreset("confirmKnowledge")}
                >
                  {t("director.discuss.confirmKnowledge")}
                </button>
                <button
                  type="button"
                  style={chipStyle}
                  disabled={interactionLocked}
                  onClick={() => applyDiscussionPreset("splitIntroAndMain")}
                >
                  {t("director.discuss.splitIntroAndMain")}
                </button>
                <button
                  type="button"
                  style={chipStyle}
                  disabled={interactionLocked}
                  onClick={() => applyDiscussionPreset("keepManualPolish")}
                >
                  {t("director.discuss.keepManualPolish")}
                </button>
              </div>
              <button type="button" style={chipStyle} onClick={openSegmentsPanel}>
                {t("director.openSegments")}
              </button>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <p
                style={{
                  margin: 0,
                  fontSize: "var(--fs-xs)",
                  color: "var(--text-tertiary)",
                  lineHeight: 1.4,
                }}
              >
                {t("director.executeRule")}
              </p>
              {inspection.inspectedCount === 0 ? (
                <p
                  style={{
                    margin: 0,
                    fontSize: "var(--fs-xs)",
                    color: "var(--text-secondary)",
                    lineHeight: 1.4,
                  }}
                >
                  {t("director.executeUninspectedHint")}
                </p>
              ) : null}
              {orderedSegments.length === 0 ? (
                <>
                  <p
                    style={{
                      margin: 0,
                      fontSize: "var(--fs-xs)",
                      color: "var(--text-secondary)",
                      lineHeight: 1.4,
                    }}
                  >
                    {t("director.executeNoSegments")}
                  </p>
                  <button type="button" style={chipStyle} onClick={openSegmentsPanel}>
                    {t("director.openSegments")}
                  </button>
                </>
              ) : (
                <>
                  <label
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 2,
                      fontSize: "var(--fs-xs)",
                    }}
                  >
                    {t("director.targetSegment")}
                    <select
                      aria-label={t("director.targetSegment")}
                      value={activeSegment?.id ?? ""}
                      disabled={interactionLocked}
                      onChange={(event) => setTargetSegmentId(event.target.value)}
                    >
                      {orderedSegments.map((segment) => (
                        <option key={segment.id} value={segment.id}>
                          {t(`segments.role.${segment.role}`)} · {segment.name} (
                          {formatSegmentRangeSummary(segment, timeline.fps)})
                        </option>
                      ))}
                    </select>
                  </label>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                    <button
                      type="button"
                      style={chipStyle}
                      disabled={!canSendDirect || interactionLocked || !activeSegment}
                      onClick={() => void onSendPrompt(executePrompt)}
                    >
                      {t("director.executeSend")}
                    </button>
                    <button
                      type="button"
                      style={chipStyle}
                      disabled={interactionLocked || !activeSegment}
                      onClick={() => onFillComposer(executePrompt)}
                    >
                      {t("director.fillComposer")}
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}
