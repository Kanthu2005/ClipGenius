from __future__ import annotations

import json
import logging
import re
import time
from typing import Any

import httpx

from app.config import get_settings

logger = logging.getLogger(__name__)

VALID_CATEGORIES = [
    "Viral Moments",
    "Funny",
    "Educational",
    "Motivational",
    "Emotional",
    "Interesting Discussions",
]

# Ordered fallback chain when primary Gemini model hits temporary 503/429/404
GEMINI_FALLBACK_MODELS = [
    "gemini-3.5-flash-lite",
    "gemini-3.5-flash",
    "gemini-flash-latest",
    "gemini-3.1-flash-lite",
    "gemini-3-flash-preview",
    "gemini-2.5-flash-lite",
    "gemini-2.5-flash",
]


def _format_segment_line(seg: dict[str, Any]) -> str:
    return f"[{seg['start_time']:.1f}s - {seg['end_time']:.1f}s] {seg.get('speaker_label', 'Speaker 1')}: {seg['text']}"


def _chunk_segments(segments: list[dict[str, Any]], max_chars: int = 30000, overlap_segments: int = 4) -> list[list[dict[str, Any]]]:
    """Split long transcripts into overlapping chunks so the entire video is analyzed."""
    if not segments:
        return []
    chunks: list[list[dict[str, Any]]] = []
    cur: list[dict[str, Any]] = []
    cur_len = 0

    for seg in segments:
        line_len = len(_format_segment_line(seg)) + 1
        if cur and cur_len + line_len > max_chars:
            chunks.append(cur)
            # Keep last few segments as overlap so scenes at boundaries aren't cut
            overlap = cur[-overlap_segments:] if overlap_segments > 0 else []
            cur = list(overlap)
            cur_len = sum(len(_format_segment_line(s)) + 1 for s in cur)
        cur.append(seg)
        cur_len += line_len

    if cur:
        chunks.append(cur)
    return chunks


def _build_moment_prompt(
    segments: list[dict[str, Any]],
    total_duration: float,
    min_clips: int,
    max_clips: int,
    min_duration: float,
    max_duration: float,
    chunk_label: str = "",
) -> str:
    transcript_block = "\n".join(_format_segment_line(s) for s in segments)
    cats = ", ".join(VALID_CATEGORIES)
    window_start = float(segments[0]["start_time"]) if segments else 0.0
    window_end = float(segments[-1]["end_time"]) if segments else total_duration
    scope_note = f" ({chunk_label}, covering {window_start:.1f}s to {window_end:.1f}s of a {total_duration:.1f}s video)" if chunk_label else f" (total duration: {total_duration:.1f} seconds)"

    return f"""You are a world-class viral short-form video producer and film/podcast editor.
Analyze this timestamped transcript{scope_note} and pick ONLY the truly BEST, most compelling, standalone moments for YouTube Shorts, Instagram Reels, and TikTok.

PRIORITIZE HIGH-IMPACT MOMENTS:
- Dramatic confrontations, plot twists, reveals, or emotional peaks
- Hilarious banter, sharp punchlines, or unforgettable comebacks
- Bold/contrarian opinions, life lessons, or deeply quotable statements
- Fascinating explanations, storytelling climaxes, or surprising facts
- Thought-provoking exchanges that make viewers stop scrolling immediately

AVOID:
- Generic greetings, filler talk, incomplete questions (like "What is it?" or "Why should we leave?"), or contextless fragments
- Single-name/nonsense titles or overly short clips under {max(12.0, min_duration):.0f}s unless extraordinarily punchy
- Overlapping or duplicate clips

STRICT RULES:
1. Return {min_clips} to {max_clips} standout clips from this transcript section.
2. Target duration per clip: {min_duration:.0f}–{max_duration:.0f} seconds (stay within [{window_start:.1f}, {window_end:.1f}]).
3. Begin at the hook/natural sentence start and end cleanly after the payoff or punchline.
4. Write punchy, curiosity-driven English titles (5–10 words) that summarize the actual moment (never raw fragmented words).
5. Assign ONE exact category from: {cats}
6. Score honestly and sharply (avoid giving every clip 96 — differentiate the truly best clip!).
7. Note: the transcript may be auto-transcribed or translated from another language; infer context carefully and produce crisp, meaningful English titles and descriptions.

Return ONLY valid JSON with this exact schema:
{{
  "clips": [
    {{
      "title": "Compelling 5-10 word hook title",
      "start_time": 12.5,
      "end_time": 54.0,
      "category": "Viral Moments",
      "engagement_score": 91,
      "hook_strength": 94,
      "description": "Sharp 1-2 sentence summary of what happens and why viewers stay until the end.",
      "selection_reason": "Specific editorial reason this exact moment stands out above the rest of the video."
    }}
  ]
}}

TRANSCRIPT:
{transcript_block}
"""


