# Submission pack

## Form fields

Submit at [netlify.com/unwrapped/submit](https://www.netlify.com/unwrapped/submit) before **Monday 14 December, 11:59pm PT (Tuesday 15 December, 08:59 Lagos)**.

| Field | Value |
|---|---|
| Live site | https://medverity-desk.netlify.app |
| Track | Week 2: work tools |
| Featured primitive | Netlify Database (AI Gateway is also used in a core feature) |
| App name | Medverity |
| One-line description | The shared morning desk that works out what the evidence supports when a medicine fails, and will not let the case close until it has been acted on. |
| How it uses the primitive | Netlify Database holds the evidence and enforces the safety rules itself: it runs the statistical test, creates patient review tasks when a recall is recorded, keeps the audit log add-only and refuses to close a case while anything is unfinished. AI Gateway reads each record with two models from different vendors. |
| Code (optional) | https://github.com/Stella112/Medverity |
| Team slug, name, email | Fill in yourself |

The [official rules](https://www.netlify.com/unwrapped/rules/) ask for no video, social post or repository. Do not publish a production deploy after the deadline until winners are announced.

## Product description

When a medicine stops working, there are at least three explanations: resistance, a poor batch, or bad storage. The evidence sits in a lab book, on a medicine pack and on a temperature chart, held by different people. Medverity brings them into one case. Two AI models read each record and a person confirms it. Fixed rules show what the evidence supports, what it argues against and what is missing, and name the next test. The investigator records a test, referral or recall. A recall asks every facility that held the batch to acknowledge it and creates review tasks for coded patients. Unfinished items travel with each shift handover, and the database refuses to close the case while anything is open.

## Why this is a work tool

| Question | Answer |
|---|---|
| Who opens it every morning? | A medicine safety investigator (unaccepted handovers, overdue recall confirmations, open cases, strongest signal first), pharmacists and clinicians (reports, acknowledgements, patient reviews), lab and storage staff (records to confirm). |
| What manual work does it replace? | Collecting lab results, batch details and temperature logs by phone and paper; keeping a spreadsheet of which facility has confirmed a recall; passing unfinished follow-ups on by word of mouth. |
| How does it cut silos? | Lab, pharmacy and storage each confirm their own record; all of it lands in the same case. |
| How does it prioritise? | Cases with a supported or inseparable explanation come first, then by number of reports. Overdue and unaccepted items sit above them. |
| How do issues survive shift changes? | Signing off creates handover items that stay pending until accepted or reassigned, and block closing the case. |
| How does a recall become accountable? | Each facility acknowledges by name and time; coded patients become owned tasks with due dates; outcomes are recorded. |

## Compared with existing tools

These tools do their own jobs well. Medverity does not replace them, and others may offer a similar joined workflow that we have not found.

| Tool | What it is for | What Medverity adds |
|---|---|---|
| [WHONET](https://whonet.org/) | Managing and analysing microbiology laboratory data | Sets a resistance signal against batch quality and storage, then tracks action |
| [DHIS2](https://dhis2.org/about/) | Health management information: collecting and visualising data | A case workflow for one safety question, with closing rules |
| [SORMAS](https://www.sormas.org/) | Outbreak surveillance and response | Medicine batches, recalls and patient review |
| NAFDAC Med Safety app ([directive](https://nafdac.gov.ng/wp-content/uploads/Files/Resources/Regulatory_Directive/2025-2030/Regulatory-Directive-on-Safety-App.pdf), seen as a search extract only) | Reporting adverse drug reactions to the regulator | What happens inside the facilities before and after a report. Medverity sends nothing to NAFDAC |
| Spreadsheets and hospital record systems | Lists and patient records | Evidence links, rules that cannot be skipped, and blockers on closing. A hospital system may cover parts of this |

## Architecture

- **Front end:** React, React Router and Tailwind, built by Vite.
- **API:** Netlify Functions in `netlify/functions/`.
- **Data:** Netlify Database (Postgres). Migrations in `netlify/database/migrations/` run on deploy.
- **Rules:** pure functions in `src/engine/`, fed by SQL. No model takes part.
- **AI:** `src/ai/readers.ts`, through Netlify AI Gateway.

## Evidence of the two primitives

**Netlify Database**, in the migrations: `fn_fisher_one_sided` (the statistical test), `v_case_batch_failures` (counts and rates), `fn_open_cases` (when a case opens), the recall trigger that writes follow-up tasks, `fn_case_blockers` and `fn_set_case_status` (closing), `v_recall_facilities` (who must acknowledge), add-only triggers on the audit log, evidence and handovers.

**AI Gateway**, with no provider keys of our own: `claude-sonnet-5-5` and `gemini-3.8-flash` each read the same image; `claude-haiku-4-5` matches names to fixed lists and drafts the summary. Calls are cached and capped (`ai_cache`, `ai_usage`). `scripts/check-live-intake.mjs` shows a live read followed by a cached read.

## Demo video script (about 90 seconds)

| Time | Screen | Say |
|---|---|---|
| 0:00 | Welcome page | "A medicine stops working. Is it resistance, a bad batch, or bad storage? The evidence is in three departments. Medverity puts it in one case." |
| 0:12 | Morning queue | "This is what an investigator opens each morning: what was not handed over, what is overdue, then the cases." |
| 0:22 | Intake, lab book sample | "Two models from different vendors read the page through Netlify AI Gateway. A person checks and confirms. Agreement is not proof." |
| 0:36 | Amoxiclav case | "Fixed rules, not AI, say what the evidence supports and what it argues against, and name the next test." |
| 0:50 | Close the loop: send recall | "Recording a recall in the demo asks every facility that held the batch to confirm, and the database creates review tasks for coded patients." |
| 1:05 | Try to close | "It will not close. These are still open." |
| 1:12 | Handover, then Clinician B | "At shift change, unfinished work is handed over and must be accepted." |
| 1:22 | Public check, Annmox 360M | "Anyone can check a batch. This is a real NAFDAC alert. The data in the rest of the demo is synthetic." |

Record on a freshly reset demo. Say "simulated recall": nothing is sent to anyone.

## Limitations and responsible use

Medverity is a demonstration and a workflow support tool. It is not a medical device, does not diagnose or prescribe, and gives no verdict on a medicine or a manufacturer.

- The rules are screening rules with demo thresholds and heat budgets. None is clinically validated.
- Demo roles have no sign-in. Anyone can act as anyone, including recording a recall in the shared demo.
- Nothing is sent to facilities, patients or a regulator.
- Follow-ups come only from coded dispensing records, which are demo data with no import screen.
- Duplicate reports and two photos of the same lab page are not detected.
- "Unreachable" counts as a documented outcome and does not mean a patient was reviewed.
- The antimalarial results are invented and do not reflect how malaria drug resistance is measured.
- Real deployment would need authentication and access control, consent, data-protection agreements, clinical validation of every rule, and links to hospital systems.

**Possible later work, not built:** FHIR interfaces aligned with Nigeria's national architecture, laboratory and pharmacy system integrations, and a public API.

## Final checklist

- [x] Deployed to production
- [x] Live tests passed, both models read a new image, demo reset
- [ ] Click through the tour on the live site once, then press "Reset demo data"
- [ ] Open the NAFDAC alert and check the batch numbers 360M, 4290M and 4231M
- [ ] Optional: set `ADMIN_PASSCODE` in the Netlify environment variables (it takes effect only after another deploy, before the deadline)
- [ ] Submit the form, with your team slug, name and email
- [ ] No production deploys after the deadline until winners are announced
