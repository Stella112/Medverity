import { Archive, ArrowLeftRight, Camera, ClipboardCheck, FilePlus2, LayoutList, Search, Settings as SettingsIcon, ShieldCheck, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { IDENTITY_EVENT, PEOPLE, loadIdentity, switchIdentity, type Identity } from './lib/role.ts';
import ResetDemo from './components/ResetDemo.tsx';
import Tour from './components/Tour.tsx';
import About from './pages/About.tsx';
import Batch from './pages/Batch.tsx';
import Case from './pages/Case.tsx';
import Check from './pages/Check.tsx';
import Closed from './pages/Closed.tsx';
import Join from './pages/Join.tsx';
import Landing from './pages/Landing.tsx';
import ReportFailure from './pages/ReportFailure.tsx';
import Reporters from './pages/Reporters.tsx';
import Followup from './pages/Followup.tsx';
import Handover from './pages/Handover.tsx';
import Settings from './pages/Settings.tsx';
import Intake from './pages/Intake.tsx';
import Queue from './pages/Queue.tsx';
import { Empty, Page } from './components/ui.tsx';

const GROUPS = [
  {
    heading: 'Daily work',
    items: [
      { to: '/queue', label: 'Queue', Icon: LayoutList },
      { to: '/report', label: 'Report a failure', Icon: FilePlus2 },
      { to: '/intake', label: 'Evidence intake', Icon: Camera },
      { to: '/followup', label: 'Follow-up', Icon: ClipboardCheck },
      { to: '/handover', label: 'Handover', Icon: ArrowLeftRight },
    ],
  },
  {
    heading: 'Public',
    items: [
      { to: '/check', label: 'Batch check', Icon: Search },
      { to: '/closed', label: 'Closed cases', Icon: Archive },
    ],
  },
];
const ADMIN = {
  heading: 'Investigator',
  items: [
    { to: '/reporters', label: 'Reporters', Icon: Users },
    { to: '/settings', label: 'Settings', Icon: SettingsIcon },
  ],
};

/** A side menu on wide screens, one scrolling row on phones. */
function Nav({ groups }: { groups: (typeof ADMIN)[] }) {
  return (
    <nav aria-label="Main" className="flex gap-1 overflow-x-auto px-3 pb-2 md:flex-col md:gap-4 md:overflow-visible">
      {groups.map((group) => (
        <div key={group.heading} className="flex shrink-0 gap-1 md:flex-col md:gap-0.5">
          <p className="hidden px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-slate-400 md:block">{group.heading}</p>
          {group.items.map(({ to, label, Icon }) => (
            <NavLink
              key={to}
              to={to}
              end
              className={({ isActive }) =>
                `flex items-center gap-2 whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium ${isActive ? 'soft text-teal-800' : 'text-slate-600 hover:bg-white/60'}`
              }
            >
              <Icon aria-hidden className="h-4 w-4 shrink-0" />
              {label}
            </NavLink>
          ))}
        </div>
      ))}
    </nav>
  );
}

function Placeholder({ title }: { title: string }) {
  return (
    <Page title={title}>
      <Empty>Nothing to show on this screen yet.</Empty>
    </Page>
  );
}

function RoleSwitcher({ identity, onChange }: { identity: Identity; onChange: (next: Identity) => void }) {
  return (
    <label className="flex min-w-0 items-center gap-2 text-sm md:flex-col md:items-stretch md:gap-1">
      <span className="text-xs text-slate-500">Demo mode: pick a role</span>
      <select
        className="w-full min-w-0 rounded-md border border-slate-300 bg-white px-2 py-1.5"
        value={identity.user}
        onChange={(event) => {
          const group = PEOPLE.find((p) => (p.names as readonly string[]).includes(event.target.value));
          if (group) onChange({ role: group.role, user: event.target.value });
        }}
      >
        {identity.reporter && <option value={identity.user}>{identity.user} (reporter)</option>}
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
  const home = useLocation().pathname === '/';
  const navigate = useNavigate();
  // The welcome page has no app menu around it.
  if (home) {
    return (
      <Landing
        onTour={() => {
          setTour(0);
          navigate('/queue');
        }}
      />
    );
  }
  return (
    <div className="min-h-screen md:flex">
      <header className="md:sticky md:top-0 md:h-screen md:w-60 md:shrink-0 md:overflow-y-auto md:p-4 print:hidden">
        <div className="card m-3 pb-2 md:m-0">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 md:flex-col md:items-stretch md:gap-4 md:py-5">
          <Link to="/" className="flex items-center gap-2 px-2 text-lg font-semibold text-teal-700">
            <ShieldCheck aria-hidden className="h-5 w-5" /> Medverity
          </Link>
          <RoleSwitcher identity={identity} onChange={switchIdentity} />
        </div>
        <Nav groups={identity.role === 'investigator' ? [...GROUPS, ADMIN] : GROUPS} />
        </div>
      </header>
      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        {/* key remounts pages so data reloads for the chosen person */}
        <main key={identity.user} className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 md:px-8">
          <Routes>
            <Route path="/queue" element={<Queue onTour={() => setTour(0)} />} />
            <Route path="/about" element={<About />} />
            <Route path="/intake" element={<Intake />} />
            <Route path="/batch/:id" element={<Batch />} />
            <Route path="/case/:id" element={<Case />} />
            <Route path="/followup" element={<Followup />} />
            <Route path="/handover" element={<Handover />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/check" element={<Check />} />
            <Route path="/closed" element={<Closed />} />
            <Route path="/join" element={<Join />} />
            <Route path="/report" element={<ReportFailure />} />
            <Route path="/reporters" element={<Reporters />} />
            <Route path="*" element={<Placeholder title="Page not found" />} />
          </Routes>
        </main>
        <footer className="print:hidden">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-4 px-4 py-4 text-sm text-slate-600 md:px-8">
            <Link to="/about" className="underline">
              About and limits
            </Link>
            <Link to="/join" className="underline">
              Reporter sign-in
            </Link>
            <ResetDemo />
            <span>Demo data is synthetic. NAFDAC alerts are real and linked to their source.</span>
            <span>Detect the failure. Follow the evidence. Protect the patient.</span>
          </div>
        </footer>
        {/* Inside the content column, so it sits along the bottom rather than beside the page. */}
        {tour !== null && <Tour step={tour} onStep={setTour} />}
      </div>
    </div>
  );
}
