# Medverity build log

Live site: https://medverity-desk.netlify.app

## Platform facts looked up (14 Dec 2026)
- Synchronous function timeout: 60 s. Buffered request/response payload: 6 MB (about 4.5 MB of binary, because it is Base64-encoded). Source: docs.netlify.com/build/functions/configuration.
- Observed: a manual draft deploy (`netlify deploy` without `--prod`) provisions the database but its functions get no database connection (`MissingDatabaseConnectionError`). The docs do not mention manual drafts. Database behaviour is therefore verified locally and on production.

## Changes to the brief, approved by Maris ("Go", 14 Dec)
7 facilities (5 hospitals, 1 clinic, 1 store); a second antibiotic for Case B; a freezing excursion on a freeze-sensitive product can open a case; "supported" hypotheses also get a next test; a demo reset; an admin passcode for settings writes; stored sample readings only as a labelled fallback; placeholders for batch and product names in AI drafts; the tour shows existing follow-up tasks; global AI cap 100 a day.

## Phase 1: Foundations - PASSED
Built: Vite + React + TypeScript + Tailwind app shell with role switcher and routes; `/api/health`; migrations for schema, constraints, triggers, functions, views and synthetic seed; Netlify project `medverity-desk`.

Verified:
- `netlify database migrations apply` (local) -> "Applied 3 migrations".
- `netlify database status --branch production` -> "Applied migrations (3)", "Pending migrations (0)".
- Production deploy log -> the 3 migrations loaded under "Netlify Database setup", "Production deploy is live".
- Live `/api/health` -> `"database":"ok"`, people 10, facilities 7, products 4, cases 3, case_reports 22, lab_results 216, storage_readings 17640, followup_tasks 12, recall_acks 2, handovers 3.
- Local: `update audit_log set actor='x'` -> `error: audit_log is add-only: UPDATE is not allowed`.
- Local: closing Case A is refused with the list of blockers; a direct status update is refused; marking a task done without an outcome is refused by a check constraint.
- Live page loads with no console errors.

Not verified: the triggers were exercised on the local database, not by writing to the production one.

Decisions: added an `ai_usage` table (needed for the daily caps); seed lives in `fn_seed_demo()` so the demo can be reset; no continuous deployment from GitHub, because each push would cost a production deploy.

Credits: 1 production deploy (15).
