from __future__ import annotations

import re
from typing import Any

from app.services.ai_analysis import VALID_CATEGORIES

# Lexical cues used ONLY by the clearly labeled local rule-based transcript analyzer
# when no external LLM API key is configured. Operates strictly on the real Whisper transcript.
CATEGORY_KEYWORDS: dict[str, list[str]] = {
    "Funny": ["laugh", "funny", "joke", "hilarious", "crazy", "ridiculous", "literally", "weird", "wild", "comedy"],
    "Motivational": [
        "believe", "success", "dream", "mindset", "discipline", "habit", "never give up",
        "potential", "future", "focus", "grind", "courage", "grow", "consistency", "purpose", "achieve",
    ],
    "Educational": [
        "how", "why", "because", "step", "strategy", "framework", "lesson", "research",
        "data", "actually", "means", "explain", "important", "understand", "example", "learn", "build", "system",
    ],
    "Emotional": [
        "love", "heart", "afraid", "fear", "hurt", "lost", "grateful", "proud", "family",
        "struggle", "pain", "tears", "honest", "vulnerable", "miss", "life",
    ],
    "Interesting Discussions": [
        "think", "agree", "disagree", "opinion", "debate", "truth", "society", "culture",
        "question", "perspective", "problem", "solution", "change", "world", "people",
    ],
    "Viral Moments": [
        "secret", "mistake", "nobody", "everyone", "shocking", "stop", "truth", "worst",
        "best", "biggest", "never", "always", "unbelievable", "actually", "warning",
    ],
}

HOOK_STARTERS = (
    "why ", "how ", "what if", "the truth", "nobody ", "most people", "here is", "here's",
    "stop ", "never ", "imagine ", "the biggest", "the real", "let me tell", "i realized",
    "actually,", "listen", "you know", "if you want",
)


def _snap_to_segment_boundaries(
    raw_start: float,
    raw_end: float,
    segments: list[dict[str, Any]],
    total_duration: float,
) -> tuple[float, float, str]:
    if not segments:
        return round(max(0.0, raw_start), 2), round(min(total_duration, raw_end), 2), ""

    # Snap start to nearest segment start within range
    start_seg = min(segments, key=lambda s: abs(float(s["start_time"]) - raw_start))
    # Snap end to nearest segment end >= start_seg
    valid_end_segs = [s for s in segments if float(s["end_time"]) >= float(start_seg["end_time"])]
    end_seg = min(valid_end_segs or segments, key=lambda s: abs(float(s["end_time"]) - raw_end))

    s_time = max(0.0, float(start_seg["start_time"]))
    e_time = min(total_duration, float(end_seg["end_time"])) if total_duration > 0 else float(end_seg["end_time"])
    if e_time <= s_time:
        e_time = min(total_duration, s_time + 15.0)

    joined = " ".join(
        s["text"].strip()
        for s in segments
        if float(s["end_time"]) > s_time and float(s["start_time"]) < e_time
    ).strip()
    return round(s_time, 2), round(e_time, 2), joined


def _dedupe_overlaps(candidates: list[dict[str, Any]], max_clips: int) -> list[dict[str, Any]]:
    ranked = sorted(candidates, key=lambda c: c["engagement_score"], reverse=True)
    selected: list[dict[str, Any]] = []
    for cand in ranked:
        if len(selected) >= max_clips:
            break
        overlaps = False
        for existing in selected:
            ov_start = max(cand["start_time"], existing["start_time"])
            ov_end = min(cand["end_time"], existing["end_time"])
            ov_dur = max(0.0, ov_end - ov_start)
            shorter = max(1.0, min(cand["duration"], existing["duration"]))
            if ov_dur / shorter > 0.30:
                overlaps = True
                break
        if not overlaps:
            selected.append(cand)
    return sorted(selected, key=lambda c: c["engagement_score"], reverse=True)


