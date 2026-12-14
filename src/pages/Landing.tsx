// The welcome page. The case card beside the headline is an illustration of demo data.
import { ArrowRight, ClipboardCheck, Play, ScanSearch, ShieldCheck, Split } from 'lucide-react';
import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import StateChip from '../components/StateChip.tsx';
import { SyntheticTag } from '../components/ui.tsx';

const FEATURES = [
  {
    Icon: ScanSearch,
    title: 'Detect',
    text: 'Read lab books, packs and temperature charts with two AI models. A person checks every field before it counts.',
  },
  {
    Icon: Split,
    title: 'Investigate',
    text: 'Fixed rules weigh resistance, poor quality and storage side by side, and name the next test.',
  },
  {
    Icon: ClipboardCheck,
    title: 'Resolve',
    text: 'Recalls, patient reviews and shift handovers stay open until each one is documented.',
  },
];

const STEPS = [
  'A pharmacist or clinician reports that a medicine did not work.',
  'Lab results, batch records and temperature logs are joined to the case.',
  'The investigator reads what the evidence supports and picks the next test.',
  'A recall goes out, and the case stays open until it is followed through.',
];

export default function Landing({ onTour }: { onTour: () => void }) {
  useEffect(() => {
    document.title = 'Medverity';
  }, []);
  return (
    <div className="mx-auto max-w-6xl px-5">
      <header className="flex items-center justify-between gap-4 py-5">
        <p className="flex items-center gap-2 text-lg font-semibold">
          <ShieldCheck aria-hidden className="h-6 w-6 text-teal-700" /> Medverity
        </p>
        <nav aria-label="Page" className="hidden gap-8 text-sm font-medium text-slate-600 md:flex">
          <a href="#features">Features</a>
          <a href="#how">How it works</a>
          <Link to="/check">Batch check</Link>
          <Link to="/about">Limits</Link>
        </nav>
        <Link to="/queue" className="rounded-md bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white">
          Get started
        </Link>
      </header>

      <main>
        <section className="grid items-center gap-10 py-8 lg:grid-cols-2 lg:py-14">
          <div>
            <p className="eyebrow">Detect · follow · protect</p>
            <h1 className="mt-4 text-4xl font-semibold leading-[1.1] tracking-tight sm:text-5xl lg:text-[3.4rem]">
              When a medicine fails, see what the evidence supports, <span className="gradient-text">and get it acted on.</span>
            </h1>
            <p className="mt-5 text-lg">The shared morning desk for safety investigators, pharmacists, lab and storage staff and clinicians.</p>
            <p className="mt-3 max-w-xl text-slate-600">
              Resistance, poor quality or bad storage: Medverity joins lab, pharmacy and storage records, tracks recalls, patient reviews and
              handovers, and will not let a case close while anything is unfinished.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/queue" className="flex items-center gap-2 rounded-md bg-teal-700 px-6 py-3 font-semibold text-white">
                Get started <ArrowRight aria-hidden className="h-4 w-4" />
              </Link>
              <button type="button" onClick={onTour} className="soft flex items-center gap-2 rounded-md px-6 py-3 font-semibold">
                <Play aria-hidden className="h-4 w-4 text-teal-700" /> See demo
              </button>
            </div>
            <p className="mt-6 max-w-lg text-sm text-slate-500">
              A demonstration with synthetic data. It is not a medical device and does not replace professional judgement.
            </p>
          </div>

          <figure className="card mx-auto w-full max-w-md space-y-3 p-5">
            <figcaption className="flex items-center justify-between gap-2">
              <span className="eyebrow">Differential desk</span>
              <SyntheticTag />
            </figcaption>
            <p className="text-xl font-semibold">Amoxiclav-D 625</p>
            {(
              [
                ['Resistance', 'weakened'],
                ['Poor quality', 'supported'],
                ['Storage', 'weakened'],
              ] as const
            ).map(([name, state]) => (
              <p key={name} className="soft flex items-center justify-between gap-2 rounded-2xl px-4 py-3 text-sm font-semibold">
                {name} <StateChip state={state} />
              </p>
            ))}
            <p className="rounded-2xl bg-teal-50 p-4 text-sm">
              <span className="eyebrow block">Next best test</span>
              <span className="mt-1 block font-medium">Send samples of batch DEMO-A123 for assay and dissolution testing.</span>
            </p>
          </figure>
        </section>

        <section id="features" className="grid gap-4 py-10 md:grid-cols-3">
          {FEATURES.map(({ Icon, title, text }) => (
            <div key={title} className="card p-6">
              <span className="inline-flex rounded-full bg-teal-50 p-3 text-teal-700">
                <Icon aria-hidden className="h-5 w-5" />
              </span>
              <h2 className="mt-4 text-lg font-semibold">{title}</h2>
              <p className="mt-2 text-sm text-slate-600">{text}</p>
            </div>
          ))}
        </section>

        <section id="how" className="card p-6 sm:p-8">
          <h2 className="text-2xl font-semibold tracking-tight">How it works</h2>
          <ol className="mt-5 grid gap-4 md:grid-cols-4">
            {STEPS.map((text, i) => (
              <li key={text} className="text-sm">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-teal-700 font-semibold text-white">{i + 1}</span>
                <p className="mt-3 text-slate-600">{text}</p>
              </li>
            ))}
          </ol>
        </section>
      </main>

      <footer className="flex flex-wrap gap-4 py-8 text-sm text-slate-600">
        <Link to="/about" className="underline">
          About and limits
        </Link>
        <Link to="/join" className="underline">
          Reporter sign-in
        </Link>
        <span>Demo data is synthetic. NAFDAC alerts are real and linked to their source.</span>
      </footer>
    </div>
  );
}
