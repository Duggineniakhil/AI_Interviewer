"""Shared persistence for the API and the voice worker."""

import os
import time
import uuid
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    Column,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    create_engine,
    event,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import declarative_base, sessionmaker

ROOT = Path(__file__).resolve().parent
load_dotenv(ROOT / ".env")
load_dotenv(ROOT / ".local/database.env")
url = os.getenv("DATABASE_URL") or f"sqlite:///{ROOT / 'samvad.sqlite'}"
if os.getenv("SAMVAD_ENV") == "production" and not url.startswith(("postgresql://", "postgresql+psycopg://")):
    raise RuntimeError("Production requires a PostgreSQL DATABASE_URL")
if url.startswith("postgresql://"):
    url = url.replace("postgresql://", "postgresql+psycopg://", 1)
engine = create_engine(url, pool_pre_ping=True)
if engine.dialect.name == "sqlite":

    @event.listens_for(engine, "connect")
    def configure(conn, _):
        conn.isolation_level = None
        conn.execute("PRAGMA foreign_keys=ON")

    @event.listens_for(engine, "begin")
    def begin(conn):
        conn.exec_driver_sql("BEGIN IMMEDIATE")


DB = sessionmaker(engine, expire_on_commit=False)
Base = declarative_base()
document = JSON().with_variant(JSONB(), "postgresql")


def now():
    return time.time_ns() // 1_000_000


def uid():
    return uuid.uuid4().hex


class Recruiter(Base):
    __tablename__ = "recruiters"
    id = Column(String, primary_key=True, default=uid)
    email = Column(String, unique=True, nullable=False)
    password_hash = Column(String, nullable=False)


class Login(Base):
    __tablename__ = "logins"
    digest = Column(String, primary_key=True)
    owner = Column(ForeignKey("recruiters.id"), nullable=False)
    expires = Column(BigInteger, nullable=False)


class Interview(Base):
    __tablename__ = "interviews"
    id = Column(String, primary_key=True, default=uid)
    recruiter_id = Column(ForeignKey("recruiters.id"), nullable=False, index=True)
    title = Column(String, nullable=False)
    job_description = Column(Text, nullable=False)
    duration_min = Column(Integer, nullable=False)
    rubric = Column(document, nullable=False)
    share_slug = Column(String, unique=True, default=uid, nullable=False)
    status = Column(String, default="open", nullable=False)


class Attempt(Base):
    __tablename__ = "sessions"
    id = Column(String, primary_key=True, default=uid)
    interview_id = Column(ForeignKey("interviews.id"), nullable=False, index=True)
    candidate_name = Column(String, nullable=False)
    candidate_email = Column(String, nullable=False)
    consent_at = Column(BigInteger)
    consent_text_version = Column(String)
    recording_consent_at = Column(BigInteger)
    resume_token_hash = Column(String, nullable=False)
    room_name = Column(String, unique=True, nullable=False)
    state = Column(document, default=dict, nullable=False)
    status = Column(String, default="invited", nullable=False, index=True)
    elapsed_active_ms = Column(Integer, default=0, nullable=False)
    heartbeat = Column(BigInteger)
    generation = Column(Integer, default=0, nullable=False)
    seq = Column(Integer, default=0, nullable=False)
    recording_url = Column(String)


class Turn(Base):
    __tablename__ = "turns"
    __table_args__ = (UniqueConstraint("session_id", "seq"),)
    id = Column(String, primary_key=True, default=uid)
    session_id = Column(ForeignKey("sessions.id"), nullable=False)
    seq = Column(Integer, nullable=False)
    speaker = Column(String, nullable=False)
    kind = Column(String, nullable=False)
    text = Column(Text, nullable=False)
    competency_id = Column(String)
    started_ms = Column(Integer, nullable=False)
    ended_ms = Column(Integer, nullable=False)
    captured_at_ms = Column(BigInteger)
    interrupted = Column(Boolean, default=False, nullable=False)


class Event(Base):
    __tablename__ = "session_events"
    id = Column(String, primary_key=True, default=uid)
    session_id = Column(ForeignKey("sessions.id"), nullable=False, index=True)
    type = Column(String, nullable=False)
    at_ms = Column(BigInteger, default=now, nullable=False)
    payload = Column(document, default=dict, nullable=False)


class EvaluationJob(Base):
    __tablename__ = "evaluation_jobs"
    session_id = Column(ForeignKey("sessions.id"), primary_key=True)
    status = Column(String, index=True, nullable=False, default="queued")
    attempts = Column(Integer, nullable=False, default=0)
    created_at = Column(BigInteger, nullable=False, default=now)
    lease_until = Column(BigInteger)
    lease = Column(String)
    report = Column(document)
    error = Column(Text)


class Decision(Base):
    __tablename__ = "decisions"
    id = Column(String, primary_key=True, default=uid)
    session_id = Column(ForeignKey("sessions.id"), index=True, nullable=False)
    recruiter_id = Column(ForeignKey("recruiters.id"), nullable=False)
    outcome = Column(String, nullable=False)
    note = Column(Text, nullable=False)
    overrides = Column(document, nullable=False, default=dict)
    at = Column(BigInteger, nullable=False, default=now)


class Recording(Base):
    __tablename__ = "recordings"
    id = Column(String, primary_key=True)
    session_id = Column(ForeignKey("sessions.id"), index=True, nullable=False)
    generation = Column(Integer, nullable=False)
    object_key = Column(String, nullable=False)
