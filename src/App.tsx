import { useEffect, useState } from 'react';
import { Link, NavLink, Route, Routes } from 'react-router-dom';
import { IDENTITY_EVENT, PEOPLE, loadIdentity, switchIdentity, type Identity } from './lib/role.ts';
import ResetDemo from './components/ResetDemo.tsx';
import Tour from './components/Tour.tsx';
import About from './pages/About.tsx';
import Batch from './pages/Batch.tsx';
import Case from './pages/Case.tsx';
import Check from './pages/Check.tsx';
import Followup from './pages/Followup.tsx';
import Handover from './pages/Handover.tsx';
import Settings from './pages/Settings.tsx';
import Intake from './pages/Intake.tsx';
import Queue from './pages/Queue.tsx';
import { Empty, Page } from './components/ui.tsx';

const NAV = [
  { to: '/', label: 'Queue' },
  { to: '/intake', label: 'Evidence intake' },
  { to: '/followup', label: 'Follow-up' },
  { to: '/handover', label: 'Handover' },
  { to: '/check', label: 'Public batch check' },
];

function Placeholder({ title }: { title: string }) {
  return (
    <Page title={title}>
      <Empty>Nothing to show on this screen yet.</Empty>
    </Page>
  );
}

function RoleSwitcher({ identity, onChange }: { identity: Identity; onChange: (next: Identity) => void }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="text-slate-600">Demo mode: pick a role</span>
      <select
        className="rounded-md border border-slate-300 bg-white px-2 py-1.5"
        value={identity.user}
        onChange={(event) => {
          const group = PEOPLE.find((p) => (p.names as readonly string[]).includes(event.target.value));
          if (group) onChange({ role: group.role, user: event.target.value });
        }}
      >
        {PEOPLE.map((group) => (
          <optgroup key={group.role} label={group.label}>
            {group.names.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

export default function App() {
  const [identity, setIdentity] = useState(loadIdentity);
  useEffect(() => {
    const sync = () => setIdentity(loadIdentity());
    window.addEventListener(IDENTITY_EVENT, sync);
    return () => window.removeEventListener(IDENTITY_EVENT, sync);
  }, []);
  const [tour, setTour] = useState<number | null>(null);
  const nav = identity.role === 'investigator' ? [...NAV, { to: '/settings', label: 'Settings' }] : NAV;

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-slate-200 print:hidden">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <Link to="/" className="text-lg font-semibold text-teal-700">
            Medverity
          </Link>
          <RoleSwitcher identity={identity} onChange={switchIdentity} />
        </div>
        <nav aria-label="Main" className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4">
          {nav.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end
              className={({ isActive }) =>
                `whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium ${isActive ? 'border-teal-700 text-teal-700' : 'border-transparent text-slate-600'}`
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
      </header>
      {/* key remounts pages so data reloads for the chosen person */}
      <main key={identity.user} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
        <Routes>
          <Route path="/" element={<Queue onTour={() => setTour(0)} />} />
          <Route path="/about" element={<About />} />
          <Route path="/intake" element={<Intake />} />
          <Route path="/batch/:id" element={<Batch />} />
          <Route path="/case/:id" element={<Case />} />
          <Route path="/followup" element={<Followup />} />
          <Route path="/handover" element={<Handover />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/check" element={<Check />} />
          <Route path="*" element={<Placeholder title="Page not found" />} />
        </Routes>
      </main>
      <footer className="border-t border-slate-200 print:hidden">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-4 py-4 text-sm text-slate-600">
          <Link to="/about" className="underline">
            About and limits
          </Link>
          <ResetDemo />
          <span>All data is synthetic.</span>
        </div>
      </footer>
      {tour !== null && <Tour step={tour} onStep={setTour} />}
    </div>
  );
}