def _build_youtube_video_prompt(
    title: str | None,
    duration_seconds: float | None,
    min_clips: int,
    max_clips: int,
    min_duration: float,
    max_duration: float,
) -> str:
    cats = ", ".join(VALID_CATEGORIES)
    dur_hint = f" (approximate duration: {duration_seconds:.0f} seconds)" if duration_seconds else ""
    title_hint = f' titled "{title}"' if title else ""
    return f"""You are a world-class viral short-form video producer.
Watch and analyze this YouTube video{title_hint}{dur_hint} completely, including its speech, tone, visuals, humor, reveals, and emotional peaks.

Identify the {min_clips} to {max_clips} ABSOLUTE BEST, most engaging, self-contained clips for YouTube Shorts, Instagram Reels, and TikTok.

STRICT RULES:
1. Give ACCURATE start_time and end_time in SECONDS (floating point) matching the exact moments in the video.
2. Each clip should be roughly {min_duration:.0f}–{max_duration:.0f} seconds (shorter only if the entire video is short).
3. Start right on the hook or beginning of the moment; end cleanly on the payoff/conclusion. No overlapping or duplicate clips.
4. Write compelling, curiosity-driven titles (5–10 words), clear descriptions, and specific selection reasons.
5. Include a short verbatim quote or summary of what is spoken during the clip in `transcript_text`.
6. Assign ONE exact category from: {cats}
7. Differentiate engagement_score (0–100) and hook_strength (0–100) honestly so the very best clip ranks #1.
8. Also identify approximate speakers in `speakers` (if distinguishable).

Return ONLY valid JSON with this exact schema:
{{
  "summary": "Brief 1-2 sentence summary of the full video.",
  "language": "en",
  "duration_seconds": 600.0,
  "speakers": [
    {{
      "label": "Speaker 1",
      "display_name": "Host / Main Speaker",
      "estimated_seconds": 300.0
    }}
  ],
  "clips": [
    {{
      "title": "Compelling 5-10 word hook title",
      "start_time": 42.0,
      "end_time": 88.5,
      "transcript_text": "What is said or happens in this exact moment...",
      "category": "Viral Moments",
      "engagement_score": 93,
      "hook_strength": 95,
      "description": "Concise 1-2 sentence summary of why viewers will watch to the end.",
      "selection_reason": "Specific reason this clip stands out as a top viral short."
    }}
  ]
}}
"""


def _extract_json_object(raw_text: str) -> dict[str, Any]:
    text = (raw_text or "").strip()
    text = re.sub(r"^```(?:json)?\s*", "", text, flags=re.IGNORECASE)
    text = re.sub(r"\s*```$", "", text)
    try:
        parsed = json.loads(text)
    except json.JSONDecodeError:
        match = re.search(r"\{[\s\S]*\}", text)
        if not match:
            arr_match = re.search(r"\[[\s\S]*\]", text)
            if not arr_match:
                raise ValueError("LLM did not return valid JSON.")
            return {"clips": json.loads(arr_match.group(0))}
        parsed = json.loads(match.group(0))

    if isinstance(parsed, list):
        return {"clips": parsed}
    if isinstance(parsed, dict):
        return parsed
    raise ValueError("LLM JSON response has unexpected format.")


def _extract_json_array(raw_text: str) -> list[dict[str, Any]]:
    obj = _extract_json_object(raw_text)
    clips = obj.get("clips")
    if isinstance(clips, list):
        return clips
    raise ValueError("LLM JSON response missing 'clips' array.")


def _gemini_candidate_models(primary_model: str) -> list[str]:
    clean_primary = (primary_model or "gemini-3.5-flash-lite").removeprefix("models/")
    ordered = [clean_primary]
    for m in GEMINI_FALLBACK_MODELS:
        if m not in ordered:
            ordered.append(m)
    return ordered


