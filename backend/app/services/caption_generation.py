from __future__ import annotations

from pathlib import Path
from typing import Any

CAPTION_PRESETS: dict[str, dict[str, Any]] = {
    "bold_pop": {
        "name": "Bold Pop",
        "font_family": "Arial Black",
        "font_size": 58,
        "text_color": "#FFFFFF",
        "highlight_color": "#FACC15",
        "outline_color": "#000000",
        "background_color": "#000000",
        "background_opacity": 0.0,
        "show_background": False,
        "outline_width": 5,
        "shadow": 2,
        "position": "bottom",
        "uppercase": True,
        "max_words_per_line": 4,
    },
    "neon_glow": {
        "name": "Neon Glow",
        "font_family": "Arial",
        "font_size": 54,
        "text_color": "#F8FAFC",
        "highlight_color": "#22D3EE",
        "outline_color": "#0F172A",
        "background_color": "#09090B",
        "background_opacity": 0.35,
        "show_background": False,
        "outline_width": 4,
        "shadow": 3,
        "position": "center",
        "uppercase": True,
        "max_words_per_line": 3,
    },
    "podcast_box": {
        "name": "Podcast Pill",
        "font_family": "Arial",
        "font_size": 46,
        "text_color": "#FFFFFF",
        "highlight_color": "#A78BFA",
        "outline_color": "#000000",
        "background_color": "#09090B",
        "background_opacity": 0.72,
        "show_background": True,
        "outline_width": 2,
        "shadow": 0,
        "position": "bottom",
        "uppercase": False,
        "max_words_per_line": 5,
    },
    "clean_minimal": {
        "name": "Clean Minimal",
        "font_family": "Arial",
        "font_size": 44,
        "text_color": "#FFFFFF",
        "highlight_color": "#34D399",
        "outline_color": "#111827",
        "background_color": "#000000",
        "background_opacity": 0.45,
        "show_background": True,
        "outline_width": 1,
        "shadow": 1,
        "position": "bottom",
        "uppercase": False,
        "max_words_per_line": 6,
    },
    "viral_impact": {
        "name": "Viral Impact",
        "font_family": "Impact",
        "font_size": 62,
        "text_color": "#FFFFFF",
        "highlight_color": "#FB7185",
        "outline_color": "#000000",
        "background_color": "#000000",
        "background_opacity": 0.0,
        "show_background": False,
        "outline_width": 5,
        "shadow": 3,
        "position": "center",
        "uppercase": True,
        "max_words_per_line": 3,
    },
}


def hex_to_ass_color(hex_color: str, alpha: float = 1.0) -> str:
    """Convert #RRGGBB + alpha(0..1 opaque) to ASS &HAABBGGRR&."""
    cleaned = (hex_color or "#FFFFFF").lstrip("#")
    if len(cleaned) != 6:
        cleaned = "FFFFFF"
    r = int(cleaned[0:2], 16)
    g = int(cleaned[2:4], 16)
    b = int(cleaned[4:6], 16)
    a = int(round((1.0 - max(0.0, min(1.0, alpha))) * 255))
    return f"&H{a:02X}{b:02X}{g:02X}{r:02X}"


