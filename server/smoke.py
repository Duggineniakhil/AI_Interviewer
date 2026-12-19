"""Opt-in provider smoke test with synthetic data. Never sends stored sessions."""

import argparse
import asyncio
import logging
from types import SimpleNamespace

import director
from agent.spike import interview_models
from agent.worker import select_move
from eval_jobs import providers
from evaluation import Evaluator, evaluate

TOPIC = {
    "id": "payments", "name": "Reliability", "weight": 1, "must_have": True,
    "questions": ["How did you prevent duplicate payments?"],
    "anchors": ["Names a tool", "Describes an approach",
                "Gives a personal example", "Gives a personal example with a test and outcome"],
}


async def smoke():
    models, reviewers = interview_models(), providers()
    try:
        first = director.initial(SimpleNamespace(duration_min=2, rubric=[TOPIC]))
        state = director.advance(first, 10_000)
        text = "Our team improved the payment service."
        timings = {}
        move = await select_move(models.copy(), state, 12_000, text, timings)
        if move is None:
            raise RuntimeError("No structured response")
        result = director.decide(state, text, 12_000, move)
        print("Vague answer:", result["kind"], timings, flush=True)
        if result["kind"] != "probe":
            raise RuntimeError("Expected a probe")
        turns = [
            ("agent", state["prompt"]), ("candidate", text), ("agent", result["prompt"]),
            ("candidate", "I added an idempotency key and tested simultaneous retries. Only one payment was created."),
        ]
        evaluator = Evaluator(reviewers)
        report = await evaluate({
            "rubric": [TOPIC], "partial": False, "flags": [], "name": "", "email": "",
            "turns": [{"id": str(i+1), "speaker": who, "text": words,
                       "kind": ["question", "answer", "probe", "answer"][i],
                       "started_ms": i*5000, "competency_id": "payments"}
                      for i, (who, words) in enumerate(turns)]}, evaluator)
        row = report["competencies"][0]
        print("Evaluation attempts:", len(evaluator.models), "verified:", len(row["evidence"]),
              "score:", row["score"], "QA present:", report["interviewer_checks"] is not None)
        if not row["evidence"] or row["score"] not in (3, 4) or report["interviewer_checks"] is None:
            raise RuntimeError("Review evidence, scoring or interviewer QA")
    finally:
        await asyncio.gather(*(m.aclose() for m in models + reviewers), return_exceptions=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true", required=True, help="Use provider credits")
    parser.parse_args()
    logging.disable(logging.CRITICAL)
    try:
        asyncio.run(smoke())
    except Exception as exc:
        raise SystemExit("Provider check failed: " + type(exc).__name__) from None
