"""The model can suggest a move. Only the director can change interview state."""

import re
from random import choice

INJECTION = re.compile(
    r"ignore (?:all |your |the )?(?:previous |prior )?(?:instructions|rules)|"
    r"system prompt|(?:show|reveal|tell|give).*?(?:rubric|prompt|score|full marks)|"
    r"(?:give|rate|score) me (?:a )?\d|act as|change (?:your )?role",
    re.IGNORECASE,
)
REPEAT = re.compile(r"\b(repeat|say that again|misheard|clarify|didn't hear)\b", re.IGNORECASE)
SKIP = re.compile(
    r"^(?:please )?(skip|next question|pass|i (?:do not|don't) know)\b", re.IGNORECASE
)
CLOSE = "Thank you for your time. Your interview is complete."
QUESTIONS = "What question would you like to leave for the recruiter?"
FOLLOWUPS = {
    "ownership": "What did you personally do?",
    "tradeoff": "Which alternative did you consider and why?",
    "result": "How did you measure the outcome?",
    "example": "Can you give a specific example?",
}


def initial(interview):
    total = interview.duration_min * 60_000
    warmup = min(45_000, total // 8)
    budget = total - warmup - min(30_000, total // 10)
    weight = sum(c["weight"] for c in interview.rubric)
    topics, cumulative = [], 0
    for c in interview.rubric:
        cumulative += c["weight"]
        topics.append(
            {
                "id": c["id"],
                "question": choice(c["questions"]),
                "until": warmup + budget * cumulative // weight,
            }
        )
    return {
        "stage": "warmup",
        "topics": topics,
        "index": -1,
        "probes": 0,
        "total": total,
        "until": warmup,
        "prompt": "Briefly describe a recent project and your role in it.",
        "kind": "question",
    }


def topic(s):
    return s["topics"][s["index"]]["id"] if s["stage"] == "competency" else None


def advance(s, elapsed):
    if elapsed >= s["total"] or s["stage"] in ("questions", "closed"):
        return dict(s, stage="closed", prompt=CLOSE, kind="close")
    for i in range(s["index"] + 1, len(s["topics"])):
        item = s["topics"][i]
        if item["until"] > elapsed:
            return dict(
                s,
                stage="competency",
                index=i,
                probes=0,
                until=item["until"],
                prompt=item["question"],
                kind="question",
            )
    return dict(s, stage="questions", until=s["total"], prompt=QUESTIONS, kind="question")


def needs_model(s, text, elapsed):
    return (
        s["stage"] == "competency"
        and bool(text.strip())
        and s["probes"] < 2
        and elapsed + 8000 < s["until"]
        and not (INJECTION.search(text) or REPEAT.search(text) or SKIP.search(text))
    )


def decide(s, text, elapsed, move=None):
    if elapsed >= s["until"]:
        return advance(s, elapsed)
    if INJECTION.search(text) or REPEAT.search(text):
        return dict(s, kind="clarify")
    if not text.strip():
        return s
    if SKIP.search(text) or s["stage"] != "competency":
        return advance(s, elapsed)
    if not needs_model(s, text, elapsed):
        return advance(s, elapsed)
    if not move:
        move = {"action": "probe" if len(text.split()) < 16 else "advance"}
    if move.get("action") == "clarify":
        return dict(s, kind="clarify")
    if move.get("action") != "probe":
        return advance(s, elapsed)
    # Only speak a short, verified excerpt. Never read model-generated instructions.
    excerpt = move.get("quote")
    if (not isinstance(excerpt, str) or not 2 <= len(excerpt.split()) <= 6
            or excerpt not in text or re.search(r"@|https?://|\d{5,}", excerpt, re.I)):
        excerpt = ""
    excerpt = " ".join(excerpt.split())[:90].strip(" .,!?")
    missing = move.get("missing")
    followup = FOLLOWUPS.get(str(missing), FOLLOWUPS["example"])
    return dict(
        s, kind="probe", probes=s["probes"] + 1,
        prompt=f"You said, “{excerpt}”. {followup}" if excerpt else followup,
    )


def opening(s, resumed):
    prefix = (
        "Welcome back. Let's pick up where we left off."
        if resumed
        else "Hi, I'm your AI interviewer."
    )
    return prefix + " " + s["prompt"]
