# Samvad · Phase 5

[Watch the narrated walkthrough](http://127.0.0.1:3000/demo) or open the [MP4](web/public/tour.mp4) with [English captions](web/public/tour.vtt). This illustrated example uses synthetic interview answers. The [deployment guide](DEPLOYMENT.md) covers the Render template, Vercel settings, worker isolation and hosted acceptance checks.

Explore the [interactive architecture guide](http://127.0.0.1:3000/architecture) for the interview lifecycle, voice timing targets, reconnect behavior, evidence checks and a proposed scaling plan. The guide uses static diagrams and makes no model calls.

A local, voice-only interview workspace. The recruiter creates a role, supplies weighted competencies, four scoring anchors and a pool of questions for each, then shares a candidate link. Candidates consent, check their microphone locally, and join a LiveKit room. Recruiters can review transcripts, verify evidence, and log a hiring decision.

## Start locally

Use Python 3.13. In PowerShell from the repository root, prepare the environment once.

```powershell
Set-Location server
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

Set the LiveKit URL, key and secret, Gnani key, and at least one of GROQ_API_KEY or GEMINI_API_KEY in server/.env. Keep the file private. Run the API and worker against the same database. Configuration precedence is process environment, server/.env, then server/.local/database.env. Without DATABASE_URL, a local SQLite file is used for development. For PostgreSQL use a dedicated database and the URL format in .env.example.

On this workstation a private PostgreSQL 18 cluster under server/.local/pg uses loopback port 5439. It runs independently of the Windows PostgreSQL service. After a reboot start it from server before applying migrations.

```powershell
$pg = 'C:\Program Files\PostgreSQL\18\bin\pg_ctl.exe'
& $pg -D .local/pg status
if ($LASTEXITCODE -eq 3) { & $pg -D .local/pg -l .local/pg.log -o "-p 5439 -h 127.0.0.1" start }
```

From server, apply the migration and run the API.

```powershell
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m uvicorn api.main:app --host 127.0.0.1 --port 8000
```

In a second terminal from server run the named worker.

```powershell
.\.venv\Scripts\python.exe -m agent.worker dev
```

From the repository root, start the Next.js frontend in another terminal.

```powershell
Set-Location web
npm.cmd ci
npm.cmd run dev
```

Open [Samvad](http://127.0.0.1:3000/) or [API documentation](http://127.0.0.1:8000/docs). The frontend proxies API requests to localhost port 8000 by default. Set `SAMVAD_API_URL` before building or starting the development server to point it at another backend. Local links only work on this machine. Use a separate browser profile for a second candidate on the same role. Stop foreground processes with Ctrl+C. Stop the private database with `& $pg -D .local/pg stop -m fast` after the backend services have stopped.

## Evaluation and recordings

From server, run the evaluation worker in a separate terminal.

```powershell
.\.venv\Scripts\python.exe -m eval_jobs
```

The worker picks up completed interviews and abandoned interviews with turns. An eligible evaluation makes one evidence extraction request and two independent scoring requests when verified evidence exists. A failing provider can cause one fallback request for that step. A failed job can be retried from the report. Interviews with the earlier consent text generate a report for manual review without sending transcript text to an evaluator.

Set the private S3-compatible storage variables from `server/.env.example` to enable recording with separate candidate consent. LiveKit Egress stores audio-only OGG files. An authenticated recruiter can request five-minute playback URLs. Evidence buttons seek to the start of the underlying turn because word timing is unavailable. Redaction uses pattern matching and can miss personal disclosures. Review reports and apply recruiter judgment before recording a decision.

## Interview operations

Sign in as a recruiter and open [Ops](http://127.0.0.1:3000/ops). The page reads the most recent 50 started sessions owned by that recruiter and refreshes every 30 seconds while visible. The table filter leaves the summary unchanged. No model or audio requests run when viewing Ops. Restart the API, interview worker and evaluator after updating. The existing session events and evaluation reports hold the new fields, so no schema change or historical backfill is required.

- Completion counts completed sessions among completed and abandoned attempts. A candidate ending the call counts as completed even when the assessment is partial. Error and reconnect rates count affected sessions once. Error signals include dispatch, worker, voice and model errors, including recovered model failures, and currently failed evaluations. The time budget uses active time including closing speech and the original role duration.
- p50 and p95 use nearest rank over available samples only. Response time runs from the candidate’s speech end to the first reply audio reported by LiveKit. Stage timings measure final transcription delay, first content token on the successful model attempt and first synthesized audio byte. Local decisions skip the model. Stage times overlap and exclude some overhead. Talk share uses timed speech spans. Coverage counts distinct competencies with a recorded candidate turn. Dashes indicate missing measurements. Gnani reconnect attempts rely on the pinned plugin’s internal retry log messages.
- Select **Timeline** for turns, disruptions and quality flags. The evidence extraction request also checks redacted interviewer prompts for leading questions, repetition and missed follow-ups. It adds input tokens without adding a request. Flags must reference actual interviewer turns and stay separate from candidate scoring. Missing consent, no eligible answers, older reports or an invalid review can leave quality checks unavailable. Humans should verify each flag in the report. Time overruns are checked directly against the session clock.
- The API exposes process liveness at `GET /health` and database readiness at `GET /ready` on port 8000. These probes do not contact voice or model providers. Application telemetry is JSON on stderr with a session ID (null for global maintenance), event name and millisecond timestamp. Framework and SDK logs use their own formats. Restrict access to logs and session identifiers.

## Verify without API credits

From server run the isolated tests. The suite uses a temporary SQLite database and mocks dispatch, voice, and model output.

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
.\.venv\Scripts\python.exe -m alembic check
```

The scenario suite uses a scripted streaming model for strong, vague, rambling, silent, instruction-injecting and keyword-heavy answers. Labeled transcript replays check matching, unsupported scores and deterministic handling of identical model outputs. This does not measure real model variability.

## Optional live checks

From server, `python -m smoke --live` uses provider credits for one synthetic follow-up and one evaluation, normally four model requests. It includes no microphone or stored candidate data. Each step can try a fallback provider. It fails if the follow-up, verified evidence, expected score range or interviewer review is missing. Never add this command to automatic CI.

Register, create an interview and open the candidate link. Only **Start interview** or **Resume interview** connects the microphone to the room. A local check stays on the device. For a short live test choose two minutes and one competency. Test pause, refresh, resume, repeat, skip and end. To test a worker crash, stop the job mid-question, restart the worker, and check the original transcript for duplicate turns. A replacement worker may repeat the open question. Unfinalized speech can be lost.

## Recovery and cost controls

- Each session keeps a fixed rubric and selected questions. Edits apply to new sessions. Closing a role prevents new starts and lets existing sessions resume.
- The server stores a hash of the candidate's random resume token. The browser stores the token locally. Clearing site data removes access. Recruiter sessions last 24 hours.
- The worker saves each final answer before choosing the next question. Sequence numbers, row locks and a generation counter prevent an old worker from writing into a resumed session.
- Heartbeats run every two seconds. A 12-second gap pauses the clock at the last checkpoint. The browser tries one automatic replacement per connection. Manual resume is available within three minutes of the last checkpoint. A sweep marks expired attempts abandoned.
- The director handles timing, warm-up, repeats, skips, silence prompts and closing locally. For eligible answers it asks Groq for a structured action. On failure Gemini can take over. Failed providers sit out the remaining worker job. Local rules take over if neither responds. Text excerpts are checked against the current answer.
- A session permits up to ten dispatch reservations, including failed starts. A failed evaluation can be retried until it reaches three attempts. **Draft rubric with AI** makes a single model request when selected. Review the draft before applying it.
- The production configuration restricts registration and throttles selected routes per process. Use test data during the pilot. Email verification, transcript retention automation, distributed throttling and external alerting remain outside this release.
