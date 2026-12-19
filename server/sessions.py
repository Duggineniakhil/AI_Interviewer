"""Transactional checkpoints. A new generation fences off stale workers and tabs."""

import os
from sqlalchemy import select

import director
from database import DB, Attempt, Event, Turn, now
from eval_jobs import enqueue
from telemetry import emit

GRACE = 180_000
AGENT_NAME = os.getenv("VIVA_AGENT_NAME") or (
    "viva-interview" if os.getenv("VIVA_ENV") == "production" else "viva-interview-local"
)
# Three missed worker heartbeats (see agent.worker.HEARTBEAT).
STALE = 15_000
TERMINAL = {"completed", "abandoned"}


def event(db, a, name, **payload):
    db.add(Event(session_id=a.id, type=name, payload=payload))
    emit(a.id, name, **payload)


def pause(db, a, reason):
    if a.status == "in_progress":
        a.status = "interrupted"
        event(db, a, "disconnect", reason=reason)


def expire(db, a, at):
    if a.status == "in_progress" and at - a.heartbeat >= STALE:
        pause(db, a, "missing heartbeat")
    if a.status == "interrupted" and at - a.heartbeat >= GRACE:
        a.status = "abandoned"
        event(db, a, "abandoned")
        if a.seq:
            enqueue(db, a.id)


def sweep():
    with DB.begin() as db:
        at = now()
        for a in db.scalars(
            select(Attempt)
            .where(
                Attempt.status.in_(["in_progress", "interrupted"]), Attempt.heartbeat <= at - STALE
            )
            .with_for_update(skip_locked=True)
        ):
            expire(db, a, at)


def turn(db, a, speaker, text, kind, started, competency, interrupted=False, captured_at=None):
    a.seq += 1
    db.add(
        Turn(
            session_id=a.id,
            seq=a.seq,
            speaker=speaker,
            kind=kind,
            text=text,
            competency_id=competency,
            started_ms=max(0, started),
            ended_ms=a.elapsed_active_ms,
            captured_at_ms=captured_at,
            interrupted=interrupted,
        )
    )


def checkpoint(
    sid,
    generation,
    action,
    *,
    text="",
    move=None,
    duration=0,
    interrupted=False,
    at=None,
    kind=None,
    confidence=None,
    metrics=None,
    signals=(),
):
    with DB.begin() as db:
        a = db.get(Attempt, sid, with_for_update=True)
        if not a or not a.consent_at or a.generation != generation or a.status != "in_progress":
            return None
        at = now() if at is None else at
        expire(db, a, at)
        if a.status != "in_progress":
            return None
        s = a.state
        if action == "join":
            if s.get("joined"):
                return None
            s = dict(s, joined=True)
            event(db, a, "connected", generation=generation)
        elif s.get("joined"):
            a.elapsed_active_ms += max(0, at - a.heartbeat)
        a.heartbeat = at
        elapsed = a.elapsed_active_ms
        for name, timestamp in signals:
            db.add(Event(session_id=sid, type=name, at_ms=timestamp, payload={"seq": a.seq}))
        if action == "pause":
            pause(db, a, "worker stopped")
        elif action == "answer":
            turn(
                db,
                a,
                "candidate",
                text,
                "answer",
                elapsed - duration,
                director.topic(s),
                captured_at=at - duration,
            )
            if confidence is not None and 0 < confidence < 0.65:
                event(db, a, "stt_low_confidence", seq=a.seq)
            if director.INJECTION.search(text):
                event(db, a, "instruction_attempt", seq=a.seq)
            s = dict(s, pending=text)
        elif action == "tail":
            # Late words belonging to the answer before the interviewer's last line.
            turn(db, a, "candidate", text, "answer", elapsed, None, captured_at=at)
        elif action == "decide" and "pending" in s:
            s = s.copy()
            s = director.decide(s, s.pop("pending"), elapsed, move)
        elif action == "spoken":
            turn(
                db,
                a,
                "agent",
                text,
                kind or s["kind"],
                elapsed - duration,
                director.topic(s),
                interrupted,
                captured_at=at - duration,
            )
            if interrupted:
                event(db, a, "barge_in")
            if s["stage"] == "closed":
                a.status = "completed"
                event(db, a, "completed")
                enqueue(db, a.id)
        elif (
            action == "tick"
            and "pending" not in s
            and elapsed >= s["until"]
            and s["stage"] != "closed"
        ):
            s = director.advance(s, elapsed)
        if action in ("spoken", "answer") and metrics is not None:
            event(db, a, "turn_metrics", seq=a.seq, **metrics)
        a.state = s
        return {"state": s, "elapsed": elapsed, "status": a.status, "seq": a.seq}
