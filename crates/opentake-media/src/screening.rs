//! Local import-time shot-cut detection and camera stability screening.
//!
//! Uses FFmpeg to decode downscaled 64x36 grayscale frames into memory (fast,
//! zero external FFmpeg filter dependencies like `libvidstab`), detects abrupt
//! scene cuts from frame-to-frame luminance MAD spikes, and classifies camera
//! steadiness (`Steady` vs `Shaky`) from high-frequency centroid jitter.

use std::path::Path;
use std::process::{Command, Stdio};

use serde::{Deserialize, Serialize};

use crate::ff;

const FRAME_W: usize = 64;
const FRAME_H: usize = 36;
const FRAME_BYTES: usize = FRAME_W * FRAME_H;

/// Classification label surfaced to the rough-cut screening wall.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ScreeningStability {
    Steady,
    Shaky,
}

/// Tuning knobs for local screening analysis (no hidden hardcoded magic values).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ScreeningOptions {
    pub sample_fps: f64,
    pub shot_cut_mad_threshold: f64,
    pub min_cut_spacing_sec: f64,
    pub shaky_jitter_threshold: f64,
}

impl Default for ScreeningOptions {
    fn default() -> Self {
        Self {
            sample_fps: 6.0,
            shot_cut_mad_threshold: 35.0,
            min_cut_spacing_sec: 0.4,
            shaky_jitter_threshold: 1.2,
        }
    }
}

/// Output of local import-time shot-cut and stability screening.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaScreeningReport {
    pub shot_cuts_seconds: Vec<f64>,
    pub mean_motion_mad: f64,
    pub jitter_score: f64,
    pub stability: ScreeningStability,
    pub sampled_frames: usize,
}

/// Pure frame-buffer analyzer (directly unit-testable without FFmpeg).
pub fn analyze_gray_frames(
    raw_gray: &[u8],
    options: ScreeningOptions,
) -> MediaScreeningReport {
    let frame_count = raw_gray.len() / FRAME_BYTES;
    if frame_count < 2 {
        return MediaScreeningReport {
            shot_cuts_seconds: Vec::new(),
            mean_motion_mad: 0.0,
            jitter_score: 0.0,
            stability: ScreeningStability::Steady,
            sampled_frames: frame_count,
        };
    }

    let fps = options.sample_fps.max(0.5);
    let mut shot_cuts_seconds = Vec::new();
    let mut last_cut_sec = -10.0f64;

    let mut centroids: Vec<(f64, f64)> = Vec::with_capacity(frame_count);
    for f in 0..frame_count {
        let slice = &raw_gray[f * FRAME_BYTES..(f + 1) * FRAME_BYTES];
        let mut sum_w = 0.0f64;
        let mut sum_x = 0.0f64;
        let mut sum_y = 0.0f64;
        for y in 0..FRAME_H {
            for x in 0..FRAME_W {
                let v = slice[y * FRAME_W + x] as f64;
                sum_w += v;
                sum_x += v * x as f64;
                sum_y += v * y as f64;
            }
        }
        if sum_w > 1.0 {
            centroids.push((sum_x / sum_w, sum_y / sum_w));
        } else {
            centroids.push((FRAME_W as f64 * 0.5, FRAME_H as f64 * 0.5));
        }
    }

    let mut mad_sum = 0.0f64;
    let mut mad_count = 0usize;
    let mut jitter_sum = 0.0f64;
    let mut jitter_count = 0usize;

    for f in 1..frame_count {
        let prev = &raw_gray[(f - 1) * FRAME_BYTES..f * FRAME_BYTES];
        let curr = &raw_gray[f * FRAME_BYTES..(f + 1) * FRAME_BYTES];
        let mut abs_diff = 0u64;
        for i in 0..FRAME_BYTES {
            abs_diff += prev[i].abs_diff(curr[i]) as u64;
        }
        let mad = abs_diff as f64 / FRAME_BYTES as f64;
        let t_sec = f as f64 / fps;

        if mad >= options.shot_cut_mad_threshold
            && (t_sec - last_cut_sec) >= options.min_cut_spacing_sec
        {
            shot_cuts_seconds.push((t_sec * 100.0).round() / 100.0);
            last_cut_sec = t_sec;
            continue;
        }

        mad_sum += mad;
        mad_count += 1;

        if f >= 2 {
            // Second-order displacement (acceleration) distinguishes handheld shake
            // from steady pans or static shots.
            let (x0, y0) = centroids[f - 2];
            let (x1, y1) = centroids[f - 1];
            let (x2, y2) = centroids[f];
            let ax = (x2 - x1) - (x1 - x0);
            let ay = (y2 - y1) - (y1 - y0);
            jitter_sum += (ax * ax + ay * ay).sqrt();
            jitter_count += 1;
        }
    }

    let mean_motion_mad = if mad_count > 0 {
        mad_sum / mad_count as f64
    } else {
        0.0
    };
    let jitter_score = if jitter_count > 0 {
        jitter_sum / jitter_count as f64
    } else {
        0.0
    };
    let stability = if jitter_score >= options.shaky_jitter_threshold {
        ScreeningStability::Shaky
    } else {
        ScreeningStability::Steady
    };

    MediaScreeningReport {
        shot_cuts_seconds,
        mean_motion_mad,
        jitter_score,
        stability,
        sampled_frames: frame_count,
    }
}

