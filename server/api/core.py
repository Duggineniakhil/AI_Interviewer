import asyncio
import hashlib
import os
import secrets
from datetime import timedelta
from typing import Annotated, Literal

from aiohttp import ClientError
from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from livekit import api
from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    StringConstraints,
    ValidationError,
    model_validator,
)
from sqlalchemy import delete, select, func
from sqlalchemy.exc import IntegrityError

import director
from database import (
    DB,
    Attempt,
    Decision,
    EvaluationJob,
    Event,
    Interview,
    Login,
    Recording,
    Recruiter,
    Turn,
    now,
    uid,
)
from eval_jobs import enqueue, providers
from evaluation import Evaluator
from recordings import configuration, discard, playback
from sessions import AGENT_NAME, TERMINAL, event, expire, pause

router = APIRouter(prefix="/api")
auth = HTTPBearer()
Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
CONSENT = (
    "An AI interviewer and its speech providers process your audio. Your transcript is stored "
    "for recruiter review, and redacted excerpts may be sent to an AI evaluator."
)
VERSION = "voice-v2"


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Credentials(Input):
    email: EmailStr
    password: str = Field(min_length=10, max_length=128)


class Registration(Credentials):
    invite_code: str = Field(default="", max_length=256)


class Topic(Input):
    id: str = Field(pattern=r"^[a-zA-Z0-9_-]{1,40}$")
    name: Text
    weight: int = Field(ge=1, le=100)
    must_have: bool = False
    anchors: list[Text] = Field(min_length=4, max_length=4)
    questions: list[Text] = Field(min_length=1, max_length=12)


class Role(Input):
    title: Text
    job_description: str = Field(min_length=1, max_length=20000, pattern=r"\S")
    duration_min: int = Field(default=12, ge=2, le=30)
    rubric: list[Topic] = Field(min_length=1, max_length=12)
    status: Literal["open", "closed"] = "open"

    @model_validator(mode="after")
    def validate_topics(self):
        if len({t.id for t in self.rubric}) != len(self.rubric):
            raise ValueError("Competency IDs must be unique")
        budget = self.duration_min * 60 * 0.775
        if min(t.weight for t in self.rubric) * budget / sum(t.weight for t in self.rubric) < 15:
            raise ValueError("Allow at least 15 seconds per competency")
        return self


class Candidate(Input):
    name: Text
    email: EmailStr


class DraftInput(Input):
    title: Text
    job_description: str = Field(min_length=1, max_length=6000, pattern=r"\S")
    duration_min: int = Field(ge=2, le=30)


class Consent(Input):
    accepted: Literal[True]
    version: Literal["voice-v1", "voice-v2"]
    record: bool = False


class Generation(Input):
    generation: int = Field(ge=1)


class Departure(Generation):
    event_id: str = Field(pattern=r"^[a-zA-Z0-9_-]{1,64}$")


def integrity(a):
    count = len(a.state.get("departures", []))
    return {"departures": count, "suspicion": count >= 4}


class DecisionInput(Input):
    outcome: Literal["advance", "hold", "reject"]
    note: Text
    overrides: dict[str, Annotated[int, Field(strict=True, ge=1, le=4)]] = Field(
        default_factory=dict, max_length=12
    )


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def password_hash(password, salt):
    return hashlib.scrypt(
        password.encode(), salt=salt.encode(), n=2**15, r=8, p=1, maxmem=64 * 1024**2
    ).hex()


def bearer(cred: Annotated[HTTPAuthorizationCredentials, Depends(auth)]):
    return digest(cred.credentials)


def owner(key: Annotated[str, Depends(bearer)]):
    with DB() as db:
        login = db.get(Login, key)
        if not login or login.expires <= now():
            raise HTTPException(401, "Sign in again")
        return login.owner


@router.post("/register", status_code=201)
def register(data: Registration):
    code = os.getenv("RECRUITER_INVITE_CODE")
    if code and not secrets.compare_digest(data.invite_code.encode(), code.encode()):
        raise HTTPException(403, "A valid recruiter invite code is required")
    salt = secrets.token_hex(16)
    encoded = salt + ":" + password_hash(data.password, salt)
    try:
        with DB.begin() as db:
            db.add(Recruiter(email=data.email.lower(), password_hash=encoded))
    except IntegrityError:
        raise HTTPException(409, "Email already registered")
    return {"registered": True}


