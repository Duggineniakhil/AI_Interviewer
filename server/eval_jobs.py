"""Persistent queue with leased jobs and bounded provider attempts."""

import asyncio
import logging
import os

from livekit.plugins import openai
from sqlalchemy import or_, select

from database import (
    DB,
    Attempt,
    EvaluationJob,
    Event,
    Interview,
    Turn,
    now,
    uid,
)
from evaluation import Evaluator, evaluate
from telemetry import emit

LEASE = 120_000


def enqueue(db, session_id):
    if not db.get(EvaluationJob, session_id):
        db.add(EvaluationJob(session_id=session_id))


def claim():
    with DB.begin() as db:
        at = now()
        job = db.scalar(
            select(EvaluationJob)
            .where(
                or_(
                    EvaluationJob.status == "queued",
                    (EvaluationJob.status == "running") & (EvaluationJob.lease_until <= at),
                )
            )
            .order_by(EvaluationJob.created_at)
            .limit(1)
            .with_for_update(skip_locked=True)
        )
        if not job:
            return None
        # An expired job may have already spent credits. Requeue explicitly from the report.
        if job.status == "running":
            job.status, job.error = "failed", "Worker stopped before saving the result."
            emit(job.session_id, "evaluation_expired")
            db.add(Event(session_id=job.session_id, type="evaluation_expired"))
            return None
        job.status, job.lease_until, job.lease = "running", at + LEASE, uid()
        job.attempts += 1
        return job.session_id, job.lease


def snapshot(sid):
    with DB() as db:
        attempt = db.get(Attempt, sid)
        turns = db.scalars(select(Turn).where(Turn.session_id == sid).order_by(Turn.seq))
        events = list(
            db.scalars(
                select(Event).where(
                    Event.session_id == sid,
                    Event.type.in_(["instruction_attempt", "tab_blur", "stt_low_confidence", "integrity_stop"]),
                )
            )
        )
        flags = {e.type for e in events}
        uncertain = {e.payload.get("seq") for e in events if e.type == "stt_low_confidence"}
        if attempt.consent_text_version != "voice-v2":
            flags.add("evaluation_consent_unavailable")
        partial = "integrity_stop" in flags or attempt.status == "abandoned" or attempt.state.get("stage") != "closed"
        return {
            "name": attempt.candidate_name,
            "email": attempt.candidate_email,
            "rubric": attempt.state.get("rubric") or db.get(Interview, attempt.interview_id).rubric,
            "partial": partial,
            "flags": sorted(flags),
            "turns": [
                {
                    "id": t.id,
                    "speaker": t.speaker,
                    "kind": t.kind,
                    "interrupted": t.interrupted,
                    "text": t.text,
                    "competency_id": t.competency_id,
                    "started_ms": t.started_ms,
                }
                for t in turns
                if attempt.consent_text_version == "voice-v2" and t.seq not in uncertain
            ],
        }


def finish(sid, lease, report=None, error=None):
    with DB.begin() as db:
        job = db.get(EvaluationJob, sid, with_for_update=True)
        if job.status != "running" or job.lease != lease:
            return
        job.report, job.error = report, error
        job.status = "ready" if report is not None else "failed"
        emit(sid, "evaluation_" + job.status)
        db.add(Event(session_id=sid, type="evaluation_" + job.status))
        job.lease = job.lease_until = None


def providers():
    options = [
        (
            "GEMINI",
            "https://generativelanguage.googleapis.com/v1beta/openai/",
            "gemini-3.1-flash-lite",
        ),
        ("GROQ", "https://api.groq.com/openai/v1", "openai/gpt-oss-20b"),
    ]
    return [
        openai.LLM(api_key=key, base_url=url, model=os.getenv(f"EVAL_{name}_MODEL") or default)
        for name, url, default in options
        if (key := os.getenv(f"{name}_API_KEY"))
    ]


async def run_one(build_providers=providers):
    item = await asyncio.to_thread(claim)
    if not item:
        return False
    sid, lease = item
    models = []
    try:
        data = await asyncio.to_thread(snapshot, sid)
        models = build_providers()
        evaluator = Evaluator(models)
        async with asyncio.timeout(105):
            report = await evaluate(data, evaluator)
        report["models"] = evaluator.models
        await asyncio.to_thread(finish, sid, lease, report)
    except Exception as exc:
        emit(sid, "evaluation_error", category=type(exc).__name__)
        await asyncio.to_thread(
            finish, sid, lease, error="Evaluation failed. Retry when the provider is available."
        )
    finally:
        await asyncio.gather(*(model.aclose() for model in models), return_exceptions=True)
    return True


async def work():
    logging.basicConfig(level=logging.INFO)
    while True:
        if not await run_one():
            await asyncio.sleep(3)


if __name__ == "__main__":
    asyncio.run(work())
