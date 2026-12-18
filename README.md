# Samvad · Phase 1

A local, voice-only interview workspace. The recruiter creates a role, supplies weighted competencies, four scoring anchors and a pool of questions for each, then shares a candidate link. Candidates consent, check their microphone locally, and join a LiveKit room. The recruiter can refresh the candidate list and read the stored transcript. Evaluation and audio recordings are outside this phase.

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

Open [the workspace](http://127.0.0.1:8000/) or [API documentation](http://127.0.0.1:8000/docs). Local links only work on this machine. Use a separate browser profile for a second candidate on the same role. Stop foreground processes with Ctrl+C. Stop the private database with `& $pg -D .local/pg stop -m fast` after both services are stopped.

## Verify without API credits

From server run the isolated tests. The suite uses a temporary SQLite database and mocks dispatch, voice, and model output.

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
.\.venv\Scripts\python.exe -m alembic check
```

Register, create an interview and open the candidate link. Only **Start interview** or **Resume interview** connects the microphone to the room. A local check stays on the device. For a short live test choose two minutes and one competency. Test pause, refresh, resume, repeat, skip and end. To test a worker crash, stop the job mid-question, restart the worker, and check the original transcript for duplicate turns. A replacement worker may repeat the open question. Unfinalized speech can be lost.

## Recovery and cost controls

- Each session keeps a fixed rubric and selected questions. Edits apply to new sessions. Closing a role prevents new starts and lets existing sessions resume.
- The server stores a hash of the candidate's random resume token. The browser stores the token locally. Clearing site data removes access. Recruiter sessions last 24 hours.
- The worker saves each final answer before choosing the next question. Sequence numbers, row locks and a generation counter prevent an old worker from writing into a resumed session.
- Heartbeats run every two seconds. A 12-second gap pauses the clock at the last checkpoint. The browser tries one automatic replacement per connection. Manual resume is available within three minutes of the last checkpoint. A sweep marks expired attempts abandoned.
- The director handles timing, warm-up, repeats, skips, silence prompts and closing locally. For eligible answers it asks Groq for a structured action. On failure Gemini can take over. Failed providers sit out the remaining worker job. Local rules take over if neither responds. Text excerpts are checked against the current answer.
- This is a development build. Use test data. No public hosting, rate limiting, email verification, transcript retention policy, or production monitoring is configured. The basic HTML screens are for exercising Phase 1. The planned Next.js experience, automatic rubric drafting, scoring and evidence playback remain later work.