@router.post("/login")
def login(data: Credentials):
    with DB() as db:
        account = db.scalar(select(Recruiter).filter_by(email=data.email.lower()))
    salt, expected = account.password_hash.split(":") if account else ("0" * 32, "")
    if not secrets.compare_digest(password_hash(data.password, salt), expected):
        raise HTTPException(401, "Invalid email or password")
    token = secrets.token_urlsafe(32)
    with DB.begin() as db:
        db.add(Login(digest=digest(token), owner=account.id, expires=now() + 86_400_000))
    return {"token": token}


@router.post("/logout")
def logout(key: Annotated[str, Depends(bearer)]):
    with DB.begin() as db:
        login = db.get(Login, key)
        if login:
            db.delete(login)
    return {"logged_out": True}


def role(db, rid, user):
    item = db.get(Interview, rid)
    if not item or item.recruiter_id != user:
        raise HTTPException(404, "Interview not found")
    return item


def view(item):
    return {
        "id": item.id,
        "title": item.title,
        "status": item.status,
        "duration_min": item.duration_min,
        "share_path": "/i/" + item.share_slug,
    }


@router.post("/interviews", status_code=201)
def create(data: Role, user: Annotated[str, Depends(owner)]):
    with DB.begin() as db:
        item = Interview(recruiter_id=user, **data.model_dump())
        db.add(item)
        db.flush()
        return view(item)


@router.post("/interviews/draft")
async def draft_rubric(data: DraftInput, _: Annotated[str, Depends(owner)]):
    models = providers()
    if not models:
        raise HTTPException(503, "No rubric drafting provider is configured")
    try:
        count = min(4, data.duration_min)
        suggestions = await Evaluator(models[:1])(
            f"Draft exactly {count} job-related technical interview competencies. "
            'Each item needs "name", "questions" (one or two concise open questions), '
            'and "anchors" (exactly four concrete, ascending scoring descriptions). '
            'Return {"items":[...]}. Avoid protected attributes, unrelated personal details, '
            "and requests for employers' confidential information.",
            data.model_dump(),
        )
        if len(suggestions) != count:
            raise ValueError("Wrong competency count")
        topics = [
            Topic(
                id=uid(),
                name=item["name"],
                weight=1,
                anchors=item["anchors"],
                questions=item["questions"],
            )
            for item in suggestions
        ]
    except (RuntimeError, ValueError, TypeError, KeyError, ValidationError) as exc:
        raise HTTPException(
            502, "Could not draft a valid rubric. You can edit it manually."
        ) from exc
    finally:
        await asyncio.gather(*(model.aclose() for model in models), return_exceptions=True)
    return {"rubric": topics}


@router.get("/interviews")
def interviews(user: Annotated[str, Depends(owner)]):
    with DB() as db:
        counts = dict(db.execute(
            select(Attempt.interview_id, func.count())
            .join(Interview, Interview.id == Attempt.interview_id)
            .join(Event, Event.session_id == Attempt.id)
            .where(Interview.recruiter_id == user, Event.type == "integrity_stop")
            .group_by(Attempt.interview_id)
        ).all())
        return [dict(view(i), flagged=counts.get(i.id, 0))
                for i in db.scalars(select(Interview).filter_by(recruiter_id=user))]


@router.put("/interviews/{rid}")
def update(rid: str, data: Role, user: Annotated[str, Depends(owner)]):
    with DB.begin() as db:
        item = role(db, rid, user)
        for name, value in data.model_dump().items():
            setattr(item, name, value)
        return view(item)


