from __future__ import annotations

import logging
import sys


def setup_logging(debug: bool = True) -> None:
    level = logging.DEBUG if debug else logging.INFO
    logging.basicConfig(
        level=level,
        format="%(asctime)s | %(levelname)-7s | %(name)s | %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
        stream=sys.stdout,
        force=True,
    )
    # Quieten noisy third-party loggers
    for noisy in ("urllib3", "httpx", "httpcore", "faster_whisper", "watchfiles"):
        logging.getLogger(noisy).setLevel(logging.WARNING)