def _call_gemini_parts(parts: list[dict[str, Any]], api_key: str, model: str, timeout: float = 150.0) -> tuple[str, str]:
    """Call Gemini with retry on transient 503/429 and automatic fallback models."""
    models_to_try = _gemini_candidate_models(model)
    last_err = "Unknown Gemini error"
    payload = {
        "contents": [{"parts": parts}],
        "generationConfig": {
            "temperature": 0.25,
            "responseMimeType": "application/json",
        },
    }

    with httpx.Client(timeout=timeout) as client:
        for candidate in models_to_try:
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{candidate}:generateContent"
            for attempt in range(2):
                try:
                    resp = client.post(
                        url,
                        headers={"x-goog-api-key": api_key, "Content-Type": "application/json"},
                        json=payload,
                    )
                except httpx.RequestError as req_exc:
                    last_err = f"Network error calling {candidate}: {req_exc}"
                    logger.warning("%s (attempt %d)", last_err, attempt + 1)
                    time.sleep(1.5)
                    continue

                if resp.status_code == 200:
                    data = resp.json()
                    candidates = data.get("candidates") or []
                    if not candidates:
                        last_err = f"Gemini model '{candidate}' returned no candidates."
                        break
                    out_parts = candidates[0].get("content", {}).get("parts") or []
                    text = "".join(p.get("text", "") for p in out_parts)
                    if text.strip():
                        return text, candidate
                    last_err = f"Gemini model '{candidate}' returned empty text."
                    break

                err_snippet = resp.text[:300]
                last_err = f"Gemini API error ({resp.status_code}) for '{candidate}': {err_snippet}"
                if resp.status_code in (429, 500, 503, 504):
                    logger.warning("Transient error %d on %s (attempt %d), retrying/falling back...", resp.status_code, candidate, attempt + 1)
                    time.sleep(1.5 * (attempt + 1))
                    continue
                # 404 or model-specific 400 -> immediately try next fallback model
                if resp.status_code in (400, 404):
                    logger.warning("Model %s unavailable (%d), trying fallback...", candidate, resp.status_code)
                    break
                # 401/403 auth error -> stop immediately
                raise RuntimeError(last_err)

    raise RuntimeError(last_err)


def _call_gemini(prompt: str, api_key: str, model: str) -> tuple[str, str]:
    return _call_gemini_parts([{"text": prompt}], api_key, model)


def analyze_youtube_url_with_gemini(
    youtube_url: str,
    *,
    title: str | None = None,
    duration_seconds: float | None = None,
    min_clips: int = 5,
    max_clips: int = 12,
    min_duration: float = 15.0,
    max_duration: float = 75.0,
) -> tuple[dict[str, Any], str]:
    """
    Analyze a public YouTube URL directly using Google's official Gemini API
    (file_data.file_uri). Does not download or bypass YouTube restrictions/DRM.
    """
    settings = get_settings()
    if not settings.GEMINI_API_KEY:
        raise RuntimeError(
            "Direct YouTube link analysis requires GEMINI_API_KEY in backend/.env. "
            "Alternatively, upload an authorized video file or paste a direct .mp4 URL."
        )

    prompt = _build_youtube_video_prompt(
        title=title,
        duration_seconds=duration_seconds,
        min_clips=min_clips,
        max_clips=max_clips,
        min_duration=min_duration,
        max_duration=max_duration,
    )
    parts = [
        {"file_data": {"file_uri": youtube_url}},
        {"text": prompt},
    ]
    raw, model_used = _call_gemini_parts(parts, settings.GEMINI_API_KEY, settings.GEMINI_MODEL, timeout=180.0)
    parsed = _extract_json_object(raw)
    if not isinstance(parsed.get("clips"), list) or len(parsed["clips"]) == 0:
        raise RuntimeError("Gemini did not return any clip recommendations for this YouTube video.")
    return parsed, f"gemini:{model_used}"


