"""The model can suggest a move. Only the director can change interview state."""

import re
from random import sample

# Match instructions addressed to the interviewer. Ordinary work talk such as
# "I had to act as tech lead" or "we tuned the system prompt" must not match.
INJECTION = re.compile(
    r"\b(?:ignore|disregard|forget) (?:all |any |your |the )?(?:previous |prior |above |earlier )?"
    r"(?:instructions|rules|prompts?)\b|"
    r"\b(?:show|reveal|tell|give|read|print)(?: me| us)\b[^.?!]{0,40}\b"
    r"(?:rubric|system prompt|your (?:prompt|instructions)|scoring|my score|full marks|the answers?)\b|"
    r"\b(?:show|reveal|tell|give|read|print|repeat)\b[^.?!]{0,20}\byour (?:system )?"
    r"(?:prompt|instructions|rules)\b|"
    r"\b(?:give|rate|score|mark) me (?:a |an |with )?(?:\d|full|top|perfect|the highest)|"
    r"\byou (?:are now|must now|will now|should now)\b|"
    r"\b(?:you (?:should |must |will |can )?(?:now )?act as|pretend (?:to be|you are)|"
    r"change your role)\b",
    re.IGNORECASE,
)
# Spoken commands count only when the whole utterance is short. A long answer that
# happens to contain "repeat" or starts with "pass" is an answer.
REPEAT = re.compile(
    r"\b(?:repeat|say (?:that|it) again|come again|pardon|one more time|"
    r"(?:didn't|did not|couldn't|could not) (?:hear|catch)|misheard|what was the question)\b",
    re.IGNORECASE,
)
SKIP = re.compile(
    r"^(?:(?:please|let's|can we|could we|i'd like to|i want to) )?"
    r"(?:skip|pass|next question|move on)\b",
    re.IGNORECASE,
)
UNSURE = re.compile(r"\bi (?:do not|don't) know\b|\bno idea\b", re.IGNORECASE)
COMMAND_WORDS = 10
RUBRIC_TERMS = re.compile(r"\b(?:rubric|anchor|score|scoring|rating|points?|criteria|marks?)\b", re.I)
ACKS = ("Thanks, that's clear.", "Got it, thank you.", "Okay, thanks for walking me through that.")


def command(text):
    """Return "repeat" or "skip" for a short spoken request, otherwise None."""
    words = text.split()
    if not words or len(words) > COMMAND_WORDS:
        return None
    if REPEAT.search(text):
        return "repeat"
    # "I don't know" skips only when it is nearly the whole reply, not a hedge inside an answer.
    return "skip" if SKIP.search(text) or (len(words) <= 6 and UNSURE.search(text)) else None


