from __future__ import annotations

import logging
import re
from typing import Any

import httpx

from app.config import get_settings
from app.utils.security import extract_youtube_video_id

logger = logging.getLogger(__name__)


def _parse_iso8601_duration(duration: str) -> float:
    """Convert YouTube ISO-8601 duration (e.g. PT1H12M30S) to seconds."""
    match = re.fullmatch(r"P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?", duration or "")
    if not match:
        return 0.0
    days, hours, minutes, seconds = (int(x or 0) for x in match.groups())
    return float(days * 86400 + hours * 3600 + minutes * 60 + seconds)


def inspect_youtube_url(url: str) -> dict[str, Any]:
    """Fetch official YouTube metadata without bypassing DRM or restrictions."""
    video_id = extract_youtube_video_id(url)
    if not video_id:
        return {
            "valid": False,
            "video_id": None,
            "title": None,
            "author_name": None,
            "thumbnail_url": None,
            "duration_seconds": None,
            "caption_tracks": [],
            "source_api": "none",
            "can_direct_download": False,
            "compliance_notice": (
                "Please enter a valid YouTube URL (e.g., https://www.youtube.com/watch?v=... or youtu.be/...)."
            ),
        }

    settings = get_settings()
    canonical_url = f"https://www.youtube.com/watch?v={video_id}"
    compliance_notice = (
        "ClipGenius AI respects YouTube Terms of Service and only uses official APIs for metadata and "
        "caption inspection. It does not bypass YouTube download restrictions or DRM. "
        "To generate trimmed video clips from this content, please upload an authorized video file you own or have permission to process."
    )

    # 1. Official YouTube Data API v3 when key is configured
    if settings.YOUTUBE_API_KEY:
        try:
            with httpx.Client(timeout=12.0) as client:
                v_resp = client.get(
                    "https://www.googleapis.com/youtube/v3/videos",
                    params={
                        "part": "snippet,contentDetails",
                        "id": video_id,
                        "key": settings.YOUTUBE_API_KEY,
                    },
                )
                v_resp.raise_for_status()
                items = v_resp.json().get("items") or []
                if items:
                    item = items[0]
                    snippet = item.get("snippet", {})
                    content_details = item.get("contentDetails", {})
                    thumbs = snippet.get("thumbnails", {})
                    thumb_url = (
                        (thumbs.get("maxres") or thumbs.get("standard") or thumbs.get("high") or thumbs.get("medium") or {})
                        .get("url")
                    )

                    caption_tracks: list[dict[str, Any]] = []
                    try:
                        c_resp = client.get(
                            "https://www.googleapis.com/youtube/v3/captions",
                            params={
                                "part": "snippet",
                                "videoId": video_id,
                                "key": settings.YOUTUBE_API_KEY,
                            },
                        )
                        if c_resp.status_code == 200:
                            for cap in c_resp.json().get("items") or []:
                                sn = cap.get("snippet", {})
                                caption_tracks.append(
                                    {
                                        "id": cap.get("id"),
                                        "language": sn.get("language"),
                                        "name": sn.get("name") or sn.get("language"),
                                        "track_kind": sn.get("trackKind"),
                                    }
                                )
                    except Exception as cap_exc:
                        logger.debug("Captions metadata fetch skipped: %s", cap_exc)

                    return {
                        "valid": True,
                        "video_id": video_id,
                        "title": snippet.get("title"),
                        "author_name": snippet.get("channelTitle"),
                        "thumbnail_url": thumb_url or f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg",
                        "duration_seconds": _parse_iso8601_duration(content_details.get("duration", "")),
                        "caption_tracks": caption_tracks,
                        "source_api": "youtube_data_api_v3",
                        "can_direct_download": False,
                        "compliance_notice": compliance_notice,
                    }
        except Exception as exc:
            logger.warning("YouTube Data API v3 lookup failed, falling back to oEmbed: %s", exc)

    # 2. Official public YouTube oEmbed endpoint (no API key needed)
    try:
        with httpx.Client(timeout=10.0) as client:
            resp = client.get(
                "https://www.youtube.com/oembed",
                params={"url": canonical_url, "format": "json"},
            )
            if resp.status_code == 200:
                data = resp.json()
                return {
                    "valid": True,
                    "video_id": video_id,
                    "title": data.get("title"),
                    "author_name": data.get("author_name"),
                    "thumbnail_url": data.get("thumbnail_url") or f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg",
                    "duration_seconds": None,
                    "caption_tracks": [],
                    "source_api": "youtube_oembed",
                    "can_direct_download": False,
                    "compliance_notice": (
                        compliance_notice
                        + " Tip: Configure YOUTUBE_API_KEY in backend/.env for duration and caption-track metadata."
                    ),
                }
    except Exception as exc:
        logger.warning("YouTube oEmbed lookup failed: %s", exc)

    return {
        "valid": True,
        "video_id": video_id,
        "title": f"YouTube Video ({video_id})",
        "author_name": None,
        "thumbnail_url": f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg",
        "duration_seconds": None,
        "caption_tracks": [],
        "source_api": "url_parsed_only",
        "can_direct_download": False,
        "compliance_notice": (
            compliance_notice
            + " Note: Could not reach YouTube metadata endpoint (offline or unavailable). Upload the authorized video file below to continue."
        ),
    }
