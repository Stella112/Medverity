// A guided walk through the demo. It only moves between screens and roles; the visitor does the clicking.
import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { switchIdentity, type Identity } from '../lib/role.ts';

// Seeded demo case A has a fixed id.
const CASE_A = '/case/d2293af5-0235-e9a3-21d0-9999942bd268';

const investigator: Identity = { role: 'investigator', user: 'Demo Investigator A' };
const lab: Identity = { role: 'lab', user: 'Demo Lab Technologist A' };
const pharmacist: Identity = { role: 'pharmacist', user: 'Demo Pharmacist A' };
const clinicianA: Identity = { role: 'clinician', user: 'Demo Clinician A' };
const clinicianB: Identity = { role: 'clinician', user: 'Demo Clinician B' };

const STEPS: { path: string; as: Identity; title: string; text: string }[] = [
  { path: '/queue', as: investigator, title: 'The morning queue', text: 'Unaccepted handovers come first, then open cases, strongest signal first.' },
  { path: '/intake?kind=lab_book_photo', as: lab, title: 'Read a lab book page', text: 'Press "Use a sample". Two AI models read it. A person checks every field and confirms.' },
  { path: '/intake?kind=pack_photo', as: pharmacist, title: 'Scan a medicine pack', text: 'Use the sample pack, type the batch number yourself, then confirm.' },
  { path: '/batch/DEMO-A123', as: investigator, title: 'The batch passport', text: 'This batch is on a synthetic alert. See its reports, dispensing and storage history.' },
  { path: CASE_A, as: investigator, title: 'The differential desk', text: 'Fixed rules weigh resistance, poor quality and storage, and name the next best test.' },
  { path: `${CASE_A}?tab=loop`, as: investigator, title: 'Send the recall', text: 'Choose "Send a recall", batch DEMO-A123 and a due date. Each potentially affected patient code becomes a task.' },
  { path: `${CASE_A}?tab=loop`, as: pharmacist, title: 'Facilities acknowledge', text: 'Acknowledge the recall for two facilities and watch the blocker list shrink.' },
  { path: '/followup', as: clinicianA, title: 'Patient follow-up', text: 'The recall made a review task for each potentially affected patient code. Record an outcome.' },
  { path: '/handover', as: clinicianA, title: 'End of shift', text: 'Choose who takes over and sign off. Open items travel with the handover.' },
  { path: '/handover', as: clinicianB, title: 'Start of the next shift', text: 'The next clinician accepts or reassigns each item.' },
  { path: '/check?p=Annmox&b=360M', as: investigator, title: 'The public check', text: 'A real NAFDAC alert, with its source link. No sign-up. Copy the link to share it.' },
];

export default function Tour({ step, onStep }: { step: number; onStep: (next: number | null) => void }) {
  const navigate = useNavigate();
  const current = STEPS[step]!;

  useEffect(() => {
    switchIdentity(current.as);
    navigate(current.path);
  }, [current, navigate]);

  const button = 'rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium disabled:opacity-40';
  return (
    <aside aria-label="Guided tour" className="sticky bottom-0 z-10 border-t-2 border-teal-700 bg-white print:hidden">
      {/* Netlify's badge (197 x 64 px, fixed bottom right) sits over this bar, so keep the buttons above it until the screen is wide enough. */}
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 pt-3 pb-16 2xl:pb-3">
        <div className="min-w-0 flex-1 basis-64" aria-live="polite">
          <p className="text-sm font-semibold">
            {step + 1} of {STEPS.length}: {current.title}
          </p>
          <p className="text-sm text-slate-600">{current.text}</p>
        </div>
        <button type="button" className={button} disabled={step === 0} onClick={() => onStep(step - 1)}>
          Back
        </button>
        <button
          type="button"
          className="rounded-md bg-teal-700 px-3 py-1.5 text-sm font-medium text-white"
          onClick={() => onStep(step + 1 < STEPS.length ? step + 1 : null)}
        >
          {step + 1 < STEPS.length ? 'Next' : 'Finish'}
        </button>
        <button type="button" className={button} onClick={() => onStep(null)}>
          End tour
        </button>
      </div>
    </aside>
  );
}