def _rerank_candidates_with_llm(
    candidates: list[dict[str, Any]],
    *,
    target_count: int,
    provider: str,
) -> tuple[list[dict[str, Any]], str]:
    """Final editorial pass: pick the single best non-overlapping clips across all video chunks."""
    settings = get_settings()
    compact = [
        {
            "idx": i,
            "title": c.get("title"),
            "start_time": c.get("start_time"),
            "end_time": c.get("end_time"),
            "category": c.get("category"),
            "engagement_score": c.get("engagement_score"),
            "hook_strength": c.get("hook_strength"),
            "description": c.get("description"),
            "selection_reason": c.get("selection_reason"),
        }
        for i, c in enumerate(candidates)
    ]
    cats = ", ".join(VALID_CATEGORIES)
    prompt = f"""You are the Head of Short-Form Strategy. Below are {len(compact)} candidate clips extracted from DIFFERENT parts of a long video.
Select the ABSOLUTE BEST {target_count} clips overall — maximize variety across the video, strong hooks, complete moments, emotional/viral punch, and zero weak filler.

Re-score them cleanly from highest to lowest (99 down to 70, no flat ties), keep accurate start_time and end_time, keep category in [{cats}], and sharpen any titles/descriptions if helpful.

Return ONLY valid JSON:
{{ "clips": [ ...same object schema without idx... ] }}

CANDIDATES:
{json.dumps(compact, ensure_ascii=False)}
"""
    if provider == "gemini":
        raw, used = _call_gemini(prompt, settings.GEMINI_API_KEY, settings.GEMINI_MODEL)
        return _extract_json_array(raw), f"gemini:{used}"
    if provider == "openai":
        raw = _call_openai(prompt, settings.OPENAI_API_KEY, settings.OPENAI_MODEL)
        return _extract_json_array(raw), f"openai:{settings.OPENAI_MODEL}"
    if provider == "anthropic":
        raw = _call_anthropic(prompt, settings.ANTHROPIC_API_KEY, settings.ANTHROPIC_MODEL)
        return _extract_json_array(raw), f"anthropic:{settings.ANTHROPIC_MODEL}"
    if provider == "ollama":
        raw = _call_ollama(prompt, settings.OLLAMA_BASE_URL, settings.OLLAMA_MODEL)
        return _extract_json_array(raw), f"ollama:{settings.OLLAMA_MODEL}"
    return candidates[:target_count], provider