/// Run local FFmpeg-backed shot-cut and stability screening on a video file.
pub fn analyze_media_screening(
    path: &Path,
    options: ScreeningOptions,
) -> Result<MediaScreeningReport, String> {
    let vf = format!(
        "fps={},scale={}:{},format=gray",
        options.sample_fps.max(0.5),
        FRAME_W,
        FRAME_H
    );
    let output = Command::new(ff::ffmpeg_path())
        .args(["-v", "error", "-i"])
        .arg(path)
        .args(["-vf", &vf, "-f", "rawvideo", "-pix_fmt", "gray", "pipe:1"])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .map_err(|e| format!("failed to spawn ffmpeg for screening: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("ffmpeg screening failed: {stderr}"));
    }

    Ok(analyze_gray_frames(&output.stdout, options))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn encode_lavfi(path: &Path, filter: &str) {
        let status = Command::new(ff::ffmpeg_path())
            .args([
                "-y", "-v", "error", "-f", "lavfi", "-i", filter, "-c:v", "libx264", "-pix_fmt",
                "yuv420p",
            ])
            .arg(path)
            .status()
            .expect("spawn ffmpeg lavfi");
        assert!(status.success(), "lavfi encode failed");
    }

    #[test]
    fn classifies_steady_and_shaky_synthetic_videos_and_detects_shot_cuts() {
        if !ff::ffmpeg_available() {
            return;
        }
        let dir = tempfile::tempdir().expect("tempdir");
        let steady_path = dir.path().join("steady.mp4");
        let shaky_path = dir.path().join("shaky.mp4");
        let cut_path = dir.path().join("cut.mp4");

        // 1. Steady shot: fixed white box on dark background.
        encode_lavfi(
            &steady_path,
            "color=c=black:s=160x90:r=12:d=2,drawbox=x=60:y=30:w=40:h=30:color=white:t=fill",
        );

        // 2. Shaky handheld probe: box oscillates aggressively every frame.
        encode_lavfi(
            &shaky_path,
            "color=c=black:s=160x90:r=12:d=2,geq=lum='if(between(X,60+35*sin(N*2.5),100+35*sin(N*2.5))*between(Y,30+20*cos(N*3.1),60+20*cos(N*3.1)),255,0)':cb=128:cr=128",
        );

        // 3. Two-shot cut: 1s black followed by 1s bright white.
        let status = Command::new(ff::ffmpeg_path())
            .args([
                "-y",
                "-v",
                "error",
                "-f",
                "lavfi",
                "-i",
                "color=c=black:s=160x90:r=12:d=1",
                "-f",
                "lavfi",
                "-i",
                "color=c=white:s=160x90:r=12:d=1",
                "-filter_complex",
                "[0:v][1:v]concat=n=2:v=1:a=0[v]",
                "-map",
                "[v]",
                "-c:v",
                "libx264",
                "-pix_fmt",
                "yuv420p",
            ])
            .arg(&cut_path)
            .status()
            .expect("spawn ffmpeg cut");
        assert!(status.success());

        let opts = ScreeningOptions::default();
        let steady = analyze_media_screening(&steady_path, opts).expect("steady screening");
        let shaky = analyze_media_screening(&shaky_path, opts).expect("shaky screening");
        let cut = analyze_media_screening(&cut_path, opts).expect("cut screening");

        assert_eq!(steady.stability, ScreeningStability::Steady);
        assert_eq!(shaky.stability, ScreeningStability::Shaky);
        assert!(
            shaky.jitter_score > steady.jitter_score * 5.0,
            "shaky jitter ({}) should far exceed steady ({})",
            shaky.jitter_score,
            steady.jitter_score
        );
        assert!(
            !cut.shot_cuts_seconds.is_empty(),
            "expected at least one detected shot cut"
        );
    }
}