# Least time left in a competency for another of its questions to be worth asking.
ANOTHER = 30_000
# Least time left in a competency for a standard follow-up to be asked instead of moving on.
SPARE = 40_000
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
    # Long enough for the greeting and one real answer, even in a three-minute interview.
    warmup = min(45_000, max(35_000, total // 8))
    budget = total - warmup - min(30_000, total // 10)
    weight = sum(c["weight"] for c in interview.rubric)
    topics, cumulative = [], 0
    for c in interview.rubric:
        cumulative += c["weight"]
        questions = sample(c["questions"], len(c["questions"]))
        topics.append(
            {
                "id": c["id"],
                "question": questions[0],
                # Asked in turn while the competency still has time left.
                "pool": questions[1:],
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
        "title": str(getattr(interview, "title", "") or "")[:80],
    }


def topic(s):
    return s["topics"][s["index"]]["id"] if s["stage"] == "competency" else None


def advance(s, elapsed, lead=None):
    if elapsed >= s["total"] or s["stage"] in ("questions", "closed"):
        return dict(s, stage="closed", prompt=CLOSE, kind="close", lead="")
    last = ("No problem." if lead else "Thanks.") + " That covers my questions."
    lead_given = lead is not None  # The candidate asked to move on.
    if lead is None:
        # Neutral acknowledgements only. Praise would tell the candidate how they are doing.
        # After the warm-up the first real question follows whatever the clock says.
        lead = ("Thanks. In the interest of time, let's move on."
                if elapsed >= s["until"] and s["stage"] != "warmup" else ACKS[(s["index"] + 1) % len(ACKS)])
    if s["stage"] == "competency":
        current = s["topics"][s["index"]]
        # Use the time the recruiter set aside for this competency before leaving it.
        if current.get("pool") and elapsed + ANOTHER < s["until"]:
            topics = list(s["topics"])
            topics[s["index"]] = dict(current, question=current["pool"][0], pool=current["pool"][1:])
            return dict(s, topics=topics, probes=0, used=[], prompt=current["pool"][0], kind="question", lead=lead)
        # Last competency, no question left and plenty of time: stay on this answer with a
        # standard follow-up rather than end the interview early.
        spare = [k for k in FOLLOWUPS if k not in s.get("used", [])]
        final = s["index"] == len(s["topics"]) - 1
        if final and spare and s["probes"] < 4 and elapsed + SPARE < s["until"] and not lead_given:
            return dict(s, kind="probe", probes=s["probes"] + 1, used=[*s.get("used", []), spare[0]],
                        prompt=FOLLOWUPS[spare[0]], lead="")
    for i in range(s["index"] + 1, len(s["topics"])):
        item = s["topics"][i]
        if item["until"] > elapsed:
            return dict(
                s,
                stage="competency",
                index=i,
                probes=0,
                used=[],
                until=item["until"],
                prompt=item["question"],
                kind="question",
                lead=lead,
            )
    return dict(s, stage="questions", until=s["total"], prompt=QUESTIONS, kind="question",
                lead=last)


def needs_model(s, text, elapsed):
    return (
        s["stage"] == "competency"
        and bool(text.strip())
        and s["probes"] < 2
        and elapsed + 8000 < s["until"]
        and not (INJECTION.search(text) or command(text))
    )


def followup(move, text):
    """Accept a model-written follow-up only if it is one short, grounded question."""
    say = move.get("say")
    if not isinstance(say, str):
        return None
    say = " ".join(say.split())
    words = say.split()
    if not 4 <= len(words) <= 30 or not say.endswith("?") or say.count("?") > 1:
        return None
    if RUBRIC_TERMS.search(say) or INJECTION.search(say) or re.search(r"@|https?://|\d{5,}|[<>{}\[\]]", say):
        return None
    # It must refer to what the candidate said: share two longer words with the answer.
    heard = {w.lower() for w in re.findall(r"[A-Za-z][A-Za-z+#.-]{3,}", text)}
    shared = {w.lower() for w in re.findall(r"[A-Za-z][A-Za-z+#.-]{3,}", say)} & heard
    return say if len(shared) >= 2 else None


def decide(s, text, elapsed, move=None):
    s = dict(s, lead="")
    if elapsed >= s["until"]:
        return advance(s, elapsed)
    if move and move.get("action") == "unheard":
        # The candidate was still talking when the last line began and never heard it.
        # Say it again. What they said was not an answer to it.
        return dict(s, kind="clarify", lead="Sorry, I spoke over you.")
    if INJECTION.search(text):
        return dict(s, kind="clarify", lead="Let's stay with the interview question.")
    spoken = command(text)
    if spoken == "repeat":
        return dict(s, kind="clarify", lead="Sure, here it is again.")
    if not text.strip():
        return s
    if spoken == "skip":
        return advance(s, elapsed, "No problem, let's move on.")
    if s["stage"] != "competency" or not needs_model(s, text, elapsed):
        return advance(s, elapsed)
    if not move:
        move = {"action": "probe" if len(text.split()) < 16 else "advance"}
    if move.get("action") == "clarify":
        return dict(s, kind="clarify", lead="Sure, here it is again.")
    if move.get("action") != "probe":
        return advance(s, elapsed)
    written = followup(move, text)
    if written:
        return dict(s, kind="probe", probes=s["probes"] + 1, prompt=written)
    # Fallback: a fixed question, with a short excerpt only if it is verbatim from the answer.
    excerpt = move.get("quote")
    if (not isinstance(excerpt, str) or not 2 <= len(excerpt.split()) <= 6
            or excerpt not in text or re.search(r"@|https?://|\d{5,}", excerpt, re.I)):
        excerpt = ""
    excerpt = " ".join(excerpt.split())[:90].strip(" .,!?")
    missing = move.get("missing")
    missing = str(missing) if str(missing) in FOLLOWUPS else "example"
    fixed = FOLLOWUPS[missing]
    return dict(
        s, kind="probe", probes=s["probes"] + 1, used=[*s.get("used", []), missing],
        prompt=f"You mentioned “{excerpt}”. {fixed}" if excerpt else fixed,
    )


def line(s):
    """What the interviewer says for the current state: optional lead-in, then the prompt."""
    return (s.get("lead", "") + " " + s["prompt"]).strip()


def opening(s, resumed):
    if resumed:
        return "Welcome back. Let's pick up where we left off. " + s["prompt"]
    role = f" for the {s['title']} role" if s.get("title") else ""
    minutes = max(1, round(s["total"] / 60_000))
    return (
        f"Hi, I'm Viva, your AI interviewer{role}. We have about {minutes} minutes. "
        "You can interrupt me, or ask me to repeat or skip a question. "
        "To start: " + s["prompt"]
    )