@router.delete("/interviews/{rid}")
def remove(rid: str, user: Annotated[str, Depends(owner)]):
    with DB.begin() as db:
        item = role(db, rid, user)
        attempts = db.scalars(select(Attempt).filter_by(interview_id=rid)).all()
        for a in attempts:
            expire(db, a, now())
        if any(a.status in ("in_progress", "interrupted") for a in attempts):
            raise HTTPException(
                409, "A candidate is in this interview right now. Try again when they finish."
            )
        ids = [a.id for a in attempts]
        files = list(db.scalars(select(Recording.object_key).where(Recording.session_id.in_(ids))))
        for table in (Turn, Event, EvaluationJob, Decision, Recording):
            db.execute(delete(table).where(table.session_id.in_(ids)))
        db.execute(delete(Attempt).where(Attempt.interview_id == rid))
        db.delete(item)
    return {"deleted": True, "candidates": len(ids), "recordings_removed": discard(files)}


def summary(a):
    return {
        **integrity(a),
        "id": a.id,
        "name": a.candidate_name,
        "email": a.candidate_email,
        "status": a.status,
        "elapsed_active_ms": a.elapsed_active_ms,
        "consent_at": a.consent_at,
    }


@router.get("/interviews/{rid}")
def detail(rid: str, user: Annotated[str, Depends(owner)]):
    with DB() as db:
        item = role(db, rid, user)
        return dict(
            **view(item),
            job_description=item.job_description,
            rubric=item.rubric,
            candidates=[
                summary(a) for a in db.scalars(select(Attempt).filter_by(interview_id=rid))
            ],
        )


@router.get("/sessions/{sid}/transcript")
def transcript(sid: str, user: Annotated[str, Depends(owner)]):
    with DB() as db:
        a = db.get(Attempt, sid)
        if not a:
            raise HTTPException(404)
        role(db, a.interview_id, user)
        return dict(
            **summary(a),
            turns=list(db.scalars(select(Turn).filter_by(session_id=sid).order_by(Turn.seq))),
            events=list(db.scalars(select(Event).filter_by(session_id=sid).order_by(Event.at_ms))),
        )


def shared(db, slug):
    item = db.scalar(select(Interview).filter_by(share_slug=slug, status="open"))
    if not item:
        raise HTTPException(404, "Interview unavailable")
    return item


@router.get("/public/{slug}")
def public(slug: str):
    with DB() as db:
        item = shared(db, slug)
        return {
            "title": item.title,
            "duration_min": item.duration_min,
            "consent": CONSENT,
            "version": VERSION,
            "recording_available": configuration() is not None,
        }


@router.post("/public/{slug}/sessions", status_code=201)
def invite(slug: str, data: Candidate):
    token = secrets.token_urlsafe(32)
    with DB.begin() as db:
        item = shared(db, slug)
        a = Attempt(
            interview_id=item.id,
            candidate_name=data.name,
            candidate_email=data.email,
            room_name="interview-" + uid(),
            resume_token_hash=digest(token),
        )
        db.add(a)
        db.flush()
        return {"id": a.id, "token": token}


def candidate(db, sid, key):
    a = db.get(Attempt, sid, with_for_update=True)
    if not a or not secrets.compare_digest(a.resume_token_hash, key):
        raise HTTPException(404, "Session not found")
    return a


@router.post("/sessions/{sid}/consent")
def consent(sid: str, data: Consent, key: Annotated[str, Depends(bearer)]):
    with DB.begin() as db:
        a = candidate(db, sid, key)
        if not a.consent_at:
            a.consent_at = now()
            a.consent_text_version = data.version
            if data.version == VERSION and data.record and configuration():
                a.recording_consent_at = now()
            event(db, a, "consent", version=data.version)
        return {"consented": True}


@router.get("/sessions/{sid}")
def status(sid: str, key: Annotated[str, Depends(bearer)]):
    with DB.begin() as db:
        a = candidate(db, sid, key)
        expire(db, a, now())
        duration = a.state.get("total")
        section = a.state.get("index", -1) + 1 if a.state.get("stage") == "competency" else None
        return {
            "status": a.status,
            "consented": bool(a.consent_at),
            "start_failed": a.status == "abandoned" and not a.seq and not a.state.get("departures"),
            **integrity(a),
            "elapsed_active_ms": a.elapsed_active_ms,
            "duration_min": duration // 60000
            if duration
            else db.get(Interview, a.interview_id).duration_min,
            "section": section,
            "sections": len(a.state.get("topics", [])),
        }