def normalize_llm_clips(
    raw_clips: list[dict[str, Any]],
    segments: list[dict[str, Any]],
    *,
    total_duration: float,
    max_clips: int = 12,
    source_engine: str = "llm",
) -> list[dict[str, Any]]:
    normalized: list[dict[str, Any]] = []
    for item in raw_clips:
        try:
            raw_start = float(item.get("start_time", 0.0))
            raw_end = float(item.get("end_time", 0.0))
        except (TypeError, ValueError):
            continue
        if raw_end <= raw_start + 3.0:
            continue

        s_time, e_time, transcript_text = _snap_to_segment_boundaries(raw_start, raw_end, segments, total_duration)
        dur = round(e_time - s_time, 2)
        if dur < 4.0:
            continue

        cat = str(item.get("category") or "Viral Moments").strip()
        if cat not in VALID_CATEGORIES:
            cat = "Viral Moments"

        score = max(10, min(99, int(round(float(item.get("engagement_score", 78))))))
        hook = max(10, min(99, int(round(float(item.get("hook_strength", score))))))
        title = str(item.get("title") or "").strip()[:240] or _generate_title_from_text(transcript_text)
        desc = str(item.get("description") or "").strip() or (transcript_text[:180] + ("..." if len(transcript_text) > 180 else ""))
        reason = str(item.get("selection_reason") or "").strip() or "Selected for strong context and complete thought."

        normalized.append(
            {
                "title": title,
                "start_time": s_time,
                "end_time": e_time,
                "duration": dur,
                "transcript_text": transcript_text,
                "category": cat,
                "engagement_score": score,
                "hook_strength": hook,
                "description": desc,
                "selection_reason": reason,
                "source_engine": source_engine,
            }
        )

    return _dedupe_overlaps(normalized, max_clips=max_clips)


def _generate_title_from_text(text: str) -> str:
    clean = re.sub(r"\s+", " ", (text or "").strip())
    if not clean:
        return "Highlighted Moment"
    first_sentence = re.split(r"(?<=[.!?])\s+", clean)[0]
    words = first_sentence.split()
    if len(words) > 9:
        return " ".join(words[:8]).rstrip(",;:") + "..."
    return first_sentence.rstrip(".")


def _score_window(text: str, duration: float, target_min: float, target_max: float, segments_in_window: list[dict[str, Any]]) -> dict[str, Any]:
    lower = text.lower()
    words = re.findall(r"[a-zA-Z0-9']+", lower)
    wc = len(words)

    # Category match
    best_cat = "Interesting Discussions"
    best_hits = 0
    for cat, kws in CATEGORY_KEYWORDS.items():
        hits = sum(1 for kw in kws if kw in lower)
        if hits > best_hits:
            best_hits = hits
            best_cat = cat

    # Hook detection on opening text
    opening = " ".join(lower.split()[:12])
    hook = 54
    if any(opening.startswith(hs) for hs in HOOK_STARTERS):
        hook += 18
    if "?" in text[:140]:
        hook += 12
    if "!" in text[:140]:
        hook += 6
    if any(ch.isdigit() for ch in text[:120]):
        hook += 6

    # Pacing (ideal podcast rate ~2.0–3.2 words/sec)
    wps = wc / max(duration, 1.0)
    pacing_bonus = 10 if 1.8 <= wps <= 3.6 else 4 if 1.2 <= wps <= 4.2 else 0

    # Length bonus
    len_bonus = 8 if target_min <= duration <= target_max else 3

    # Conversation dynamism (speaker turns)
    speakers = {s.get("speaker_label") for s in segments_in_window}
    speaker_bonus = 6 if len(speakers) > 1 else 0

    # Complete sentence ending bonus
    end_bonus = 6 if text.rstrip().endswith((".", "?", "!")) else 0

    # Numbers/stats & question density
    q_bonus = min(8, text.count("?") * 4)

    engagement = min(96, max(45, 42 + best_hits * 5 + pacing_bonus + len_bonus + speaker_bonus + end_bonus + q_bonus + int((hook - 54) * 0.4)))
    hook_final = min(96, max(45, hook))

    reasons = []
    if best_hits >= 2:
        reasons.append(f"strong {best_cat.lower()} keyword signals")
    if "?" in text:
        reasons.append("thought-provoking question")
    if len(speakers) > 1:
        reasons.append("multi-speaker exchange")
    if end_bonus:
        reasons.append("clean sentence resolution")
    if not reasons:
        reasons.append("balanced speaking pace and self-contained context")

    return {
        "category": best_cat,
        "engagement_score": engagement,
        "hook_strength": hook_final,
        "selection_reason": f"Local rule scorer: {', '.join(reasons)}. (Add an LLM API key in backend/.env for deep semantic analysis.)",
    }


