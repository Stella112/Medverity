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

## Phase 2: Evidence intake - PASSED (one item not seen live)
Vision spike on a deployed (draft) site, through AI Gateway, using the sample pack image: `claude-sonnet-5-5` OK (2.7 s), `gemini-3.8-flash` OK (3.8 s), `claude-haiku-4-5` OK (3.9 s), all fields correct. Temporary function deleted.

Built: `/api/intake/{refs,read,confirm}`, zod schemas, structured JSON output from both vendors, `ai_cache`, per-visitor and global daily caps, one retry on 429, name matching (exact/alias in SQL, then one model from the list or null), field agreement, intake screen, logger CSV parsed by code, three synthetic sample images and a sample CSV.

Verified on the live site:
- `node scripts/check-live-intake.mjs` -> first read `claude-sonnet-5-5:live gemini-3.8-flash:live`, second read `:cache :cache`; lab 23/24 fields agree (the smudged result was returned as null by both), pack 7/7, chart 18/18.
- Function log -> `ai_cache hit: ... - no gateway call`.
- `APP_URL=<live> npx vitest run tests` -> passed: nothing reaches `storage_readings` before Confirm; Confirm writes one row; the same record cannot be confirmed twice.
- Wrong role on confirm -> 403 "This needs the storage role."

Verified locally in the browser: lab sample -> agreeing fields pre-filled, smudged result left empty and flagged, Confirm saved 6 results, no console errors.

Not verified: a true disagreement between the two models has not occurred live; the side-by-side logic is covered by a unit test. Browser downscaling of a large user photo has not been exercised.

Notes: sample readings stored as fallback were captured from real gateway calls and are used only when a live call is not possible. The live test left one test temperature reading dated about 400 days ago; a demo reset removes it. `netlify dev` turns a function's 403 into a 404 (local only). Structured output is used instead of forced tool use, which these Claude models reject.

Credits: 2 production deploys (30) plus a few AI calls.

## Phase 3: rules engine, queue and desk (14 Dec 2026) — PASSED
- Built: `src/engine` (Fisher, Jaccard, three rules, cannot-separate, next test, SQL-backed run in one transaction), case opening and rerun on every confirmation, morning queue, differential desk, AI summary.
- Verified: unit tests for every rule boundary and the statistics; golden cases A, B, C on local and live; engine files never name patient, follow-up or handover tables (test).
- Changed during the phase: the first live summaries contradicted the engine (claimed problems for explanations it had weakened). The model now only rewords the engine's findings, with names and numbers locked in placeholders. Rechecked live: all three match.

## Phase 4: recall, batch passport, public check — PASSED
- Built: close-the-loop tab, printable report, batch passport, public check with single-reader pack photo, alerts loader, migration 000006 (reset keeps real alerts).
- Verified: close refused without acknowledgements and succeeds once everything is documented (end-to-end test, live); recall needs a batch and cannot be sent twice; public check returns on-alert, not-listed and details-wrong; "safe" appears in src only in the disclaimer and the banned-word list and its test. Loader tried on a scratch entry inside a rolled-back transaction.
- Not verified: the printed report's paper layout; a real phone camera capture.

## Phase 5: follow-up and handover — PASSED
- Built: my tasks with fixed outcomes, sign off, accept, reassign, history.
- Verified: end-to-end test (live); UI sign off and incoming list in the browser.
- Not verified: reassign from the UI (the API path is the same function as accept).

## Phase 6: tour, about, reset, README
- Built: 10-step tour, About and limits, two-press reset, README.
- Verified: all 37 tests on the live site; all 10 tour steps in a browser (local); 375 px width has no sideways page scroll on the screens checked; no console errors on live screens checked; PageSpeed (Lighthouse) accessibility on mobile: queue 100, desk 97.

## After Phase 6: tour fix and the full product description (14 Dec 2026), NOT DEPLOYED
Asked for by the product owner: "build exactly what my description says". This goes beyond the brief (reporter sign-in and closed-case feed were out of scope there).

Built: tour buttons moved clear of the Netlify badge; failure report screen and investigator approval; reporter request, approval and one-time link; closed-case public feed; recall builds the patient list from dispensing records and adds lab-result chase tasks; unaccepted handovers on top of the queue, marked overdue; cases ordered by signal then age; counts instead of percentages and rates below 30 reports; two "weakened" conditions; public check no longer fills the batch number; manufacturer on the passport; evidence report carries the AI summary and evidence records; excursion notice after confirming temperatures; migration 000007.

Verified locally: 44 tests across the unit and end-to-end files (one assertion was relaxed because `netlify dev` turns 403 into 404, then that file was re-run: 4 passed); the three demo cases give the same states as before; public check, report form and reporter sign-in clicked through in the browser; tour bar clear of a stand-in badge at 375 to 1536 px.

Not verified: none of this is on the live site; AI reading of a new image (local runs use stored sample readings); printed report layout.

Then, same day: side menu and simpler queue and case screens; migration 000008 (expiry after manufacture is a database constraint, with impossible pack dates kept on the batch flag; Fisher exact test as a database function; six facilities; case A's recall unsent so the tour sends it; one overdue acknowledgement, on the vaccine case); tour follows the 60-second path; NAFDAC Public Alert 35/2025 loaded from the official page.

Then: welcome page and a visual style shared with the owner's CareEcho app; migration 20261214230000 (three medicines, with case B now the antimalarial; batch failure counts and rates from a database view); long AI input is split; "Email the link" for reporter sign-in.

Differences from the description that remain: the rules that turn numbers into states are fixed code, fed by SQL queries; there is no email service, so the investigator sends the sign-in link from their own mail; the antimalarial susceptibility results are invented like all demo data and do not reflect how malaria resistance is measured in practice.

Final review (15 December, local): safety gates (no closing before an action; every facility that held a recalled batch must acknowledge; one finding per summary sentence; public wording never clears a manufacturer), clearer first-visit wording, one-row phone menu. 55 tests passed locally. Details in docs/VERIFICATION.md.
