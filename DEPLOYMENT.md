# Hosting Viva

The [Render blueprint](render.yaml) uses **free** plans: one web service and one PostgreSQL database. Render has no free background workers, so with `VIVA_SINGLE_SERVICE=1` the web service also runs the voice worker and the evaluation loop. This is for a demo, not for load.

- The service sleeps after 15 minutes without requests. The first visit after that takes about a minute, and the voice worker is offline until it wakes.
- It has 512 MB of memory and a fraction of a CPU. Run one interview at a time. It has not been load-tested.
- The free database is deleted after 30 days.

## 1. Keep the hosted interview queue separate

Use a separate LiveKit project for the hosted environment. Two workers registered as `viva-interview` on the same project can receive each other’s jobs even if their databases differ. If reusing your development project, stop the local voice worker before starting the hosted worker. The browser, API and voice worker must use the same LiveKit project. Set provider spending limits and keep the pilot private.

## 2. Deploy the backend

Connect the repository on Render as a Blueprint and select the root `render.yaml`. Automatic deploys are disabled. Enter the secrets when prompted and keep them out of Git, screenshots, browser variables and logs. All of them belong to the single `viva-api` service.

| Setting | Purpose |
| --- | --- |
| `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | Audio rooms and agent dispatch |
| `GNANI_API_KEY` | Speech to text and text to speech |
| `GROQ_API_KEY`, `GEMINI_API_KEY` | Model providers. To use only one, remove the other from the template. |
| `DATABASE_URL` | Filled in from the database |
| `VIVA_ENV=production`, `VIVA_SINGLE_SERVICE=1` | Set by the template |
| `RECRUITER_INVITE_CODE` | Generated. Share only with people authorized to register. |

Optional recording needs the private `RECORDING_S3_*` settings. Without them the consent page omits recording. Start with recording disabled.

The start command runs `python -m alembic upgrade head` and then the API. Check `/health` and `/ready` on the API origin. Both should return HTTP 200. Confirm in LiveKit that a worker named `viva-interview` registered. The API root and interactive docs are disabled in production.

**Moving to paid plans.** Remove `VIVA_SINGLE_SERVICE`, and add two `worker` services with `rootDir: server`: `python -m agent.worker start` for voice (with `GNANI_API_KEY` and the LiveKit and model keys) and `python -m eval_jobs` for evaluation (with the model keys). Both need `DATABASE_URL` and `VIVA_ENV=production`.

## 3. Connect the frontend

Import the repository in Vercel with **Root Directory** set to `web`. Use the Next.js preset, `npm ci` and `npm run build`. Set `VIVA_API_URL` to the HTTPS API origin without a path or trailing slash. Rebuild after changing it. The app proxies `/api/*` to that origin. Keep provider keys and the invite code off Vercel. Check the preview and production environments separately.

## 4. Verify the hosted pilot

Use a synthetic role and separate browser profiles. The first three checks require no model requests. The remaining checks use provider credits.

- [ ] Load the homepage, switch the sample interview role, toggle the calculator and open the architecture guide.
- [ ] Verify `/api/ops` returns 401 when signed out. Register with the private invite code. Confirm an invalid code is rejected.
- [ ] Create a two-minute role manually with one competency. Open the candidate link and check consent and microphone permission. Confirm another recruiter cannot access the report.
- [ ] Start one interview. Give a vague answer, interrupt with a repeat request, then answer concretely. Confirm another prompt never exposes a scoring anchor.
- [ ] Refresh mid-answer and resume in the same profile. Disconnect the candidate device for ten seconds and reconnect. Check that finalized turns appear once and remaining time is sensible. Unfinished speech may need repeating.
- [ ] In a staging-only session, redeploy the service. Confirm the existing job drains or a replacement resumes from a checkpoint within three minutes. Inspect the timeline for stale or duplicate turns.
- [ ] Check evidence, flags, the recruiter decision and Ops timing. If recording was explicitly enabled and consented to, verify quote playback and expiring links. Test the 15-minute speech session rollover separately before allowing long interviews.

## Limits and rollback

Use a single API process for the pilot. Production request ceilings per minute per process are 30 logins, 10 registrations, 8 rubric drafts, 30 dispatches, 60 session creations, 60 room tokens and 20 report requests. These limits are shared. They reset on restart. Before wider access add shared per-account and network limits, a retention schedule, provider quota alerts, backups and a tested restore procedure. Keep a human reviewer responsible for decisions.

Before updating, back up PostgreSQL and record the deployed revisions. Close affected roles to new candidates and let active jobs finish. If a release fails, restore compatible revisions of the API, workers and frontend together. Check database compatibility before rolling back. Never run a destructive migration against candidate data to repair a failed deploy.
