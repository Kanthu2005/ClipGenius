from __future__ import annotations

import json
import logging
import re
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


def _format_transcript_for_prompt(segments: list[dict[str, Any]], max_chars: int = 42000) -> str:
    lines: list[str] = []
    total = 0
    for seg in segments:
        line = f"[{seg['start_time']:.1f}s - {seg['end_time']:.1f}s] {seg.get('speaker_label', 'Speaker 1')}: {seg['text']}"
        total += len(line) + 1
        if total > max_chars:
            lines.append("... [transcript truncated for context window] ...")
            break
        lines.append(line)
    return "\n".join(lines)


def _build_moment_prompt(
    segments: list[dict[str, Any]],
    total_duration: float,
    min_clips: int,
    max_clips: int,
    min_duration: float,
    max_duration: float,
) -> str:
    transcript_block = _format_transcript_for_prompt(segments)
    cats = ", ".join(VALID_CATEGORIES)
    return f"""You are an expert short-form viral video producer and podcast editor.
Analyze the complete timestamped transcript below (total duration: {total_duration:.1f} seconds) and identify the MOST engaging, self-contained moments suitable for YouTube Shorts, Instagram Reels, and TikTok.

Look for:
- Interesting statements & strong opinions
- Funny exchanges or surprising moments
- Motivational statements & memorable quotes
- Clear educational explanations
- Emotional moments
- Thought-provoking questions & compelling discussions

STRICT QUALITY RULES:
1. Recommend between {min_clips} and {max_clips} clips (fewer if the video is very short).
2. Each clip duration should be roughly {min_duration:.0f}–{max_duration:.0f} seconds (never shorter than 5s, never exceed {total_duration:.1f}s).
3. Start and end on COMPLETE sentences — natural conversation opening and meaningful payoff/ending. No abrupt cuts.
4. No overlapping or duplicate clips.
5. Assign each clip ONE exact category from: {cats}
6. Provide honest, calibrated engagement_score (0-100) and hook_strength (0-100).

Return ONLY a valid JSON object (no markdown fences, no extra prose) with this exact schema:
{{
  "clips": [
    {{
      "title": "Compelling 4-8 word hook title",
      "start_time": 12.5,
      "end_time": 54.0,
      "category": "Viral Moments",
      "engagement_score": 88,
      "hook_strength": 91,
      "description": "Concise 1-2 sentence summary of why viewers will watch to the end.",
      "selection_reason": "Specific editorial reason this moment works as a standalone clip."
    }}
  ]
}}

TRANSCRIPT:
{transcript_block}
"""


def _extract_json_array(raw_text: str) -> list[dict[str, Any]]:
    text = (raw_text or "").strip()
    # Strip markdown code fences if present
    text = re.sub(r"^```(?:json)?\s*", "", text, flags=re.IGNORECASE)
    text = re.sub(r"\s*```$", "", text)
    try:
        parsed = json.loads(text)
    except json.JSONDecodeError:
        match = re.search(r"\{[\s\S]*\}", text)
        if not match:
            raise ValueError("LLM did not return valid JSON.")
        parsed = json.loads(match.group(0))

    if isinstance(parsed, dict) and isinstance(parsed.get("clips"), list):
        return parsed["clips"]
    if isinstance(parsed, list):
        return parsed
    raise ValueError("LLM JSON response missing 'clips' array.")


def analyze_with_llm(
    segments: list[dict[str, Any]],
    *,
    total_duration: float,
    min_clips: int = 5,
    max_clips: int = 12,
    min_duration: float = 15.0,
    max_duration: float = 75.0,
) -> tuple[list[dict[str, Any]], str]:
    """
    Call the configured LLM provider (Gemini, OpenAI, Anthropic, or Ollama).
    Raises RuntimeError if no provider is configured or the call fails.
    """
    settings = get_settings()
    provider = settings.active_llm_provider()
    if not provider:
        raise RuntimeError(
            "No LLM API key configured. Set GEMINI_API_KEY, OPENAI_API_KEY, or ANTHROPIC_API_KEY in backend/.env."
        )

    prompt = _build_moment_prompt(segments, total_duration, min_clips, max_clips, min_duration, max_duration)

    if provider == "gemini":
        raw = _call_gemini(prompt, settings.GEMINI_API_KEY, settings.GEMINI_MODEL)
        return _extract_json_array(raw), f"gemini:{settings.GEMINI_MODEL}"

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


def _call_gemini(prompt: str, api_key: str, model: str) -> str:
    clean_model = model.removeprefix("models/")
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{clean_model}:generateContent"
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": 0.3,
            "responseMimeType": "application/json",
        },
    }
    with httpx.Client(timeout=120.0) as client:
        resp = client.post(
            url,
            headers={"x-goog-api-key": api_key, "Content-Type": "application/json"},
            json=payload,
        )
        if resp.status_code >= 400:
            raise RuntimeError(f"Gemini API error ({resp.status_code}) for model '{clean_model}': {resp.text[:300]}")
        data = resp.json()
    candidates = data.get("candidates") or []
    if not candidates:
        raise RuntimeError("Gemini returned no candidates.")
    parts = candidates[0].get("content", {}).get("parts") or []
    return "".join(p.get("text", "") for p in parts)


def _call_openai(prompt: str, api_key: str, model: str) -> str:
    with httpx.Client(timeout=120.0) as client:
        resp = client.post(
            "https://api.openai.com/v1/chat/completions",
            headers={"Authorization": f"Bearer {api_key}"},
            json={
                "model": model,
                "temperature": 0.3,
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
                "temperature": 0.3,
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
