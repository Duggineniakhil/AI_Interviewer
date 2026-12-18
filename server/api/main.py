import asyncio
import logging
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI
from fastapi.responses import FileResponse
from sqlalchemy import text

from api.core import router
from database import DB, ROOT
from sessions import sweep


async def cleanup():
    while True:
        try:
            await asyncio.to_thread(sweep)
        except Exception:
            logging.getLogger(__name__).exception("Session cleanup failed")
        await asyncio.sleep(5)


@asynccontextmanager
async def lifespan(app):
    task = asyncio.create_task(cleanup())
    try:
        yield
    finally:
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task


app = FastAPI(title="Samvad interview API", lifespan=lifespan)
app.include_router(router)


@app.get("/health")
def health():
    with DB() as db:
        db.execute(text("SELECT 1 FROM sessions LIMIT 1"))
    return {"ok": True}


@app.get("/")
def home():
    return FileResponse(ROOT / "web/recruiter.html")


@app.get("/i/{slug}")
def candidate(slug: str):
    return FileResponse(ROOT / "web/candidate.html")
