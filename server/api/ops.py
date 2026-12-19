"""Bounded recruiter view. Do not serialize transcript, contact or provider payloads."""

from collections import Counter, defaultdict
from typing import Annotated

from fastapi import APIRouter, Depends, Response
from sqlalchemy import select

from api.core import owner
from database import DB, Attempt, EvaluationJob, Event, Interview, Turn, now

router = APIRouter(prefix="/api")
STAGES = ("response", "stt", "llm", "tts")
LIMIT = 50


def summarize(attempt, title, evaluation, checks, turns, events):
    counts = Counter(e.type for e in events)
    timings = {e.payload["seq"]: e.payload for e in events if e.type == "turn_metrics"}
    annotations = defaultdict(list)
    for check, ids in (checks or {}).items():
        for turn_id in ids:
            annotations[turn_id].append(check)
    timeline = [
        {"at": e.at_ms, "kind": e.type, "reason": e.payload.get("reason")}
        for e in events if e.type != "turn_metrics"
    ]
    errors = sum(n for k, n in counts.items() if k.endswith("_error"))
    speech = Counter()
    covered = set()
    probes = 0
    for t in turns:
        metrics = timings.get(t.seq, {})
        if "speech" in metrics:
            speech[t.speaker] += metrics["speech"]
        if t.speaker == "candidate" and t.competency_id:
            covered.add(t.competency_id)
        probes += t.kind == "probe"
        failures = metrics.get("model_errors", 0)
        errors += failures
        timeline.append({
            "at": t.captured_at_ms, "seq": t.seq, "speaker": t.speaker, "kind": t.kind,
            "interrupted": t.interrupted, "model_errors": failures, "flags": annotations[t.id],
            "timing": {key: metrics[key] for key in STAGES if key in metrics},
        })
    timeline.sort(key=lambda entry: entry["at"] or 0)
    return {
        "id": attempt.id, "title": title, "status": attempt.status, "updated": attempt.heartbeat,
        "elapsed": attempt.elapsed_active_ms, "budget": attempt.state.get("total"),
        "coverage": len(covered), "topics": len(attempt.state.get("topics", [])),
        "probes": probes, "reconnects": counts["reconnect"], "restarts": counts["agent_restart"],
        "stt_reconnects": counts["stt_reconnect"] if timings or counts["stt_reconnect"] else None,
        "errors": errors, "evaluation": evaluation, "reviewed": checks is not None,
        "flags": sum(len(ids) for ids in (checks or {}).values()),
        "talk": round(100 * speech["candidate"] / speech.total())
        if speech.total() and "candidate" in speech and "agent" in speech else None,
        "timeline": timeline,
    }


@router.get("/ops")
def operations(user: Annotated[str, Depends(owner)], response: Response):
    response.headers["Cache-Control"] = "private, no-store"
    with DB() as db:
        rows = db.execute(
            select(Attempt, Interview.title, EvaluationJob.status,
                   EvaluationJob.report["interviewer_checks"])
            .join(Interview, Attempt.interview_id == Interview.id)
            .outerjoin(EvaluationJob, EvaluationJob.session_id == Attempt.id)
            .where(Interview.recruiter_id == user, Attempt.generation > 0)
            .order_by(Attempt.heartbeat.desc(), Attempt.id)
            .limit(LIMIT)
        ).all()
        ids = [row[0].id for row in rows]
        turns, events = defaultdict(list), defaultdict(list)
        if ids:
            for turn in db.execute(
                select(Turn.id, Turn.session_id, Turn.seq, Turn.kind, Turn.speaker,
                       Turn.captured_at_ms, Turn.competency_id, Turn.interrupted)
                .where(Turn.session_id.in_(ids)).order_by(Turn.seq)
            ):
                turns[turn.session_id].append(turn)
            for event in db.scalars(select(Event).where(Event.session_id.in_(ids))):
                events[event.session_id].append(event)
        return {
            "at": now(), "limit": LIMIT,
            "sessions": [summarize(*row, turns[row[0].id], events[row[0].id]) for row in rows],
        }
