/**
 * TextTab (SPEC §6.3). Inspector tab for text clips. Edits `textContent` (text
 * box) plus the full `textStyle` (font / size / color / alignment / background /
 * border / shadow). Text commits on blur; style controls commit immediately via
 * SetClipProperties (the backend writes `clip.text_style`, the render layer
 * re-rasterizes the text box on the next `timeline_changed`).
 */

import { useEffect, useState } from "react";
import { AlignCenter, AlignLeft, AlignRight, type LucideIcon } from "lucide-react";
import * as edit from "../../store/editActions";
import { Icon } from "../ui/Icon";
import { ScrubbableNumberField } from "./ScrubbableNumberField";
import { CueLinkSection } from "./CueLinkSection";
import { RADIUS, SPACE } from "../../lib/theme";
import type { TFunction } from "../../i18n";
import type { Clip, ProtectedField, Rgba, TextAlignment, TextStyle, TextStylePatch } from "../../lib/types";

const COLOR_SWATCH_SIZE = SPACE.lgXl;

/** Same default as `DEFAULT_TEXT_STYLE` in editActions / domain `TextStyle`. */
function completeTextStyle(style: TextStyle | undefined): TextStyle {
  return {
    fontName: style?.fontName ?? "Helvetica-Bold",
    fontSize: style?.fontSize ?? 96,
    fontScale: style?.fontScale ?? 1,
    color: { r: 1, g: 1, b: 1, a: 1, ...style?.color },
    alignment: style?.alignment ?? "center",
    shadow: {
      enabled: style?.shadow?.enabled ?? true,
      color: { r: 0, g: 0, b: 0, a: 0.6, ...style?.shadow?.color },
      offsetX: style?.shadow?.offsetX ?? 0,
      offsetY: style?.shadow?.offsetY ?? -2,
      blur: style?.shadow?.blur ?? 6,
    },
    background: {
      enabled: style?.background?.enabled ?? false,
      color: { r: 0, g: 0, b: 0, a: 0.6, ...style?.background?.color },
      cornerRadius: style?.background?.cornerRadius,
    },
    border: {
      enabled: style?.border?.enabled ?? false,
      color: { r: 0, g: 0, b: 0, a: 1, ...style?.border?.color },
      cornerRadius: style?.border?.cornerRadius,
    },
    lineHeight: style?.lineHeight,
  };
}

/** A short, opinionated list of common font families. Free-text is also allowed
 *  so any installed system font name works (the rasterizer resolves it). */
const FONT_OPTIONS = [
  "Helvetica-Bold",
  "Helvetica",
  "Arial-BoldMT",
  "ArialMT",
  "TimesNewRomanPS-BoldMT",
  "Georgia",
  "Courier-Bold",
  "Verdana",
];

const ALIGN_ICON: Record<TextAlignment, LucideIcon> = {
  left: AlignLeft,
  center: AlignCenter,
  right: AlignRight,
};

interface TextPalettePreset {
  id: string;
  labelKey: string;
  swatchFg: string;
  swatchBg: string;
  color: Rgba;
  background: { enabled: boolean; color: Rgba };
  border: { enabled: boolean; color: Rgba };
  shadow: { enabled: boolean; color: Rgba; offsetX: number; offsetY: number; blur: number };
}

