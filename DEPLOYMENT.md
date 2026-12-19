# Hosting Viva

The repository contains a pilot configuration. No services are provisioned by running the local tests. The [Render blueprint](render.yaml) specifies **paid** plans for the API, voice worker, evaluation worker and database. Review the provider’s cost estimate and available memory before applying it. The selected sizes have not been load-tested. [Blueprint reference](https://render.com/docs/blueprint-spec) · [Render pricing](https://render.com/pricing)

## 1. Keep the hosted interview queue separate

Use a separate LiveKit project for the hosted environment. Two workers registered as `viva-interview` on the same project can receive each other’s jobs even if their databases differ. If reusing your development project, stop the local voice worker before starting the hosted worker. The browser, API and voice worker must use the same LiveKit project. Set provider spending limits and keep the pilot private.

## 2. Deploy the backend

Connect the repository on Render and select the root `render.yaml`. Review the service names, region and plans. Use the directory `server` for each Python service. Automatic deploys are disabled. Set secrets through the hosting dashboard and keep them out of Git, screenshots, browser variables and logs.

| Setting | Where it belongs |
| --- | --- |
| `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | API, referenced by voice worker |
| `GROQ_API_KEY`, `GEMINI_API_KEY` | API, referenced by both workers |
| `GNANI_API_KEY` | Voice worker only |
| `DATABASE_URL` | Internal PostgreSQL connection generated for all three services |
| `VIVA_ENV=production` | All three services |
| `RECRUITER_INVITE_CODE` | Generated on the API. Share only with people authorized to register. Rotate after onboarding. |

The template prompts for both model keys. To use only one, remove the unused provider and its references from the template. Optional recording needs the same private `RECORDING_S3_*` settings on the API and voice worker. Without them the consent page omits recording. Start with recording disabled.

The API runs `python -m alembic upgrade head` before deployment. Check `/health` and `/ready` on the API origin. Both should return HTTP 200. If a worker started before the migration, restart it after readiness passes. Confirm the LiveKit worker registered and the evaluation worker stays running. The API root and interactive docs are disabled in production.

## 3. Connect the frontend

Import the repository in Vercel with **Root Directory** set to `web`. Use the Next.js preset, `npm ci` and `npm run build`. Set `VIVA_API_URL` to the HTTPS API origin without a path or trailing slash. Rebuild after changing it. The app proxies `/api/*` to that origin. Keep provider keys and the invite code off Vercel. Check the preview and production environments separately.

## 4. Verify the hosted pilot

Use a synthetic role and separate browser profiles. The first three checks require no model requests. The remaining checks use provider credits.

- [ ] Load the homepage, switch the sample interview role, toggle the calculator and open the architecture guide.
- [ ] Verify `/api/ops` returns 401 when signed out. Register with the private invite code. Confirm an invalid code is rejected.
- [ ] Create a two-minute role manually with one competency. Open the candidate link and check consent and microphone permission. Confirm another recruiter cannot access the report.
- [ ] Start one interview. Give a vague answer, interrupt with a repeat request, then answer concretely. Confirm another prompt never exposes a scoring anchor.
- [ ] Refresh mid-answer and resume in the same profile. Disconnect the candidate device for ten seconds and reconnect. Check that finalized turns appear once and remaining time is sensible. Unfinished speech may need repeating.
- [ ] In a staging-only session, redeploy the voice worker. Confirm the existing job drains or a replacement resumes from a checkpoint within three minutes. Inspect the timeline for stale or duplicate turns.
- [ ] Check evidence, flags, the recruiter decision and Ops timing. If recording was explicitly enabled and consented to, verify quote playback and expiring links. Test the 15-minute speech session rollover separately before allowing long interviews.

## Limits and rollback

Use a single API process for the pilot. Production request ceilings per minute per process are 30 logins, 10 registrations, 8 rubric drafts, 30 dispatches, 60 session creations, 60 room tokens and 20 report requests. These limits are shared. They reset on restart. Before wider access add shared per-account and network limits, a retention schedule, provider quota alerts, backups and a tested restore procedure. Keep a human reviewer responsible for decisions.

Before updating, back up PostgreSQL and record the deployed revisions. Close affected roles to new candidates and let active jobs finish. If a release fails, restore compatible revisions of the API, workers and frontend together. Check database compatibility before rolling back. Never run a destructive migration against candidate data to repair a failed deploy.
