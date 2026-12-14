# Medverity

A medicine safety investigation desk. Live: https://medverity-desk.netlify.app (no sign-up, works on a phone).

**The demo data is synthetic.** The facilities, people, products, batches, lab results, temperature logs and patient codes are invented. The one exception is a published NAFDAC alert, quoted with its source link (see below).

## The problem

When patients stop responding to a medicine, there are at least three very different explanations: the organism has become resistant, the batch is of poor quality, or the stock was stored badly. The evidence for each sits in different places (a lab book, a medicine pack, a temperature chart), often on paper. Then, even when a cause is suspected, the follow-through is where things get lost: who was told, which patients were reviewed, and what was handed over at the end of a shift.

## What it does

1. **Report.** A pharmacist or clinician reports a suspected failure or a quality complaint. Enough reports for one medicine open a case.
2. **Evidence intake.** Photograph a lab book page, a pack or a temperature chart, or upload a logger CSV. Two AI models from different vendors read each image. A person checks every field and confirms. Nothing counts before that.
3. **Differential desk.** Fixed rules weigh resistance, poor quality and storage side by side, show the evidence for, against and missing, and name the next best test.
4. **Close the loop.** Recalls, facility acknowledgements, patient reviews, chased lab results and shift handovers. Every facility that held a recalled batch is asked to acknowledge. The database refuses to close a case before any action is recorded, or while anything is outstanding. Recalls are recorded here only; nothing is sent outside the app.
5. **Public pages.** Anyone can check a batch against the alerts held, or read the closed cases an investigator has published. No account.
6. **Reporter sign-in.** A pharmacist or clinician asks for access, an investigator approves, and a one-time link signs them in.

"Take the 60-second tour" on the first screen walks through all of it.

## How Netlify is used

| Primitive | What it does here |
|---|---|
| **AI Gateway** | All model calls, with no provider keys of our own. Reader A is `claude-sonnet-5-5` and reader B is `gemini-3.8-flash`, so each image is read by two vendors and disagreements are shown to the person. `claude-haiku-4-5` matches written names to fixed lists and drafts the case summary. Model names are rows in the `settings` table. |
| **Netlify Database** (Postgres) | Holds all data and thresholds, and enforces the rules that must not be bypassed: the audit log and handovers are add-only, evidence can be confirmed once and never edited, a case status changes only through one function, a case cannot close with open items, a recall cannot be marked done without every acknowledgement, and patient rows have no column for a name. Sending a recall creates the follow-up tasks by trigger. |
| **Functions** | The API: intake, cases and queue, batches and public check, follow-up and handover, settings and reset. |
| **Hosting and deploys** | The React app, with migrations applied on deploy. |

## The rules

No AI is involved in deciding the state of an explanation. All numbers below are rows in `settings`.

| Explanation | Supported | Weakened | Open |
|---|---|---|---|
| Resistance | Non-susceptible share up by 15 points or more over the 12-week baseline, and one-sided Fisher exact p below 0.05 | Share no more than 5 points above baseline, or failures follow one batch across two or more organisms | Fewer than 30 results in the window or baseline (no percentage shown), or anything in between |
| Poor quality | 60% or more of failures with a known batch are on one batch at 2 or more facilities, or a batch is on an alert, or its pack details are inconsistent | 5 or more known, 3 or more batches, and no batch above 30%; or one facility has every failure on a batch others used without any | No dispensing counts, or otherwise |
| Storage | Hours above the limit exceed the product's heat budget, or a freeze-sensitive product reached 0 °C | Every log covers 90% or more of the period with no excursion | Coverage below 50%, no known heat budget, or anything in between |

Below 30 reports, poor quality is stated as counts ("8 of 10"), with no percentage and no rate.

Two supported explanations at the same sites (Jaccard overlap 0.8 or more) become **cannot separate**, and the next test is chosen to tell them apart. The next test comes from a fixed lookup.

A case opens on 3 or more treatment failure reports for a product across 2 or more facilities, or 4 at one facility, or a freezing excursion for a freeze-sensitive product.

## Safety rules

- These are screening signals, not confirmed causes. Thresholds and heat budgets are demo values.
- No verdicts: the app never states that a medicine is bad, was the reason for harm, or is all right to use.
- The public check's "not found" answer is always: "Not on any alert we hold. This does not mean the medicine is safe."
- AI never decides. It reads, matches and drafts; a person confirms; rules decide.
- Drafted summaries only reword the engine's findings. Numbers and batch names are placeholders filled by code, and sentences with unknown evidence ids, stray digits or banned words are dropped.
- No real patient data. Patients are codes, and there is no free-text patient field.
- No treatment advice and no vaccine reaction claims.
- Reports are private until an investigator approves them, and are never shown as a regulator finding.
- A closed case is published only in fixed wording chosen by code. The public check never fills in a batch number by itself.
- Text in images and files is treated as data, never as instructions.

## Real regulator alerts

The demo ships with one synthetic alert and one real one: [NAFDAC Public Alert No. 35/2025](https://nafdac.gov.ng/public-alert-no-35-2025-substandard-batches-of-annmox-amoxicillin-suspensions-125mg-5ml-and-jawamox-amoxicillin-suspension-125mg-5ml-manufactured-by-jawa-international-ltd-due-to-low-ac/) (Annmox 360M, Jawamox 4290M and 4231M), released 22 October 2025. No demo case, report or patient is linked to those products. To add real ones, put them in `data/regulator_alerts.json` as `{product_name, batch_number, finding, publish_date, source_url}` with an `https` source, run `node scripts/load-alerts.mjs`, check the generated migration and deploy.

## More

- [Problem research](docs/RESEARCH.md)
- [Submission pack: positioning, comparison, architecture, demo script, limitations](docs/SUBMISSION.md)
- [Verification report](docs/VERIFICATION.md)

## Run locally

Needs Node 22+, the Netlify CLI, and `netlify login` plus `netlify link`.

```bash
npm install
netlify dev
netlify database migrations apply   # in a second terminal
```

Open http://localhost:8888. On the free plan, Netlify does not allow AI Gateway calls from local development, so model features work only on a deployed site; locally the sample images fall back to stored results that are labelled as pre-extracted. Make sure no `ANTHROPIC_API_KEY` of your own is set in that terminal.

```bash
npm test                                          # unit tests
APP_URL=http://localhost:8888 npm test -- --no-file-parallelism   # plus end to end (resets demo data)
```

Optional environment variable: `ADMIN_PASSCODE` lets an investigator edit thresholds. Without it they are read-only.

## Known limits

- A demo, not a medical device. The rules are screening rules that have not been clinically validated.
- Demo roles have no sign-in: anyone can act as anyone, and everyone shares one database. "Reset demo data" restores it. Reporter links show how sign-in would work; they are not access control.
- There is no email service, so the investigator sends a reporter's link from their own mail app.
- The same failure reported twice is counted twice.
- Dispensing records and outstanding lab requests are demo data; there is no screen or import for them.
- Real use would need patient consent, data-sharing agreements and a link to each hospital's record system.
- AI calls are capped at 20 per visitor and 100 in total per day. Model matching of names and reading of new images stops at the cap.
- The two readers agreed on every readable field of the samples, so a real disagreement has only been exercised in tests.
- One upload is limited to 4 MB after downscaling.