def _format_ass_time(seconds: float) -> str:
    s = max(0.0, float(seconds))
    hrs = int(s // 3600)
    mins = int((s % 3600) // 60)
    secs = int(s % 60)
    cs = int(round((s - int(s)) * 100))
    if cs >= 100:
        secs += 1
        cs = 0
    return f"{hrs}:{mins:02d}:{secs:02d}.{cs:02d}"


def _format_srt_time(seconds: float) -> str:
    s = max(0.0, float(seconds))
    hrs = int(s // 3600)
    mins = int((s % 3600) // 60)
    secs = int(s % 60)
    ms = int(round((s - int(s)) * 1000))
    if ms >= 1000:
        secs += 1
        ms = 0
    return f"{hrs:02d}:{mins:02d}:{secs:02d},{ms:03d}"


def collect_clip_words(
    segments: list[dict[str, Any]],
    clip_start: float,
    clip_end: float,
) -> list[dict[str, Any]]:
    """Extract clip-relative word timings from transcript segments."""
    words: list[dict[str, Any]] = []
    for seg in segments:
        s_start = float(seg.get("start_time", 0.0))
        s_end = float(seg.get("end_time", 0.0))
        if s_end <= clip_start or s_start >= clip_end:
            continue
        seg_words = seg.get("words_json") or []
        if seg_words:
            for w in seg_words:
                ws = float(w.get("start", s_start))
                we = float(w.get("end", ws + 0.25))
                if we <= clip_start or ws >= clip_end:
                    continue
                token = str(w.get("word", "")).strip()
                if not token:
                    continue
                words.append(
                    {
                        "word": token,
                        "start": round(max(0.0, ws - clip_start), 3),
                        "end": round(max(0.05, min(clip_end, we) - clip_start), 3),
                    }
                )
        else:
            # Synthesize even word timings strictly within real segment bounds
            tokens = (seg.get("text") or "").split()
            if not tokens:
                continue
            ov_start = max(s_start, clip_start)
            ov_end = min(s_end, clip_end)
            step = max(0.08, (ov_end - ov_start) / len(tokens))
            for idx, tok in enumerate(tokens):
                ws = ov_start + idx * step
                we = min(ov_end, ws + step)
                words.append(
                    {
                        "word": tok,
                        "start": round(max(0.0, ws - clip_start), 3),
                        "end": round(max(0.05, we - clip_start), 3),
                    }
                )
    return words


def chunk_words_into_lines(words: list[dict[str, Any]], max_words: int = 4) -> list[list[dict[str, Any]]]:
    groups: list[list[dict[str, Any]]] = []
    current: list[dict[str, Any]] = []
    for w in words:
        if current and (len(current) >= max_words or w["start"] - current[-1]["end"] > 0.7):
            groups.append(current)
            current = []
        current.append(w)
        if w["word"].endswith((".", "?", "!")) and len(current) >= 2:
            groups.append(current)
            current = []
    if current:
        groups.append(current)
    return groups


def _escape_ass_text(text: str) -> str:
    return text.replace("{", "(").replace("}", ")").replace("\\", "")


def generate_ass_subtitles(
    words: list[dict[str, Any]],
    output_path: Path,
    *,
    style_name: str = "bold_pop",
    custom_config: dict[str, Any] | None = None,
    video_width: int = 1080,
    video_height: int = 1920,
) -> Path:
    """Write a styled ASS subtitle file with word-level active highlighting."""
    preset = dict(CAPTION_PRESETS.get(style_name, CAPTION_PRESETS["bold_pop"]))
    if custom_config:
        preset.update({k: v for k, v in custom_config.items() if v is not None})

    # Scale font size proportionally to video height (baseline 1080px short edge)
    scale = min(video_width, video_height) / 1080.0
    font_size = max(22, int(round(float(preset["font_size"]) * scale)))
    font_family = str(preset.get("font_family", "Arial"))
    primary = hex_to_ass_color(str(preset.get("text_color", "#FFFFFF")), 1.0)
    highlight = hex_to_ass_color(str(preset.get("highlight_color", "#FACC15")), 1.0)
    outline_col = hex_to_ass_color(str(preset.get("outline_color", "#000000")), 1.0)
    bg_alpha = float(preset.get("background_opacity", 0.5))
    show_bg = bool(preset.get("show_background", False))
    back_col = hex_to_ass_color(str(preset.get("background_color", "#000000")), bg_alpha if show_bg else 0.0)
    border_style = 3 if show_bg else 1
    outline_w = max(1, int(round(float(preset.get("outline_width", 4)) * scale)))
    if show_bg:
        outline_w = max(6, int(round(12 * scale)))
    shadow_w = 0 if show_bg else max(0, int(round(float(preset.get("shadow", 2)) * scale)))

    position = str(preset.get("position", "bottom"))
    alignment = {"top": 8, "center": 5, "bottom": 2}.get(position, 2)
    margin_v = int(video_height * (0.14 if position == "bottom" else 0.10 if position == "top" else 0.05))
    margin_lr = max(24, int(video_width * 0.07))
    uppercase = bool(preset.get("uppercase", False))
    max_words = max(1, min(10, int(preset.get("max_words_per_line", 4))))

    header = f"""[Script Info]
Title: ClipGenius AI Captions
ScriptType: v4.00+
PlayResX: {video_width}
PlayResY: {video_height}
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,{font_family},{font_size},{primary},{highlight},{back_col if show_bg else outline_col},{back_col},1,0,0,0,100,100,0,0,{border_style},{outline_w},{shadow_w},{alignment},{margin_lr},{margin_lr},{margin_v},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""

    lines: list[str] = []
    groups = chunk_words_into_lines(words, max_words=max_words)
    for group in groups:
        for active_idx, active_word in enumerate(group):
            w_start = active_word["start"]
            w_end = max(w_start + 0.08, active_word["end"])
            # Extend smoothly to next word start in same chunk to avoid flicker
            if active_idx + 1 < len(group):
                w_end = max(w_end, group[active_idx + 1]["start"])
            parts: list[str] = []
            for j, w in enumerate(group):
                txt = _escape_ass_text(w["word"].upper() if uppercase else w["word"])
                if j == active_idx:
                    parts.append(f"{{\\c{highlight}}}{txt}{{\\c{primary}}}")
                else:
                    parts.append(txt)
            line_text = " ".join(parts)
            lines.append(
                f"Dialogue: 0,{_format_ass_time(w_start)},{_format_ass_time(w_end)},Default,,0,0,0,,{line_text}"
            )

    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(header + "\n".join(lines) + "\n", encoding="utf-8")
    return output_path


def generate_srt(words: list[dict[str, Any]], max_words: int = 6) -> str:
    groups = chunk_words_into_lines(words, max_words=max_words)
    blocks: list[str] = []
    for idx, g in enumerate(groups, start=1):
        start = _format_srt_time(g[0]["start"])
        end = _format_srt_time(max(g[0]["start"] + 0.4, g[-1]["end"]))
        text = " ".join(w["word"] for w in g)
        blocks.append(f"{idx}\n{start} --> {end}\n{text}")
    return "\n\n".join(blocks) + ("\n" if blocks else "")