@router.post("/sessions/{sid}/token")
def token(sid: str, key: Annotated[str, Depends(bearer)]):
    with DB.begin() as db:
        a = candidate(db, sid, key)
        if not a.consent_at:
            raise HTTPException(403, "Consent required")
        expire(db, a, now())
        if a.status in TERMINAL:
            raise HTTPException(409, "Session ended")
        item = db.get(Interview, a.interview_id)
        if not a.state and item.status != "open":
            raise HTTPException(409, "Interview closed")
        if not all(os.getenv(k) for k in ("LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET")):
            raise HTTPException(503, "LiveKit is not configured")
        jwt = (
            api.AccessToken()
            .with_identity("candidate-" + sid)
            .with_ttl(timedelta(minutes=5))
            .with_grants(
                api.VideoGrants(
                    room_join=True,
                    room=a.room_name,
                    can_publish_sources=["microphone"],
                    can_publish_data=False,
                )
            )
            .to_jwt()
        )
        return {"url": os.environ["LIVEKIT_URL"], "token": jwt}


async def dispatch(room, sid, generation):
    async with api.LiveKitAPI() as lk:
        await lk.agent_dispatch.create_dispatch(
            api.CreateAgentDispatchRequest(
                room=room, agent_name=AGENT_NAME, metadata=f"{sid}:{generation}"
            )
        )


@router.post("/sessions/{sid}/dispatch")
async def start(sid: str, key: Annotated[str, Depends(bearer)]):
    room, gen = await asyncio.to_thread(reserve, sid, key)
    try:
        await asyncio.wait_for(dispatch(room, sid, gen), timeout=8)
    except (api.TwirpError, ClientError, TimeoutError, OSError, ValueError) as exc:
        await asyncio.to_thread(release, sid, key, gen, False, True)
        raise HTTPException(503, "Could not dispatch interviewer. Resume to retry.") from exc
    return {"generation": gen}


# How long a dispatched interviewer has to join before the browser may ask for another.
RETRY = 7_000


def reserve(sid, key):
    with DB.begin() as db:
        a = candidate(db, sid, key)
        if not a.consent_at:
            raise HTTPException(403, "Consent required")
        expire(db, a, now())
        if a.status in TERMINAL:
            raise HTTPException(409, "Session ended")
        if a.generation >= 10:
            raise HTTPException(409, "Connection limit reached. Contact the recruiter.")
        if a.status == "in_progress" and not a.state.get("joined") and now() - a.heartbeat < RETRY:
            raise HTTPException(409, "Already connecting. Try again in a few seconds.")
        item = db.get(Interview, a.interview_id)
        if not a.state and item.status != "open":
            raise HTTPException(409, "Interview closed")
        if not a.state:
            a.state = dict(director.initial(item), rubric=item.rubric)
        else:
            event(db, a, "agent_restart" if a.status == "in_progress" else "reconnect")
        a.state = dict(a.state, joined=False)
        a.generation += 1
        a.status = "in_progress"
        a.heartbeat = now()
        return a.room_name, a.generation


def release(sid, key, gen, end, dispatch_failed=False):
    with DB.begin() as db:
        a = candidate(db, sid, key)
        expire(db, a, now())
        if a.generation == gen and a.status not in TERMINAL:
            if end:
                a.status = "completed"
                event(db, a, "completed", reason="candidate ended")
                enqueue(db, a.id)
            else:
                if dispatch_failed:
                    event(db, a, "dispatch_error")
                pause(db, a, "dispatch failed" if dispatch_failed else "browser disconnected")
        return {"status": a.status}


@router.post("/sessions/{sid}/pause")
def disconnect(sid: str, data: Generation, key: Annotated[str, Depends(bearer)]):
    return release(sid, key, data.generation, False)


@router.post("/sessions/{sid}/end")
def end(sid: str, data: Generation, key: Annotated[str, Depends(bearer)]):
    return release(sid, key, data.generation, True)


