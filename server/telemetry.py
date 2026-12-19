"""Session telemetry contains timings and event names, never conversation text."""

import json
import logging
import math
import sys
from contextlib import contextmanager
from contextvars import ContextVar

from database import now


def emit(sid, name, **fields):
    print(json.dumps(dict(session_id=sid, event=name, at_ms=now(), **fields)), file=sys.stderr, flush=True)


def speech_metrics(metrics, previous_end=None):
    start = metrics.get("started_speaking_at")
    end = metrics.get("stopped_speaking_at")
    values = {
        "stt": metrics.get("transcription_delay"),
        "tts": metrics.get("tts_node_ttfb"),
        "response": start - previous_end if start and previous_end else None,
        "speech": end - start if end and start else None,
    }
    return {key: round(value * 1000) for key, value in values.items()
            if value is not None and math.isfinite(value) and value >= 0}


_current = ContextVar("active_interview", default=None)


@contextmanager
def observe_reconnects(sid, record):
    # Gnani 1.9.5 reconnects internally without a public callback. Observe only
    # its explicit retry messages, without forwarding debug data to app logs.
    logger = logging.getLogger("livekit.plugins.gnani.log")
    token = _current.set(sid)
    old_level = logger.level
    old_effective = logger.getEffectiveLevel()

    def observe(entry):
        if _current.get() == sid and entry.msg in (
            "Gnani STT session ended by the server, reconnecting",
            "Gnani STT reconnecting with updated language options",
        ):
            record("stt_reconnect")
        return entry.levelno >= old_effective

    logger.addFilter(observe)
    logger.setLevel(logging.DEBUG)
    try:
        yield
    finally:
        logger.setLevel(old_level)
        logger.removeFilter(observe)
        _current.reset(token)
