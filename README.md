<h1 align="center">Viva - AI Interview Platform</h1>

<p align="center">
  <strong>AI voice interviews that follow up, with scores you can trace to the candidate's own words.</strong>
</p>

<p align="center">
  <a href="https://viva-interviewer-one.vercel.app">Live app</a> ·
  <a href="DEMO_VIDEO_URL_HERE">Demo video</a> ·
  <a href="https://viva-interviewer-one.vercel.app/architecture">Architecture</a>
</p>

<p align="center">
  Next.js · FastAPI · PostgreSQL · LiveKit Agents · Gnani STT and TTS
</p>

---

> [!IMPORTANT]
> **About the live demo.** The live site runs on free hosting: the frontend on Vercel and the whole backend on a single Render free instance with 512 MB of memory. The landing page, recruiter workspace, interview setup, consent flow and architecture page work there. A live voice interview may not: the API and the voice worker share that one small instance, and it can run out of memory and restart when an interview starts. The first request after 15 idle minutes also takes about a minute while the instance wakes up. This is a limit of the free hosting, not of the application. The demo video shows a complete interview, and [Run locally](#run-locally) gives the full experience. A production deployment runs the API, the voice worker and the evaluation worker as separate, properly sized services, as described under [Deployment](#deployment).

> [!TIP]
> **Demo login.** Creating a recruiter account needs an invite code, so a shared reviewer account is set up on the live site. Sign in at [viva-interviewer-one.vercel.app/login](https://viva-interviewer-one.vercel.app/login) with the email `reviewer@example.com` and the password `viva-reviewer-2026`. It is a throwaway account that holds only demo data.

Viva runs structured first-round interviews over live voice. A recruiter defines a role and a rubric and shares a link. The candidate talks to an AI interviewer in the browser. The recruiter then gets a report in which every score is backed by quotes that have been checked against the transcript, and makes the final call.

## What it does

**For recruiters**
- Create an interview from weighted competencies, four scoring anchors per competency and a pool of questions. A model can draft the rubric from a job description for review.
- Share one link per role and track each candidate's status.
- Review a report with a suggested outcome, the formula behind it, verified quotes, flags and the full transcript, then record a decision with a note and optional score overrides.

**For candidates**
- Clear disclosure that the interviewer is an AI, with consent stored on the server before any audio leaves the device. Recording needs separate consent.
- A microphone check that stays on the device.
- A live conversation: the interviewer introduces the format, asks follow-ups about details the candidate mentioned, can be interrupted, and will repeat or skip a question on request.
- Refreshing the page, a dropped connection or a restarted server resumes the interview from the last saved turn.

**For operators**
- An operations page with p50 and p95 response latency broken down by stage, error and reconnect rates, completion rate and a per-interview timeline.
- An automated review of the interviewer itself for leading questions, repetition and missed follow-ups.

## Interface

One visual system runs across the landing page, the recruiter workspace and the candidate flow.

- **Ink and highlighter.** Deep aubergine ink on a pale lilac page, with a single accent: a highlighter yellow. The yellow marks the candidate's own words wherever a score cites them, so evidence looks the same on the landing page, the preview and the real report.
- **Real people, not illustrations.** The landing page opens on a video of a candidate mid-answer with a captioned sample interview that can be paused and switched between three roles. Sign-in, consent and the microphone check each carry a photograph.
- **One dark screen.** The voice room is the only dark page. An orb reacts to the audio: white while the interviewer speaks, yellow while it listens.
- **Type.** Bricolage Grotesque for headings, Geist for interface text and Fraunces for quoted speech.
- **Motion with a reason.** Animation is limited to the live captions, the audio orb, score bars and the highlight on a quote. Everything respects the reduced-motion setting, and the layout works down to phone width.

## How it works

```
Browser (Next.js) ── HTTPS ──► FastAPI ──► PostgreSQL ◄── Evaluation worker
       │                          │              ▲
       │ WebRTC audio             │ dispatch     │ checkpoint after every turn
       ▼                          ▼              │
   LiveKit room ◄──────────── Interview worker ──┘
                               ├─ Gnani Prisma v3.0 (speech to text)
                               ├─ Groq, with Gemini as fallback (next move)
                               └─ Gnani Timbre v3.0 (text to speech)
```

| Component | Role |
|---|---|
| `web/` | Next.js app: landing, recruiter workspace, candidate flow, voice room, report, `/ops`, `/architecture` |
| `server/api/` | FastAPI: auth, interviews, sessions, room tokens, agent dispatch, reports, metrics |
| `server/agent/` | LiveKit Agents worker that runs one interview per room |
| `server/director.py` | Interview state machine: stages, time budget, repeat and skip, transitions |
| `server/sessions.py` | Transactional checkpoints and stale-worker fencing |
| `server/evaluation.py` | Evidence extraction, quote verification, scoring and recommendation |
| `server/eval_jobs.py` | Evaluation worker that picks up finished interviews from a job table |

The `/architecture` page walks through the interview lifecycle, a single voice turn, recovery, evaluation and the scaling plan with diagrams.

## Design decisions

**Code owns the structure; the model owns the wording.** A deterministic director controls stages, the time budget per competency and when the interview ends. The model only suggests the next move (advance, probe or clarify) and writes the follow-up question. Code speaks that question only if it is a single short question that refers to the candidate's answer and mentions nothing about scoring. Otherwise a fixed question is used. If both model providers fail, local rules keep the interview going.

**Scores must be earned by evidence.**
1. Candidate name, email and personal disclosures are redacted before evaluation. The evaluator sees text only, so voice and accent cannot affect a score.
2. A model proposes verbatim quotes per competency.
3. Code checks each quote against the source turn and drops any that do not match.
4. Scoring runs twice on the verified quotes against the four anchors. A gap of more than one point marks the competency for human review. The lower score is used when they agree.
5. With no verified evidence the result is "insufficient evidence", not a low score.
6. The advance, hold or reject suggestion is computed by a formula shown on the report. A recruiter always makes the decision.

**Hard to game.** Follow-ups are built from what the candidate just said. Scores above 2 need a first-person account, so listing keywords does not help. The transcript is passed to the evaluator as untrusted data. Attempts to instruct the interviewer are flagged and excluded from evidence. Tab switches and low-confidence transcription are surfaced as flags for review and never change a score automatically.

**Every answer is saved before the next question is chosen.** Checkpoints are transactional and carry a generation number, so a replaced worker or a stale browser tab cannot write into a resumed session. The interview clock counts active time only and pauses while the candidate is disconnected.

**Built to scale out.** The API is stateless. Each interview is an isolated worker job whose state lives in PostgreSQL, so any worker can resume any session. Section deadlines are tracked in memory and a live interview writes at most one keep-alive row every five seconds. Evaluation runs in a separate worker. The architecture page covers the path to 10,000 concurrent interviews and what has not been load-tested.

## Gnani integration

Speech to text uses Prisma v3.0 over streaming WebSocket with `en-IN`, and text to speech uses Timbre v3.0 over WebSocket, both through the official `livekit-plugins-gnani` package. No fallback speech provider was needed.

| Behaviour | How it is handled |
|---|---|
| STT returns final transcripts only | Barge-in is driven by local voice activity detection; captions appear per utterance |
| STT sessions close after 15 minutes | The plugin reconnects on its own; interviews are not limited by it |
| End of turn is decided by silence | Minimum silence is raised to 700 ms so a pause mid-thought does not cut the candidate off |
| Technical vocabulary | Role terms are passed as key terms so words like "cache" and "Kubernetes" transcribe correctly |
| Concurrency is capped per plan | Listed as the first quota to raise in the scaling plan |

## Run locally

Requirements: Python 3.13, Node.js 22, and accounts for LiveKit Cloud, Gnani, and Groq or Gemini.

```bash
# Backend
cd server
python -m venv .venv
.venv/Scripts/python -m pip install -r requirements.txt   # macOS/Linux: .venv/bin/python
cp .env.example .env                                      # then fill in the keys
.venv/Scripts/python -m alembic upgrade head
.venv/Scripts/python -m uvicorn api.main:app --port 8000
```

In two more terminals, from `server/`:

```bash
.venv/Scripts/python -m agent.worker dev    # interview worker
.venv/Scripts/python -m eval_jobs           # evaluation worker
```

```bash
# Frontend
cd web
npm ci
npm run dev
```

Open http://localhost:3000. Without `DATABASE_URL` a local SQLite file is used; set it to a PostgreSQL URL for anything beyond a quick try.

| Variable | Purpose |
|---|---|
| `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | Real-time audio rooms and agent dispatch |
| `GNANI_API_KEY` | Speech to text and text to speech |
| `GROQ_API_KEY`, `GEMINI_API_KEY` | At least one is required; the other is the fallback |
| `DATABASE_URL` | PostgreSQL connection string |
| `RECORDING_S3_*` | Optional private storage for consented audio recordings |
| `VIVA_ENV`, `RECRUITER_INVITE_CODE` | Production mode and restricted recruiter registration |

## Tests

```bash
cd server
.venv/Scripts/python -m unittest discover -s tests
```

The suite runs without API credits. It covers checkpointing and recovery, stale-worker fencing, quote verification, scoring gates, and simulated candidates (strong, vague, rambling, silent, instruction-injecting and keyword-stuffing) run against the real director with a scripted model.

## Deployment

`render.yaml` deploys to Render free plans: one web service that runs the API, the interview worker and the evaluation loop together, plus PostgreSQL. On paid plans the two workers run as separate services.

The free instance is enough to browse the product but not to run voice interviews reliably. Idle, the API and voice worker together use about 370 MB of its 512 MB, and loading the speech model for an interview pushes it over the limit. For real use, give the voice worker its own instance with at least 2 GB of memory and run the evaluation worker separately; nothing in the code needs to change beyond removing `VIVA_SINGLE_SERVICE`. The frontend deploys to Vercel with `web/` as the root directory and `VIVA_API_URL` pointing at the API. See [DEPLOYMENT.md](DEPLOYMENT.md) for the steps and the hosted acceptance checklist.

## Limitations

- The free live demo cannot reliably run a voice interview; see the note at the top.
- English (`en-IN`) only.
- Evidence playback seeks to the start of an answer, because word-level timing is not available.
- Redaction is pattern-based and can miss personal details.
- Rate limits are per API process, and the 10,000-concurrent plan has not been load-tested.
- Scheduling, email, applicant tracking integrations, video, coding exercises and identity checks are out of scope.

## Credits

Photography and video from Pexels, used under the Pexels license.