@router.post("/sessions/{sid}/tab-blur")
def tab_blur(sid: str, data: Departure, key: Annotated[str, Depends(bearer)]):
    with DB.begin() as db:
        a = candidate(db, sid, key)  # Row lock serializes simultaneous notifications.
        at = now()
        expire(db, a, at)
        seen = a.state.get("departures", [])
        elapsed = a.elapsed_active_ms + max(0, at - (a.heartbeat or at))
        if (a.generation == data.generation and a.status == "in_progress"
                and a.state.get("joined") and a.state["stage"] != "closed"
                and elapsed < a.state["total"] and data.event_id not in seen):
            a.state = dict(a.state, departures=[*seen, data.event_id])
            count = len(seen) + 1
            event(db, a, "tab_blur", number=count, elapsed_ms=elapsed, generation=a.generation)
            if count == 4:
                a.elapsed_active_ms = elapsed
                a.heartbeat = at
                a.status = "completed"
                event(db, a, "integrity_stop", elapsed_ms=elapsed)
                event(db, a, "completed", reason="fourth tab departure")
                enqueue(db, sid)
        return {"status": a.status, **integrity(a)}


def owned_attempt(db, sid, user, *, lock=False):
    attempt = db.get(Attempt, sid, with_for_update=lock)
    if not attempt:
        raise HTTPException(404, "Session not found")
    role(db, attempt.interview_id, user)
    return attempt


@router.get("/sessions/{sid}/report")
def report(sid: str, user: Annotated[str, Depends(owner)]):
    with DB() as db:
        attempt = owned_attempt(db, sid, user)
        job = db.get(EvaluationJob, sid)
        decisions = db.scalars(
            select(Decision)
            .filter_by(session_id=sid)
            .order_by(Decision.at.desc(), Decision.id.desc())
        )
        return {
            **summary(attempt),
            "evaluation_status": job.status if job else "unrequested",
            "report": job.report if job else None,
            "error": job.error if job else None,
            "decisions": [
                {"outcome": d.outcome, "note": d.note, "overrides": d.overrides, "at": d.at}
                for d in decisions
            ],
            "recording_consented": bool(attempt.recording_consent_at),
        }


@router.post("/sessions/{sid}/report", status_code=202)
def request_report(sid: str, user: Annotated[str, Depends(owner)]):
    with DB.begin() as db:
        attempt = owned_attempt(db, sid, user, lock=True)
        if attempt.status not in TERMINAL:
            raise HTTPException(409, "Interview is still open")
        job = db.get(EvaluationJob, sid, with_for_update=True)
        if not job:
            enqueue(db, sid)
        elif job.status == "failed":
            if job.attempts >= 3:
                raise HTTPException(409, "Evaluation retry limit reached. Review the transcript.")
            job.status, job.error = "queued", None
        return {"status": job.status if job else "queued"}


@router.post("/sessions/{sid}/decisions", status_code=201)
def save_decision(sid: str, data: DecisionInput, user: Annotated[str, Depends(owner)]):
    with DB.begin() as db:
        attempt = owned_attempt(db, sid, user, lock=True)
        if attempt.status not in TERMINAL:
            raise HTTPException(409, "Interview is still open")
        rubric = attempt.state.get("rubric") or db.get(Interview, attempt.interview_id).rubric
        if data.overrides.keys() - {topic["id"] for topic in rubric}:
            raise HTTPException(422, "Unknown competency in score overrides")
        db.add(Decision(session_id=sid, recruiter_id=user, **data.model_dump()))
        return {"saved": True}


@router.get("/sessions/{sid}/recordings")
async def recordings(sid: str, user: Annotated[str, Depends(owner)]):
    def lookup():
        with DB() as db:
            attempt = owned_attempt(db, sid, user)
            if not attempt.recording_consent_at or attempt.status not in TERMINAL:
                return attempt.room_name, {}
            rows = db.scalars(select(Recording).filter_by(session_id=sid))
            return attempt.room_name, {row.id: row.object_key for row in rows}

    room, records = await asyncio.to_thread(lookup)
    return await playback(room, records)