const TEXT_PALETTE_PRESETS: readonly TextPalettePreset[] = [
  {
    id: "cozyCream",
    labelKey: "workbench.palette.cozyCream",
    swatchFg: "#FFF9F0",
    swatchBg: "#4B382A",
    color: { r: 1, g: 0.976, b: 0.941, a: 1 },
    background: { enabled: false, color: { r: 0.294, g: 0.22, b: 0.165, a: 0.72 } },
    border: { enabled: false, color: { r: 0.294, g: 0.22, b: 0.165, a: 1 } },
    shadow: { enabled: true, color: { r: 0.18, g: 0.12, b: 0.08, a: 0.75 }, offsetX: 0, offsetY: 2, blur: 8 },
  },
  {
    id: "warmCard",
    labelKey: "workbench.palette.warmCard",
    swatchFg: "#2A211C",
    swatchBg: "#FBF4E9",
    color: { r: 0.165, g: 0.129, b: 0.11, a: 1 },
    background: { enabled: true, color: { r: 0.984, g: 0.957, b: 0.914, a: 0.92 } },
    border: { enabled: false, color: { r: 0, g: 0, b: 0, a: 1 } },
    shadow: { enabled: false, color: { r: 0, g: 0, b: 0, a: 0.3 }, offsetX: 0, offsetY: 2, blur: 4 },
  },
  {
    id: "highlightYellow",
    labelKey: "workbench.palette.highlightYellow",
    swatchFg: "#FFE066",
    swatchBg: "#18181B",
    color: { r: 1, g: 0.878, b: 0.4, a: 1 },
    background: { enabled: true, color: { r: 0.094, g: 0.094, b: 0.106, a: 0.82 } },
    border: { enabled: false, color: { r: 0, g: 0, b: 0, a: 1 } },
    shadow: { enabled: true, color: { r: 0, g: 0, b: 0, a: 0.65 }, offsetX: 0, offsetY: 2, blur: 6 },
  },
  {
    id: "cleanStroke",
    labelKey: "workbench.palette.cleanStroke",
    swatchFg: "#FFFFFF",
    swatchBg: "#111111",
    color: { r: 1, g: 1, b: 1, a: 1 },
    background: { enabled: false, color: { r: 0, g: 0, b: 0, a: 0.6 } },
    border: { enabled: true, color: { r: 0.07, g: 0.07, b: 0.07, a: 1 } },
    shadow: { enabled: true, color: { r: 0, g: 0, b: 0, a: 0.7 }, offsetX: 0, offsetY: 2, blur: 6 },
  },
  {
    id: "mintTech",
    labelKey: "workbench.palette.mintTech",
    swatchFg: "#A7F3D0",
    swatchBg: "#111827",
    color: { r: 0.655, g: 0.953, b: 0.816, a: 1 },
    background: { enabled: true, color: { r: 0.067, g: 0.094, b: 0.153, a: 0.86 } },
    border: { enabled: false, color: { r: 0, g: 0, b: 0, a: 1 } },
    shadow: { enabled: false, color: { r: 0, g: 0, b: 0, a: 0.5 }, offsetX: 0, offsetY: 2, blur: 4 },
  },
  {
    id: "coralNote",
    labelKey: "workbench.palette.coralNote",
    swatchFg: "#FFF5F5",
    swatchBg: "#C2410C",
    color: { r: 1, g: 0.96, b: 0.96, a: 1 },
    background: { enabled: true, color: { r: 0.76, g: 0.255, b: 0.047, a: 0.88 } },
    border: { enabled: false, color: { r: 0, g: 0, b: 0, a: 1 } },
    shadow: { enabled: true, color: { r: 0, g: 0, b: 0, a: 0.45 }, offsetX: 0, offsetY: 2, blur: 6 },
  },
];

