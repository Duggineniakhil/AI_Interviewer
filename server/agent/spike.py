"""Phase 0 spike: Gnani STT -> Groq (Gemini fallback) -> Gnani TTS over LiveKit.

Purpose is to measure real latency and feel out barge-in before building the
interview logic. Run from the server folder:

    .venv/Scripts/python agent/spike.py dev
"""

import asyncio
import logging
import os
import re
from pathlib import Path

from dotenv import load_dotenv
from livekit.agents import (
    Agent,
    AgentServer,
    AgentSession,
    APIConnectOptions,
    JobContext,
    SessionConnectOptions,
    cli,
    llm,
)
from livekit.plugins import gnani, openai, silero

load_dotenv(Path(__file__).resolve().parents[1] / ".env")

log = logging.getLogger("spike")

INSTRUCTIONS = """You are an AI interviewer running a short practice screen for a backend engineer role.
Your words are spoken aloud, so use plain sentences: no lists, no markdown, no emoji.
Keep every turn to one to three sentences and ask one question at a time.
If an answer is vague, ask one follow-up that refers to something specific the candidate just said.
Keep each question under 25 words. If speech recognition is ambiguous, ask for clarification
or focus on a clear detail. Never assume "cash" means cash flow when it could mean a cache.
Never give hints or answers. If asked, say plainly that you are an AI."""

# Role vocabulary handed to Gnani so technical terms transcribe correctly.
KEYTERMS = [
    "PostgreSQL",
    "Redis",
    "cache",
    "caching",
    "Kubernetes",
    "FastAPI",
    "Kafka",
    "idempotent",
    "WebSocket",
    "Docker",
]

server = AgentServer()


def interview_models() -> list[llm.LLM]:
    # Both services expose OpenAI-compatible streaming endpoints.
    providers = [
        ("GROQ", "https://api.groq.com/openai/v1", "openai/gpt-oss-20b"),
        (
            "GEMINI",
            "https://generativelanguage.googleapis.com/v1beta/openai/",
            "gemini-3.1-flash-lite",
        ),
    ]
    models = [
        openai.LLM(base_url=url, api_key=key, model=os.getenv(f"{name}_MODEL") or default)
        for name, url, default in providers
        if (key := os.getenv(f"{name}_API_KEY"))
    ]
    if not models:
        raise RuntimeError("Set GROQ_API_KEY or GEMINI_API_KEY in server/.env")
    return models


def interview_llm() -> llm.LLM:
    return llm.FallbackAdapter(interview_models(), first_token_timeout=4.0, sticky=True)


def vocabulary(state) -> tuple[list[str], str | None]:
    """Role-specific terms and a one-line subject for the recogniser, from the recruiter's rubric."""
    rubric = state.get("rubric") or []
    names = [str(c.get("name", "")) for c in rubric]
    text = " ".join([state.get("title", ""), *names, *(t["question"] for t in state.get("topics", []))])
    terms = list(KEYTERMS)
    # Product and technology names: CamelCase, ALLCAPS, containing a digit, dot, + or #,
    # or capitalised in the middle of a sentence.
    for before, word in re.findall(r"(^|[a-z,] )([A-Za-z][A-Za-z0-9+#.]*[A-Za-z0-9+#])", text):
        named = re.search(r"[A-Z]", word[1:]) or re.search(r"[0-9+#.]", word) or (before and word[0].isupper())
        if named and word not in terms:
            terms.append(word)
    for phrase in [state.get("title", ""), *names]:
        phrase = " ".join(phrase.split())
        if 2 < len(phrase) <= 60 and phrase not in terms:
            terms.append(phrase)
    subject = ", ".join(n for n in names if n)
    topic = f"Job interview for the role {state.get('title') or 'candidate'}. The candidate answers questions about: {subject}."
    return terms[:100], topic[:1500].replace("<|", "").replace("|>", "") if subject else None


def build_session(*, directed=False, vad=None, state=None) -> AgentSession:
    keyterms, topic = vocabulary(state) if state else (KEYTERMS, None)
    # The LLM adapter handles provider failover, so the model is called once. Speech
    # connections are retried: Gnani restarts its service now and then, and one dropped
    # socket should not end an interview.
    once = APIConnectOptions(max_retry=0)
    again = APIConnectOptions(max_retry=2, retry_interval=0.5, timeout=8)
    session = AgentSession(
        conn_options=SessionConnectOptions(
            stt_conn_options=again,
            llm_conn_options=once,
            tts_conn_options=again,
            max_unrecoverable_errors=2,
        ),
        stt=gnani.STT(
            model="prisma-v3.0",
            language="en-IN",
            keyterms=keyterms,
            topic=topic,
            # Gnani's default. Shorter cuts sentences into fragments and costs accuracy;
            # longer delays the words. The worker joins the stretches of one answer, so a
            # pause here does not end the candidate's turn.
            min_silence_ms=500,
        ),
        llm=None if directed else interview_llm(),
        tts=gnani.TTS(
            model="timbre-v3.0",
            voice=os.getenv("GNANI_TTS_VOICE", "Avinash"),
            language="en-IN",
            synthesize_method="websocket",
        ),
        # Local VAD drives barge-in, because Gnani STT has no interim transcripts.
        vad=vad or silero.VAD.load(),
        turn_handling={
            # The worker interrupts its own lines, and only for sustained speech. Keep
            # listening while a line plays so the words of a real interruption are not lost.
            "interruption": {"mode": "vad", "min_duration": 0.65, "discard_audio_if_uninterruptible": False},
            "preemptive_generation": {"enabled": False},
            "turn_detection": "vad",
            "endpointing": {"min_delay": 0.6, "max_delay": 3.0},
        },
    )

    if directed:
        return session  # Structured turn measurements are collected by agent.worker.

    @session.on("metrics_collected")
    def _on_metrics(ev) -> None:
        m = ev.metrics
        if m.type == "eou_metrics":
            log.info(
                "LATENCY stt_after_speech=%.0fms end_of_turn=%.0fms",
                m.transcription_delay * 1000,
                m.end_of_utterance_delay * 1000,
            )
        elif m.type == "llm_metrics":
            log.info("LATENCY llm_first_token=%.0fms", m.ttft * 1000)
        elif m.type == "tts_metrics":
            log.info("LATENCY tts_first_audio=%.0fms", m.ttfb * 1000)

    @session.on("agent_state_changed")
    def _on_state(ev) -> None:
        log.info("STATE agent %s -> %s", ev.old_state, ev.new_state)

    return session


@server.rtc_session(agent_name="viva-spike")
async def entrypoint(ctx: JobContext) -> None:
    # Bound the cost of an abandoned browser test even if its tab is suspended.
    deadline = asyncio.get_running_loop().call_later(120, ctx.shutdown, "Voice test complete")

    async def cancel_deadline() -> None:
        deadline.cancel()

    ctx.add_shutdown_callback(cancel_deadline)
    session = build_session()
    await session.start(agent=Agent(instructions=INSTRUCTIONS), room=ctx.room)
    await session.say(
        "Hi, I'm your AI interviewer. Can you briefly describe a backend system you built recently?"
    )


if __name__ == "__main__":
    cli.run_app(server)
