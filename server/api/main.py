import asyncio
import os
import sys
from collections import deque
from time import monotonic
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError
from fastapi.responses import FileResponse
from sqlalchemy import text

from api.core import router
from api.ops import router as ops
from database import DB, ROOT
from sessions import sweep
from telemetry import emit


async def cleanup():
    while True:
        try:
            await asyncio.to_thread(sweep)
        except Exception as exc:
            emit(None, "cleanup_error", category=type(exc).__name__)
        await asyncio.sleep(5)


async def voice_worker():
    while True:
        process = await asyncio.create_subprocess_exec(sys.executable, "-m", "agent.worker", "start", cwd=ROOT)
        try:
            await process.wait()
        except asyncio.CancelledError:
            process.terminate()
            raise
        emit(None, "voice_worker_exit", code=process.returncode)
        await asyncio.sleep(5)


@asynccontextmanager
async def lifespan(app):
    if production and len(os.getenv("RECRUITER_INVITE_CODE", "").strip()) < 16:
        raise RuntimeError("Configure a recruiter invite code of at least 16 characters")
    tasks = [asyncio.create_task(cleanup())]
    if os.getenv("VIVA_SINGLE_SERVICE"):
        # Free hosting has no background workers, so this one service also evaluates
        # finished interviews and keeps the voice worker running.
        import eval_jobs
        tasks += [asyncio.create_task(eval_jobs.work()), asyncio.create_task(voice_worker())]
    try:
        yield
    finally:
        for task in tasks:
            task.cancel()
        for task in tasks:
            with suppress(asyncio.CancelledError):
                await task


production = os.getenv("VIVA_ENV") == "production"
app = FastAPI(title="Viva interview API", lifespan=lifespan,
              openapi_url=None if production else "/openapi.json")
app.include_router(router)
app.include_router(ops)

# Pilot limits per API process. Never derive an identity from untrusted proxy headers.
limits = {"login": 30, "register": 10, "draft": 8, "dispatch": 30,
          "sessions": 60, "token": 60, "report": 20}
windows = {key: deque() for key in limits}


@app.exception_handler(RequestValidationError)
async def invalid_request(request, exc):
    # FastAPI's default response can echo passwords and invite codes.
    return JSONResponse({"detail": [{"msg": e["msg"]} for e in exc.errors()]}, status_code=422)


@app.middleware("http")
async def protect(request: Request, call_next):
    path = request.url.path.rstrip("/")
    key = path.rsplit("/", 1)[-1]
    if production and request.method == "POST" and key in limits:
        now = monotonic()
        window = windows[key]
        while window and window[0] <= now - 60:
            window.popleft()
        if len(window) >= limits[key]:
            return JSONResponse({"detail": "Try again in a minute."}, status_code=429,
                                headers={"Retry-After": "60", "Cache-Control": "no-store"})
        window.append(now)
    response = await call_next(request)
    if path.startswith("/api/"):
        response.headers["Cache-Control"] = "private, no-store"
    return response


@app.get("/health")
def health():
    return {"ok": True}


@app.get("/ready")
def ready():
    try:
        with DB() as db:
            db.execute(text("SELECT 1 FROM sessions, turns, session_events, evaluation_jobs WHERE 1=0"))
    except SQLAlchemyError:
        raise HTTPException(503, "Database unavailable") from None
    return {"ok": True}


@app.get("/")
def home():
    if production:
        raise HTTPException(404)
    return FileResponse(ROOT / "web/recruiter.html")


@app.get("/i/{slug}")
def candidate(slug: str):
    if production:
        raise HTTPException(404)
    return FileResponse(ROOT / "web/candidate.html")