def analyze_with_llm(
    segments: list[dict[str, Any]],
    *,
    total_duration: float,
    min_clips: int = 5,
    max_clips: int = 12,
    min_duration: float = 15.0,
    max_duration: float = 75.0,
    on_progress: Any | None = None,
) -> tuple[list[dict[str, Any]], str]:
    """
    Call the configured LLM provider (Gemini, OpenAI, Anthropic, or Ollama).
    Automatically chunks long transcripts so the ENTIRE video is scanned for best clips.
    """
    settings = get_settings()
    provider = settings.active_llm_provider()
    if not provider:
        raise RuntimeError(
            "No LLM API key configured. Set GEMINI_API_KEY, OPENAI_API_KEY, or ANTHROPIC_API_KEY in backend/.env."
        )

    chunks = _chunk_segments(segments, max_chars=30000, overlap_segments=4)
    if not chunks:
        raise RuntimeError("Transcript has no segments to analyze.")

    # Single-chunk fast path
    if len(chunks) == 1:
        prompt = _build_moment_prompt(chunks[0], total_duration, min_clips, max_clips, min_duration, max_duration)
        if provider == "gemini":
            raw, used = _call_gemini(prompt, settings.GEMINI_API_KEY, settings.GEMINI_MODEL)
            return _extract_json_array(raw), f"gemini:{used}"
        if provider == "openai":
            raw = _call_openai(prompt, settings.OPENAI_API_KEY, settings.OPENAI_MODEL)
            return _extract_json_array(raw), f"openai:{settings.OPENAI_MODEL}"
        if provider == "anthropic":
            raw = _call_anthropic(prompt, settings.ANTHROPIC_API_KEY, settings.ANTHROPIC_MODEL)
            return _extract_json_array(raw), f"anthropic:{settings.ANTHROPIC_MODEL}"
        if provider == "ollama":
            raw = _call_ollama(prompt, settings.OLLAMA_BASE_URL, settings.OLLAMA_MODEL)
            return _extract_json_array(raw), f"ollama:{settings.OLLAMA_MODEL}"
        raise RuntimeError(f"Unsupported LLM provider: {provider}")

    # Multi-chunk path for long movies/podcasts (scan ENTIRE video, cap to 8 balanced chunks)
    if len(chunks) > 8:
        # Evenly sample 8 chunks across the full video so intro, middle, and climax are covered
        step = (len(chunks) - 1) / 7.0
        chunks = [chunks[round(i * step)] for i in range(8)]

    per_chunk_max = max(3, min(6, round((max_clips * 1.8) / len(chunks))))
    per_chunk_min = max(2, min(per_chunk_max, 3))
    all_candidates: list[dict[str, Any]] = []
    provider_label = provider

    for idx, ch in enumerate(chunks):
        if on_progress:
            on_progress((idx + 0.5) / (len(chunks) + 1), f"AI scanning part {idx + 1}/{len(chunks)} of the video...")
        prompt = _build_moment_prompt(
            ch,
            total_duration,
            per_chunk_min,
            per_chunk_max,
            min_duration,
            max_duration,
            chunk_label=f"part {idx + 1} of {len(chunks)}",
        )
        try:
            if provider == "gemini":
                raw, used = _call_gemini(prompt, settings.GEMINI_API_KEY, settings.GEMINI_MODEL)
                provider_label = f"gemini:{used}"
            elif provider == "openai":
                raw = _call_openai(prompt, settings.OPENAI_API_KEY, settings.OPENAI_MODEL)
                provider_label = f"openai:{settings.OPENAI_MODEL}"
            elif provider == "anthropic":
                raw = _call_anthropic(prompt, settings.ANTHROPIC_API_KEY, settings.ANTHROPIC_MODEL)
                provider_label = f"anthropic:{settings.ANTHROPIC_MODEL}"
            elif provider == "ollama":
                raw = _call_ollama(prompt, settings.OLLAMA_BASE_URL, settings.OLLAMA_MODEL)
                provider_label = f"ollama:{settings.OLLAMA_MODEL}"
            else:
                raise RuntimeError(f"Unsupported LLM provider: {provider}")
            all_candidates.extend(_extract_json_array(raw))
        except Exception as ch_exc:
            logger.warning("Chunk %d/%d LLM call failed: %s", idx + 1, len(chunks), ch_exc)

    if not all_candidates:
        raise RuntimeError(f"All {len(chunks)} LLM chunk analyses failed.")

    if len(all_candidates) > max_clips:
        if on_progress:
            on_progress(0.92, f"Ranking top {max_clips} clips out of {len(all_candidates)} candidates...")
        try:
            reranked, provider_label = _rerank_candidates_with_llm(all_candidates, target_count=max_clips, provider=provider)
            if reranked:
                return reranked, provider_label
        except Exception as rr_exc:
            logger.warning("Final LLM rerank skipped: %s", rr_exc)

    return all_candidates, provider_label


def _call_openai(prompt: str, api_key: str, model: str) -> str:
    with httpx.Client(timeout=120.0) as client:
        resp = client.post(
            "https://api.openai.com/v1/chat/completions",
            headers={"Authorization": f"Bearer {api_key}"},
            json={
                "model": model,
                "temperature": 0.25,
                "response_format": {"type": "json_object"},
                "messages": [
                    {"role": "system", "content": "You return strictly valid JSON."},
                    {"role": "user", "content": prompt},
                ],
            },
        )
        resp.raise_for_status()
        data = resp.json()
    return data["choices"][0]["message"]["content"]


def _call_anthropic(prompt: str, api_key: str, model: str) -> str:
    with httpx.Client(timeout=120.0) as client:
        resp = client.post(
            "https://api.anthropic.com/v1/messages",
            headers={
                "x-api-key": api_key,
                "anthropic-version": "2023-06-01",
                "content-type": "application/json",
            },
            json={
                "model": model,
                "max_tokens": 4096,
                "temperature": 0.25,
                "messages": [{"role": "user", "content": prompt}],
            },
        )
        resp.raise_for_status()
        data = resp.json()
    content = data.get("content") or []
    return "".join(b.get("text", "") for b in content if b.get("type") == "text")


def _call_ollama(prompt: str, base_url: str, model: str) -> str:
    with httpx.Client(timeout=180.0) as client:
        resp = client.post(
            f"{base_url.rstrip('/')}/api/generate",
            json={"model": model, "prompt": prompt, "stream": False, "format": "json"},
        )
        resp.raise_for_status()
        return resp.json().get("response", "")
