/**
 * Personal rough-cut controls. The user picks imported media and an order.
 * Nothing here classifies footage or chooses an effect.
 */

import { useMemo, useState, type DragEvent } from "react";
import { useT } from "../../i18n";
import { assetUrl } from "../../lib/asset";
import { buildDirectorWatchPrompt } from "../../lib/directorWorkflow";
import { orderedEpisodeSegments } from "../../lib/episodeSegments";
import { roughCutDurationFrames } from "../../lib/fieldProtection";
import { setDraggingMedia } from "../../lib/mediaDragState";
import type { ClipType, MediaItem, UserRoughCutItemReq } from "../../lib/types";
import { useChatStore } from "../../store/chatStore";
import { useDirectorMemoryStore } from "../../store/directorMemoryStore";
import { useDirectorStore } from "../../store/directorStore";
import * as edit from "../../store/editActions";
import { useMediaStore } from "../../store/mediaStore";
import { useProjectStore } from "../../store/projectStore";
import {
  useTimelineLockStore,
  type MediaScreeningTag,
} from "../../store/timelineLockStore";
import { useEditorUiStore } from "../../store/uiStore";
import { EpisodeSegmentManager } from "./EpisodeSegmentManager";

const PLACABLE = new Set<ClipType>(["video", "audio", "image", "lottie"]);
const MEDIA_DND_TYPE = "application/x-opentake-media";
const SCREENING_TAGS: readonly MediaScreeningTag[] = [
  "steady",
  "shaky",
  "introCandidate",
  "broll",
];

function formatShortDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0:00";
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function PersonalWorkbench() {
  const t = useT();
  const locale: "zh-CN" | "en" = t("director.title") === "AI Director flow" ? "en" : "zh-CN";
  const items = useMediaStore((state) => state.items);
  const folders = useMediaStore((state) => state.folders);
  const fps = useProjectStore((state) => state.timeline.fps);
  const episodeSegments = useProjectStore((state) => state.timeline.episodeSegments);
  const segments = useMemo(
    () => orderedEpisodeSegments({ episodeSegments }),
    [episodeSegments],
  );
  const media = useMemo(
    () => items.filter((item) => PLACABLE.has(item.type) && !item.missing),
    [items],
  );
  const [order, setOrder] = useState<string[]>([]);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [tagFilter, setTagFilter] = useState<MediaScreeningTag | "all">("all");
  const [viewMode, setViewMode] = useState<"list" | "wall">("list");
  const [title, setTitle] = useState("");
  const [afterSegmentId, setAfterSegmentId] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const mediaTags = useTimelineLockStore((state) => state.mediaTags);
  const toggleMediaTag = useTimelineLockStore((state) => state.toggleMediaTag);

  const effectiveAfterSegment = segments.find((segment) => segment.id === afterSegmentId);
  const effectiveAfterSegmentId = effectiveAfterSegment?.id ?? "";

  const known = new Set(media.map((item) => item.id));
  const orderedIds = [
    ...order.filter((id) => known.has(id)),
    ...media.map((item) => item.id).filter((id) => !order.includes(id)),
  ];
  const shownIds =
    tagFilter === "all"
      ? orderedIds
      : orderedIds.filter((id) => (mediaTags[id] ?? []).includes(tagFilter));
  const byId = new Map(media.map((item) => [item.id, item]));

  const move = (id: string, direction: -1 | 1) => {
    const current = shownIds;
    const index = current.indexOf(id);
    const nextIndex = index + direction;
    if (index < 0 || nextIndex < 0 || nextIndex >= current.length) return;
    const next = [...current];
    const [item] = next.splice(index, 1);
    next.splice(nextIndex, 0, item);
    setOrder(next);
  };

  const place = async () => {
    const selected = shownIds.filter((id) => checked[id]).map((id) => byId.get(id)!);
    if (selected.length === 0) {
      setMessage(t("workbench.needSelection"));
      return;
    }
    const payload: UserRoughCutItemReq[] = selected.map((item) => ({
      mediaRef: item.id,
      mediaType: item.type,
      durationFrames: roughCutDurationFrames(item.type, item.duration, fps),
      hasAudio: item.type === "video" && item.hasAudio,
    }));
    setBusy(true);
    setMessage(null);
    try {
      await edit.placeUserRoughCut(
        payload,
        title,
        Math.max(1, Math.trunc(fps > 0 ? fps * 5 : 150)),
        effectiveAfterSegmentId || undefined,
      );
      setMessage(
        effectiveAfterSegment
          ? t("workbench.placedAfter", { name: effectiveAfterSegment.name })
          : t("workbench.placed"),
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const askDirectorToWatch = () => {
    if (shownIds.length === 0) {
      setMessage(t("workbench.empty"));
      return;
    }
    const checkedIds = shownIds.filter((id) => checked[id]);
    const targetItems = (checkedIds.length > 0 ? checkedIds : shownIds)
      .map((id) => byId.get(id))
      .filter((item): item is NonNullable<typeof item> => item !== undefined);
    const director = useDirectorStore.getState();
    director.prepareFromWorkbench(checkedIds);
    const prompt = buildDirectorWatchPrompt({
      media: targetItems,
      folders,
      styleHint: director.styleHint,
      episodeNote: director.episodeNote,
      memory: useDirectorMemoryStore.getState(),
      locale,
    });
    useChatStore.getState().setComposerDraft(prompt);
    const ui = useEditorUiStore.getState();
    if (!ui.agentPanelVisible) ui.toggleAgentPanel();
    setMessage(t("director.workbenchPrepared"));
  };

  const onDragStartMedia = (event: DragEvent<HTMLElement>, item: MediaItem) => {
    event.dataTransfer.setData(MEDIA_DND_TYPE, item.id);
    event.dataTransfer.effectAllowed = "copy";
    setDraggingMedia(item);
  };

  const onDragEndMedia = () => {
    setDraggingMedia(null);
  };

  return (
    <section
      aria-label={t("workbench.title")}
      style={{
        flex: "0 0 auto",
        maxHeight: 340,
        overflow: "auto",
        padding: "8px 10px",
        borderBottom: "var(--bw-thin) solid var(--border-primary)",
        display: "flex",
        flexDirection: "column",
        gap: 6,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
        <strong style={{ fontSize: "var(--fs-sm)" }}>{t("workbench.title")}</strong>
        {orderedIds.length > 0 ? (
          <div style={{ display: "inline-flex", gap: 3 }}>
            <button
              type="button"
              data-testid="workbench-view-list"
              aria-pressed={viewMode === "list"}
              onClick={() => setViewMode("list")}
              style={{
                fontSize: 10,
                padding: "1px 5px",
                borderRadius: "var(--radius-xs)",
                border:
                  viewMode === "list"
                    ? "var(--bw-thin) solid var(--accent-primary)"
                    : "var(--bw-thin) solid var(--border-primary)",
                background: viewMode === "list" ? "var(--bg-elevated)" : "var(--bg-raised)",
                color: "var(--text-primary)",
                cursor: "pointer",
              }}
            >
              {t("workbench.view.list")}
            </button>
            <button
              type="button"
              data-testid="workbench-view-wall"
              aria-pressed={viewMode === "wall"}
              onClick={() => setViewMode("wall")}
              style={{
                fontSize: 10,
                padding: "1px 5px",
                borderRadius: "var(--radius-xs)",
                border:
                  viewMode === "wall"
                    ? "var(--bw-thin) solid var(--accent-primary)"
                    : "var(--bw-thin) solid var(--border-primary)",
                background: viewMode === "wall" ? "var(--bg-elevated)" : "var(--bg-raised)",
                color: "var(--text-primary)",
                cursor: "pointer",
              }}
            >
              {t("workbench.view.wall")}
            </button>
          </div>
        ) : null}
      </div>
      <p style={{ margin: 0, fontSize: "var(--fs-xs)", color: "var(--text-tertiary)", lineHeight: 1.4 }}>
        {t("workbench.rule")}
      </p>
      {orderedIds.length > 0 ? (
        <div
          data-testid="workbench-tag-filters"
          style={{ display: "flex", flexWrap: "wrap", gap: 4 }}
        >
          <button
            type="button"
            aria-pressed={tagFilter === "all"}
            onClick={() => setTagFilter("all")}
            style={{
              fontSize: "var(--fs-xxs)",
              padding: "1px 6px",
              borderRadius: "var(--radius-xs-sm)",
              border:
                tagFilter === "all"
                  ? "var(--bw-thin) solid var(--accent-primary)"
                  : "var(--bw-thin) solid var(--border-primary)",
              background: tagFilter === "all" ? "var(--bg-elevated)" : "var(--bg-raised)",
              color: "var(--text-primary)",
              cursor: "pointer",
            }}
          >
            {t("workbench.tag.all")}
          </button>
          {SCREENING_TAGS.map((tag) => {
            const active = tagFilter === tag;
            return (
              <button
                key={tag}
                type="button"
                aria-pressed={active}
                onClick={() => setTagFilter(tag)}
                style={{
                  fontSize: "var(--fs-xxs)",
                  padding: "1px 6px",
                  borderRadius: "var(--radius-xs-sm)",
                  border: active
                    ? "var(--bw-thin) solid var(--accent-primary)"
                    : "var(--bw-thin) solid var(--border-primary)",
                  background: active ? "var(--bg-elevated)" : "var(--bg-raised)",
                  color: "var(--text-primary)",
                  cursor: "pointer",
                }}
              >
                {t(`workbench.tag.${tag}`)}
              </button>
            );
          })}
        </div>
      ) : null}
      {shownIds.length === 0 ? (
        <p style={{ margin: 0, fontSize: "var(--fs-xs)" }}>{t("workbench.empty")}</p>
      ) : viewMode === "wall" ? (
        <div
          data-testid="workbench-thumbnail-wall"
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
            gap: 6,
          }}
        >
          {shownIds.map((id, index) => {
            const item = byId.get(id);
            if (!item) return null;
            const itemTags = mediaTags[id] ?? [];
            const thumb = assetUrl(item.thumbnail);
            return (
              <div
                key={id}
                draggable
                onDragStart={(e) => onDragStartMedia(e, item)}
                onDragEnd={onDragEndMedia}
                title={t("workbench.dragSlotSwapHint")}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 4,
                  padding: 4,
                  borderRadius: "var(--radius-sm)",
                  border: checked[id]
                    ? "var(--bw-thin) solid var(--accent-primary)"
                    : "var(--bw-thin) solid var(--border-subtle)",
                  background: "var(--bg-raised)",
                  cursor: "grab",
                }}
              >
                <div
                  style={{
                    position: "relative",
                    aspectRatio: "16 / 9",
                    width: "100%",
                    borderRadius: "var(--radius-xs)",
                    overflow: "hidden",
                    background: "var(--bg-base)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {thumb ? (
                    <img
                      src={thumb}
                      alt={item.name}
                      draggable={false}
                      style={{ width: "100%", height: "100%", objectFit: "cover" }}
                    />
                  ) : (
                    <span style={{ fontSize: 10, color: "var(--text-tertiary)", textTransform: "uppercase" }}>
                      {item.type}
                    </span>
                  )}
                  <input
                    aria-label={t("workbench.include", { name: item.name })}
                    type="checkbox"
                    checked={checked[id] === true}
                    onChange={(event) =>
                      setChecked((current) => ({ ...current, [id]: event.target.checked }))
                    }
                    style={{ position: "absolute", top: 3, left: 3, margin: 0 }}
                  />
                  <span
                    style={{
                      position: "absolute",
                      right: 3,
                      bottom: 3,
                      fontSize: 9,
                      padding: "0 4px",
                      borderRadius: 3,
                      background: "rgba(0,0,0,0.72)",
                      color: "#fff",
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    {formatShortDuration(item.duration)}
                  </span>
                </div>
                <span
                  style={{
                    fontSize: 10,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    color: "var(--text-primary)",
                  }}
                >
                  {index + 1}. {item.name}
                </span>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 2 }}>
                  {SCREENING_TAGS.map((tag) => {
                    const active = itemTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        data-media-tag={`${id}:${tag}`}
                        aria-pressed={active}
                        onClick={() => toggleMediaTag(id, tag)}
                        style={{
                          fontSize: 9,
                          padding: "0 4px",
                          borderRadius: "var(--radius-xs)",
                          border: active
                            ? "var(--bw-thin) solid var(--accent-primary)"
                            : "var(--bw-thin) solid var(--border-subtle)",
                          background: active ? "var(--bg-elevated)" : "transparent",
                          color: active ? "var(--text-primary)" : "var(--text-tertiary)",
                          cursor: "pointer",
                        }}
                      >
                        {t(`workbench.tag.${tag}`)}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        shownIds.map((id, index) => {
          const item = byId.get(id);
          if (!item) return null;
          const itemTags = mediaTags[id] ?? [];
          return (
            <div key={id} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6, minHeight: 28 }}>
                <input
                  aria-label={t("workbench.include", { name: item.name })}
                  type="checkbox"
                  checked={checked[id] === true}
                  onChange={(event) => setChecked((current) => ({ ...current, [id]: event.target.checked }))}
                />
                <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: "var(--fs-xs)" }}>
                  {index + 1}. {item.name}
                </span>
                <button type="button" aria-label={t("workbench.moveUp", { name: item.name })} onClick={() => move(id, -1)} disabled={index === 0}>
                  ↑
                </button>
                <button
                  type="button"
                  aria-label={t("workbench.moveDown", { name: item.name })}
                  onClick={() => move(id, 1)}
                  disabled={index === shownIds.length - 1}
                >
                  ↓
                </button>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 3, paddingLeft: 20 }}>
                {SCREENING_TAGS.map((tag) => {
                  const active = itemTags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      data-media-tag={`${id}:${tag}`}
                      aria-pressed={active}
                      onClick={() => toggleMediaTag(id, tag)}
                      style={{
                        fontSize: 10,
                        padding: "0 5px",
                        borderRadius: "var(--radius-xs)",
                        border: active
                          ? "var(--bw-thin) solid var(--accent-primary)"
                          : "var(--bw-thin) solid var(--border-subtle)",
                        background: active ? "var(--bg-elevated)" : "transparent",
                        color: active ? "var(--text-primary)" : "var(--text-tertiary)",
                        cursor: "pointer",
                      }}
                    >
                      {t(`workbench.tag.${tag}`)}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })
      )}
      <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: "var(--fs-xs)" }}>
        {t("workbench.titleText")}
        <input
          aria-label={t("workbench.titleText")}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder={t("workbench.titlePlaceholder")}
        />
      </label>
      <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: "var(--fs-xs)" }}>
        {t("workbench.afterSegment")}
        <select
          aria-label={t("workbench.afterSegment")}
          value={effectiveAfterSegmentId}
          disabled={busy}
          onChange={(event) => setAfterSegmentId(event.target.value)}
        >
          <option value="">{t("workbench.afterSegmentNone")}</option>
          {segments.map((segment) => (
            <option key={segment.id} value={segment.id}>
              {t("workbench.afterSegmentOption", {
                name: segment.name,
                frame: segment.endFrame,
              })}
            </option>
          ))}
        </select>
      </label>
      <button type="button" onClick={askDirectorToWatch} disabled={busy || shownIds.length === 0}>
        {t("director.workbenchButton")}
      </button>
      <button type="button" onClick={() => void place()} disabled={busy}>
        {t("workbench.place")}
      </button>
      <p style={{ margin: 0, fontSize: "var(--fs-xs)", color: "var(--text-tertiary)", lineHeight: 1.4 }}>
        {t("workbench.saveExport")}
      </p>
      {message ? <p style={{ margin: 0, fontSize: "var(--fs-xs)" }}>{message}</p> : null}
      <EpisodeSegmentManager />
    </section>
  );
}