export function TextTab({ clip, t }: { clip: Clip; t: TFunction }) {
  const [value, setValue] = useState(clip.textContent ?? "");
  const [style, setStyle] = useState<TextStyle>(() => completeTextStyle(clip.textStyle));

  // Reset local state when the selected clip (or its persisted style) changes.
  useEffect(() => {
    setValue(clip.textContent ?? "");
  }, [clip.id, clip.textContent]);
  useEffect(() => {
    setStyle(completeTextStyle(clip.textStyle));
  }, [clip.id, clip.textStyle]);

  const commitText = () => {
    if (value === (clip.textContent ?? "")) return;
    void edit.setClipProperties([clip.id], { textContent: value });
  };

  // Patch only the changed style fields so an unrelated manual choice stays.
  const commitStyle = (next: TextStyle, patch: TextStylePatch) => {
    setStyle(next);
    void edit.setClipProperties([clip.id], { textStylePatch: patch });
  };

  const commitPosition = (axis: "centerX" | "centerY", nextValue: number) => {
    void edit.setClipProperties([clip.id], {
      transform: { ...clip.transform, [axis]: nextValue },
    });
  };

  const managed = new Set<ProtectedField>([
    "textFontName",
    "textFontSize",
    "textFontScale",
    "textColor",
    "textAlignment",
    "textShadow",
    "textBackground",
    "textBorder",
    "transformPosition",
  ]);
  const locked = new Set(clip.protectedFields ?? []);
  const sizeLocked = locked.has("textFontSize");
  const styleLocked = (
    ["textFontName", "textFontScale", "textColor", "textAlignment", "textShadow", "textBackground", "textBorder"] as const
  ).every((field) => locked.has(field));
  const positionLocked = locked.has("transformPosition");
  const writeLocks = (next: { size: boolean; style: boolean; position: boolean }) => {
    const kept = (clip.protectedFields ?? []).filter((field) => !managed.has(field));
    const fields: ProtectedField[] = [...kept];
    if (next.size) fields.push("textFontSize");
    if (next.style) {
      fields.push(
        "textFontName",
        "textFontScale",
        "textColor",
        "textAlignment",
        "textShadow",
        "textBackground",
        "textBorder",
      );
    }
    if (next.position) fields.push("transformPosition");
    void edit.setProtectedFields(clip.id, fields);
  };

  return (
    <section style={{ display: "flex", flexDirection: "column", gap: "var(--space-lg)" }}>
      <div>
        <SectionLabel label={t("inspector.section.text")} />
        <textarea
          aria-label={t("inspector.section.text")}
          value={value}
          placeholder={t("inspector.textPlaceholder")}
          onChange={(e) => setValue(e.target.value)}
          onBlur={commitText}
          rows={4}
          style={{
            width: "100%",
            resize: "vertical",
            minHeight: 80,
            padding: "var(--space-sm)",
            fontSize: "var(--fs-sm)",
            color: "var(--text-primary)",
            background: "var(--bg-elevated)",
            border: "var(--bw-thin) solid var(--border-primary)",
            borderRadius: 4,
            fontFamily: "var(--font-sans)",
            outline: "none",
          }}
        />
      </div>

      <div>
        <SectionLabel label={t("inspector.section.textStyle")} />

        <Row label={t("inspector.field.fontFamily")}>
          <select
            aria-label={t("inspector.field.fontFamily")}
            value={style.fontName}
            onChange={(e) => commitStyle({ ...style, fontName: e.target.value }, { fontName: e.target.value })}
            style={{
              maxWidth: 120,
              fontSize: "var(--fs-sm)",
              color: "var(--accent-primary)",
              background: "var(--bg-raised)",
              border: "var(--bw-thin) solid var(--border-primary)",
              borderRadius: "var(--radius-xs)",
              padding: "1px 4px",
            }}
          >
            {(FONT_OPTIONS.includes(style.fontName)
              ? FONT_OPTIONS
              : [style.fontName, ...FONT_OPTIONS]
            ).map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </Row>

        <Row label={t("inspector.field.fontSize")}>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            <button
              type="button"
              data-testid="text-font-size-dec"
              aria-label={t("workbench.fontSizeDecrease")}
              onClick={() => {
                const next = Math.max(4, Math.round(style.fontSize) - 4);
                commitStyle({ ...style, fontSize: next }, { fontSize: next });
              }}
              style={{
                width: 22,
                height: 22,
                borderRadius: "var(--radius-xs)",
                border: "var(--bw-thin) solid var(--border-primary)",
                background: "var(--bg-raised)",
                color: "var(--text-primary)",
                fontSize: "var(--fs-xs)",
                cursor: "pointer",
              }}
            >
              −
            </button>
            <ScrubbableNumberField
              ariaLabel={t("inspector.field.fontSize")}
              value={style.fontSize}
              min={4}
              max={512}
              sensitivity={0.5}
              format={(v) => v.toFixed(0)}
              width={56}
              onCommit={(v) => commitStyle({ ...style, fontSize: v }, { fontSize: v })}
            />
            <button
              type="button"
              data-testid="text-font-size-inc"
              aria-label={t("workbench.fontSizeIncrease")}
              onClick={() => {
                const next = Math.min(512, Math.round(style.fontSize) + 4);
                commitStyle({ ...style, fontSize: next }, { fontSize: next });
              }}
              style={{
                width: 22,
                height: 22,
                borderRadius: "var(--radius-xs)",
                border: "var(--bw-thin) solid var(--border-primary)",
                background: "var(--bg-raised)",
                color: "var(--text-primary)",
                fontSize: "var(--fs-xs)",
                cursor: "pointer",
              }}
            >
              +
            </button>
          </div>
        </Row>

        <Row label={t("inspector.field.textColor")}>
          <ColorSwatch
            label={t("inspector.field.textColor")}
            color={style.color}
            onCommit={(color) => commitStyle({ ...style, color }, { color })}
          />
        </Row>

        <Row label={t("workbench.palette.label")}>
          <div data-testid="text-palette-presets" style={{ display: "inline-flex", gap: 4 }}>
            {TEXT_PALETTE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                data-palette-preset={preset.id}
                title={t(preset.labelKey)}
                aria-label={t(preset.labelKey)}
                onClick={() =>
                  commitStyle(
                    {
                      ...style,
                      color: preset.color,
                      background: preset.background,
                      border: preset.border,
                      shadow: preset.shadow,
                    },
                    {
                      color: preset.color,
                      background: preset.background,
                      border: preset.border,
                      shadow: preset.shadow,
                    },
                  )
                }
                style={{
                  width: 22,
                  height: 20,
                  padding: 0,
                  borderRadius: "var(--radius-xs)",
                  border: "var(--bw-thin) solid var(--border-primary)",
                  background: preset.swatchBg,
                  color: preset.swatchFg,
                  fontSize: 10,
                  fontWeight: 700,
                  cursor: "pointer",
                  lineHeight: 1,
                }}
              >
                Aa
              </button>
            ))}
          </div>
        </Row>

        <Row label={t("inspector.field.alignment")}>
          <div style={{ display: "inline-flex", gap: 2 }}>
            {(["left", "center", "right"] as TextAlignment[]).map((a) => (
              <AlignButton
                key={a}
                align={a}
                active={style.alignment === a}
                title={t(`inspector.align.${a}`)}
                onClick={() => commitStyle({ ...style, alignment: a }, { alignment: a })}
              />
            ))}
          </div>
        </Row>

        <Row label={t("workbench.lineHeight")}>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <input
              type="range"
              aria-label={t("workbench.lineHeight")}
              min={80}
              max={240}
              step={5}
              value={Math.round((style.lineHeight ?? 1.2) * 100)}
              onChange={(event) => {
                const lh = Math.round(Number(event.target.value)) / 100;
                commitStyle({ ...style, lineHeight: lh }, { lineHeight: lh });
              }}
              style={{ width: 80 }}
            />
            <span style={{ fontSize: "var(--fs-xxs)", color: "var(--text-secondary)", minWidth: 28 }}>
              {(style.lineHeight ?? 1.2).toFixed(2)}x
            </span>
          </div>
        </Row>

        <ToggleColorRow
          label={t("inspector.field.background")}
          enabled={style.background.enabled}
          color={style.background.color}
          onToggle={(enabled) =>
            commitStyle(
              { ...style, background: { ...style.background, enabled } },
              { background: { ...style.background, enabled } },
            )
          }
          onColor={(color) =>
            commitStyle(
              { ...style, background: { ...style.background, color } },
              { background: { ...style.background, color } },
            )
          }
        />
        {style.background.enabled ? (
          <>
            <Row label={t("workbench.backgroundOpacity")}>
              <input
                type="range"
                aria-label={t("workbench.backgroundOpacity")}
                min={0}
                max={100}
                step={5}
                value={Math.round((style.background.color.a ?? 1) * 100)}
                onChange={(event) => {
                  const alpha = Math.max(0, Math.min(1, Number(event.target.value) / 100));
                  const nextBg = { ...style.background, color: { ...style.background.color, a: alpha } };
                  commitStyle({ ...style, background: nextBg }, { background: nextBg });
                }}
                style={{ width: 96 }}
              />
            </Row>
            <Row label={t("workbench.backgroundCornerRadius")}>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <input
                  type="range"
                  aria-label={t("workbench.backgroundCornerRadius")}
                  min={0}
                  max={48}
                  step={2}
                  value={Math.round(style.background.cornerRadius ?? 0)}
                  onChange={(event) => {
                    const radius = Math.max(0, Number(event.target.value));
                    const nextBg = { ...style.background, cornerRadius: radius };
                    commitStyle({ ...style, background: nextBg }, { background: nextBg });
                  }}
                  style={{ width: 80 }}
                />
                <span style={{ fontSize: "var(--fs-xxs)", color: "var(--text-secondary)", minWidth: 28 }}>
                  {Math.round(style.background.cornerRadius ?? 0)}px
                </span>
              </div>
            </Row>
          </>
        ) : null}

        <ToggleColorRow
          label={t("inspector.field.border")}
          enabled={style.border.enabled}
          color={style.border.color}
          onToggle={(enabled) =>
            commitStyle(
              { ...style, border: { ...style.border, enabled } },
              { border: { ...style.border, enabled } },
            )
          }
          onColor={(color) =>
            commitStyle(
              { ...style, border: { ...style.border, color } },
              { border: { ...style.border, color } },
            )
          }
        />

        <ToggleColorRow
          label={t("inspector.field.shadow")}
          enabled={style.shadow.enabled}
          color={style.shadow.color}
          onToggle={(enabled) =>
            commitStyle(
              { ...style, shadow: { ...style.shadow, enabled } },
              { shadow: { ...style.shadow, enabled } },
            )
          }
          onColor={(color) =>
            commitStyle(
              { ...style, shadow: { ...style.shadow, color } },
              { shadow: { ...style.shadow, color } },
            )
          }
        />
        {style.shadow.enabled ? (
          <Row label={t("workbench.shadowOpacity")}>
            <input
              type="range"
              aria-label={t("workbench.shadowOpacity")}
              min={0}
              max={100}
              step={5}
              value={Math.round((style.shadow.color.a ?? 1) * 100)}
              onChange={(event) => {
                const alpha = Math.max(0, Math.min(1, Number(event.target.value) / 100));
                const nextShadow = { ...style.shadow, color: { ...style.shadow.color, a: alpha } };
                commitStyle({ ...style, shadow: nextShadow }, { shadow: nextShadow });
              }}
              style={{ width: 96 }}
            />
          </Row>
        ) : null}

        <Row label={t("workbench.positionX")}>
          <ScrubbableNumberField
            ariaLabel={t("workbench.positionX")}
            value={clip.transform.centerX}
            min={0}
            max={1}
            sensitivity={0.005}
            format={(v) => v.toFixed(2)}
            width={56}
            onCommit={(v) => commitPosition("centerX", v)}
          />
        </Row>
        <Row label={t("workbench.positionY")}>
          <ScrubbableNumberField
            ariaLabel={t("workbench.positionY")}
            value={clip.transform.centerY}
            min={0}
            max={1}
            sensitivity={0.005}
            format={(v) => v.toFixed(2)}
            width={56}
            onCommit={(v) => commitPosition("centerY", v)}
          />
        </Row>
      </div>

      <div>
        <SectionLabel label={t("workbench.lockTitle")} />
        <p style={{ margin: "0 0 8px", fontSize: "var(--fs-xs)", color: "var(--text-tertiary)", lineHeight: 1.4 }}>
          {t("workbench.lockHelp")}
        </p>
        <LockRow
          label={t("workbench.lockSize")}
          checked={sizeLocked}
          onChange={(checked) => writeLocks({ size: checked, style: styleLocked, position: positionLocked })}
        />
        <LockRow
          label={t("workbench.lockStyle")}
          checked={styleLocked}
          onChange={(checked) => writeLocks({ size: sizeLocked, style: checked, position: positionLocked })}
        />
        <LockRow
          label={t("workbench.lockPosition")}
          checked={positionLocked}
          onChange={(checked) => writeLocks({ size: sizeLocked, style: styleLocked, position: checked })}
        />
      </div>

      <CueLinkSection clip={clip} t={t} />
    </section>
  );
}

function LockRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 28, fontSize: "var(--fs-xs)" }}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      {label}
    </label>
  );
}

function SectionLabel({ label }: { label: string }) {
  return (
    <div
      style={{
        marginBottom: "var(--space-sm)",
        fontSize: "var(--fs-xxs)",
        fontWeight: "var(--fw-semibold)",
        letterSpacing: "var(--tracking-wide)",
        color: "var(--text-muted)",
        textTransform: "uppercase",
      }}
    >
      {label}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div
      style={{
        minHeight: 24,
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "var(--space-sm)",
      }}
    >
      <span
        title={label}
        style={{
          minWidth: 0,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          fontSize: "var(--fs-xs)",
          color: "var(--text-tertiary)",
        }}
      >
        {label}
      </span>
      <span
        style={{ flexShrink: 0, display: "inline-flex", alignItems: "center", gap: "var(--space-xs)" }}
      >
        {children}
      </span>
    </div>
  );
}

/** A toggle checkbox + (when enabled) a color swatch, on one row. Used for the
 *  text background, border, and shadow fills. */
function ToggleColorRow({
  label,
  enabled,
  color,
  onToggle,
  onColor,
}: {
  label: string;
  enabled: boolean;
  color: Rgba;
  onToggle: (enabled: boolean) => void;
  onColor: (color: Rgba) => void;
}) {
  return (
    <Row label={label}>
      <input
        type="checkbox"
        aria-label={label}
        checked={enabled}
        style={{ accentColor: "var(--accent-primary)", cursor: "pointer" }}
        onChange={(e) => onToggle(e.target.checked)}
      />
      {enabled && <ColorSwatch label={label} color={color} onCommit={onColor} />}
    </Row>
  );
}