def detect_clips_local_rules(
    segments: list[dict[str, Any]],
    *,
    total_duration: float,
    min_clips: int = 5,
    max_clips: int = 12,
    min_duration: float = 15.0,
    max_duration: float = 75.0,
) -> list[dict[str, Any]]:
    """
    Deterministic NLP/transcript-based moment detector operating strictly on
    real Whisper transcript segments (used when no LLM API key is configured).
    """
    if not segments:
        return []

    effective_dur = total_duration or float(segments[-1]["end_time"])
    # Adapt target window for very short videos
    if effective_dur < min_duration * 1.5:
        target_min = max(4.0, effective_dur * 0.35)
        target_max = max(target_min + 3.0, min(effective_dur, max_duration))
    else:
        target_min = min_duration
        target_max = max_duration

    candidates: list[dict[str, Any]] = []
    n = len(segments)

    for i in range(n):
        start_t = float(segments[i]["start_time"])
        # Build a natural window starting at segment i
        window_segs: list[dict[str, Any]] = []
        j = i
        while j < n:
            window_segs.append(segments[j])
            end_t = float(segments[j]["end_time"])
            dur = end_t - start_t
            seg_text = (segments[j]["text"] or "").strip()
            if dur >= target_min and (seg_text.endswith((".", "?", "!")) or dur >= target_max * 0.85):
                break
            if dur >= target_max:
                break
            j += 1

        if not window_segs:
            continue
        end_t = float(window_segs[-1]["end_time"])
        dur = round(end_t - start_t, 2)
        if dur < 4.0:
            continue
        if len(candidates) > 0 and dur < target_min * 0.7 and effective_dur > target_min * 1.5:
            continue

        joined = " ".join(s["text"].strip() for s in window_segs).strip()
        if len(joined.split()) < 6:
            continue

        scored = _score_window(joined, dur, target_min, target_max, window_segs)
        title = _generate_title_from_text(joined)
        desc = joined[:190].rstrip() + ("..." if len(joined) > 190 else "")

        candidates.append(
            {
                "title": title,
                "start_time": round(start_t, 2),
                "end_time": round(end_t, 2),
                "duration": dur,
                "transcript_text": joined,
                "category": scored["category"],
                "engagement_score": scored["engagement_score"],
                "hook_strength": scored["hook_strength"],
                "description": desc,
                "selection_reason": scored["selection_reason"],
                "source_engine": "local_rules",
            }
        )

    deduped = _dedupe_overlaps(candidates, max_clips=max_clips)

    # Guarantee at least 1 real clip if the video has speech but was very short
    if not deduped and segments:
        s_t = round(float(segments[0]["start_time"]), 2)
        e_t = round(float(segments[-1]["end_time"]), 2)
        txt = " ".join(s["text"].strip() for s in segments).strip()
        scored = _score_window(txt, max(1.0, e_t - s_t), 4.0, max(10.0, e_t - s_t), segments)
        deduped = [
            {
                "title": _generate_title_from_text(txt),
                "start_time": s_t,
                "end_time": e_t,
                "duration": round(max(0.5, e_t - s_t), 2),
                "transcript_text": txt,
                "category": scored["category"],
                "engagement_score": scored["engagement_score"],
                "hook_strength": scored["hook_strength"],
                "description": txt[:190],
                "selection_reason": scored["selection_reason"],
                "source_engine": "local_rules",
            }
        ]

    return deduped[:max_clips]
