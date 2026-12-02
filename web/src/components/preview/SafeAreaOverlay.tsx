/**
 * Preview-only safe area guide overlay (never rendered into exported video).
 *
 * Modes:
 * - `youtube16x9`: Action-safe (3.5% margin), title-safe (5% margin), bottom
 *   14% YouTube caption / player-control clearance line, and center cross ticks.
 * - `youtubeEndScreen`: Title-safe box + YouTube 16:9 End Screen clickable
 *   video card zones + circular Subscribe avatar zone + bottom player clearance.
 */

import { useT } from "../../i18n";
import type { SafeAreaGuideMode } from "../../store/uiStore";

export function SafeAreaOverlay({ mode }: { mode: SafeAreaGuideMode }) {
  const t = useT();
  if (mode === "off") return null;

  return (
    <div
      data-testid="preview-safe-area-overlay"
      data-safe-area-mode={mode}
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: 0,
        pointerEvents: "none",
        zIndex: 5,
      }}
    >
      <svg
        viewBox="0 0 1600 900"
        preserveAspectRatio="none"
        style={{ width: "100%", height: "100%", display: "block" }}
      >
        {/* Title-safe (5% inset) */}
        <rect
          x={80}
          y={45}
          width={1440}
          height={810}
          fill="none"
          stroke="rgba(255, 255, 255, 0.45)"
          strokeWidth={2}
          strokeDasharray="10 8"
        />
        {mode === "youtube16x9" ? (
          <>
            {/* Action-safe (3.5% inset) */}
            <rect
              x={56}
              y={31.5}
              width={1488}
              height={837}
              fill="none"
              stroke="rgba(255, 255, 255, 0.25)"
              strokeWidth={1.5}
            />
            {/* Bottom 14% YouTube captions / player controls clearance */}
            <line
              x1={80}
              y1={774}
              x2={1520}
              y2={774}
              stroke="rgba(255, 210, 90, 0.78)"
              strokeWidth={2}
              strokeDasharray="8 6"
            />
            {/* Center crosshair ticks */}
            <line x1={780} y1={450} x2={820} y2={450} stroke="rgba(255,255,255,0.4)" strokeWidth={1.5} />
            <line x1={800} y1={430} x2={800} y2={470} stroke="rgba(255,255,255,0.4)" strokeWidth={1.5} />
          </>
        ) : (
          <>
            {/* YouTube End Screen: 2 clickable 16:9 video cards + circular subscribe avatar */}
            <rect
              x={110}
              y={260}
              width={490}
              height={276}
              rx={14}
              fill="rgba(255, 255, 255, 0.06)"
              stroke="rgba(120, 210, 255, 0.85)"
              strokeWidth={2.5}
              strokeDasharray="10 6"
            />
            <rect
              x={1000}
              y={260}
              width={490}
              height={276}
              rx={14}
              fill="rgba(255, 255, 255, 0.06)"
              stroke="rgba(120, 210, 255, 0.85)"
              strokeWidth={2.5}
              strokeDasharray="10 6"
            />
            <circle
              cx={800}
              cy={398}
              r={108}
              fill="rgba(255, 255, 255, 0.06)"
              stroke="rgba(255, 160, 120, 0.85)"
              strokeWidth={2.5}
              strokeDasharray="8 6"
            />
            <line
              x1={80}
              y1={774}
              x2={1520}
              y2={774}
              stroke="rgba(255, 210, 90, 0.65)"
              strokeWidth={2}
              strokeDasharray="8 6"
            />
          </>
        )}
      </svg>
      <span
        style={{
          position: "absolute",
          top: 6,
          right: 8,
          padding: "1px 6px",
          borderRadius: 4,
          background: "rgba(0, 0, 0, 0.65)",
          color: "rgba(255, 255, 255, 0.9)",
          fontSize: 10,
          lineHeight: 1.4,
        }}
      >
        {t(`safeArea.mode.${mode}`)}
      </span>
    </div>
  );
}