function AlignButton({
  align,
  active,
  title,
  onClick,
}: {
  align: TextAlignment;
  active: boolean;
  title: string;
  onClick: () => void;
}) {
  return (
    <button
      title={title}
      aria-label={title}
      aria-pressed={active}
      onClick={onClick}
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: 24,
        height: 24,
        color: active ? "var(--text-primary)" : "var(--text-tertiary)",
        background: active ? "var(--bg-raised)" : "transparent",
        border: `var(--bw-thin) solid ${active ? "var(--accent-primary)" : "var(--border-primary)"}`,
        borderRadius: "var(--radius-xs)",
        cursor: "pointer",
      }}
    >
      <Icon icon={ALIGN_ICON[align]} size={13} />
    </button>
  );
}

/** A native color picker bound to an `Rgba`. The picker edits RGB; alpha is
 *  preserved verbatim (text colors are usually opaque, fills keep their alpha). */
function ColorSwatch({
  label,
  color,
  onCommit,
}: {
  label: string;
  color: Rgba;
  onCommit: (color: Rgba) => void;
}) {
  return (
    <input
      aria-label={label}
      type="color"
      value={rgbaToHex(color)}
      onChange={(e) => onCommit({ ...hexToRgb(e.target.value), a: color.a })}
      style={{
        width: COLOR_SWATCH_SIZE,
        height: COLOR_SWATCH_SIZE,
        padding: 0,
        border: "var(--bw-thin) solid var(--border-primary)",
        borderRadius: RADIUS.xs,
        background: "transparent",
        cursor: "pointer",
      }}
    />
  );
}

function channelHex(value: number): string {
  const clamped = Math.max(0, Math.min(255, Math.round(value * 255)));
  return clamped.toString(16).padStart(2, "0");
}

function rgbaToHex(color: Rgba): string {
  return `#${channelHex(color.r)}${channelHex(color.g)}${channelHex(color.b)}`;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const raw = hex.replace("#", "");
  const expanded =
    raw.length === 3
      ? raw
          .split("")
          .map((ch) => ch + ch)
          .join("")
      : raw;
  const parsed = Number.parseInt(expanded, 16);
  if (!Number.isFinite(parsed)) return { r: 1, g: 1, b: 1 };
  return {
    r: ((parsed >> 16) & 0xff) / 255,
    g: ((parsed >> 8) & 0xff) / 255,
    b: (parsed & 0xff) / 255,
  };
}
