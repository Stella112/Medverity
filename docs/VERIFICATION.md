# Verification report

15 December 2026, on the local app (`netlify dev`) unless it says live. 55 automated tests: unit tests for the rules and end-to-end tests against the API and database. The 11 tour steps were opened in a browser with no errors.

**Published to the live site on 15 December and checked there:** the 16 end-to-end tests passed; both AI models read a new image live; AI summaries returned for all three cases (some sentences are dropped by the checks, by design); the welcome page and queue loaded with no console errors. Demo data was reset afterwards. AI Gateway does not work from local development on the free plan, so local image reading uses stored results labelled as pre-extracted.

## Features

| Feature | Status | How it was checked |
|---|---|---|
| Morning queue | Works | Tests, browser |
| AI evidence reading and two-model comparison | Works on a deployed site | New image read live by both models; a failed reading tested locally |
| Human confirmation | Works | Tests: nothing is used before Confirm; one confirmation only |
| Batch passport | Works | Browser |
| Resistance, quality and storage rules | Works | Unit tests for each boundary; three seeded cases |
| Evidence links on findings | Works, with limits | A link opens the record; it does not prove the record says what the line says |
| Next test | Works (fixed lookup) | Unit tests |
| Regulator alert matching | Works, exact product and batch names | Tests. One real NAFDAC alert and one synthetic |
| Recall and facility acknowledgements | Works, inside the app only | Tests, browser |
| Patient follow-up tasks | Works from seeded dispensing records | Tests. No import screen |
| Outstanding lab results | Works from seeded requests | Tests. No screen to add one |
| Shift handover | Works | Tests |
| Case closing safeguards | Works | Tests |
| Public batch check | Works | Tests |
| Audit log and evidence export | Audit log stored; shown in the printed report only | Printed layout not checked on paper |
| Reporter sign-in links | Demonstration, not access control | Tests |

Seeded demonstration: all facilities, people, products, batches, results, temperature logs and patient codes. Future, not built: hospital system links, FHIR, notifications, real sign-in.

## Safety audit

| Question | Finding |
|---|---|
| Are missing storage records read as correct storage? | No. Under 50% coverage, or no record, stays open. Tested |
| Are facility and week correlations shown as patient exposures? | No. Tasks come from coded dispensing records; wording now says "potentially affected" |
| Can weekly totals identify patients? | No, and the app says so when a recall has no dispensing records |
| Is an unlisted batch called safe? | No |
| Are associations shown as causes? | The case screen now says they are screening signals |
| Does model agreement replace checking? | No. A person must confirm; the screen now says agreement is not proof |
| Do citations support the statements? | Improved, not guaranteed: a sentence can only cite one finding's records |
| Are demo thresholds labelled? | Yes |
| Can public text accuse or clear a manufacturer? | Fixed wording; it now clears nobody |
| Can an unauthorised person act? | **Yes, by design of the demo.** Anyone can pick any role. Only synthetic data is held and nothing leaves the app |

## Fixed in this review

1. A case could be closed with no action recorded at all.
2. A recall asked only the case's facilities to acknowledge, not every facility that held the batch.
3. A recall could name a batch of a different medicine.
4. The resistance text could say "mostly susceptible" when most results were resistant.
5. A summary sentence could cite another finding's evidence.
6. An alert line linked to an unrelated failure report.
7. A case could be read without choosing a role.
8. The public check missed an alert when the medicine was typed by another of its names.
9. Public closing notes could read as clearing a manufacturer.
10. The landing page claimed to find out *why* a medicine failed.
11. On a phone the menu filled most of the first screen.

## Remaining issues

- No sign-in or access control.
- Duplicate reports, and two photos of one lab page, are counted twice.
- Acknowledgements are not tied to the pharmacist's own facility.
- A follow-up marked "unreachable" lets a case close.
- Malaria resistance is illustrated with invented susceptibility results, which is not how it is measured. The screen says so.
- Screen reader use and a printed report were not tested in this round.
