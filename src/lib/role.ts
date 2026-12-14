export const PEOPLE = [
  { role: 'lab', label: 'Lab technologist', names: ['Demo Lab Technologist A', 'Demo Lab Technologist B'] },
  { role: 'pharmacist', label: 'Pharmacist', names: ['Demo Pharmacist A', 'Demo Pharmacist B'] },
  { role: 'storage', label: 'Storage officer', names: ['Demo Storage Officer A', 'Demo Storage Officer B'] },
  { role: 'investigator', label: 'Investigator', names: ['Demo Investigator A', 'Demo Investigator B'] },
  { role: 'clinician', label: 'Clinician', names: ['Demo Clinician A', 'Demo Clinician B'] },
] as const;

export type Role = (typeof PEOPLE)[number]['role'];
export interface Identity {
  role: Role;
  user: string;
  /** Signed in through a reporter link rather than picked from the demo list. */
  reporter?: boolean;
}

const KEY = 'medverity.identity';
const DEFAULT: Identity = { role: 'investigator', user: 'Demo Investigator A' };

export function loadIdentity(): Identity {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Identity | null;
    const listed = saved && PEOPLE.some((p) => p.role === saved.role && (p.names as readonly string[]).includes(saved.user));
    const reporter = saved?.reporter && !!saved.user && (saved.role === 'pharmacist' || saved.role === 'clinician');
    const valid = listed || reporter;
    return valid ? saved : DEFAULT;
  } catch {
    return DEFAULT;
  }
}

export function saveIdentity(identity: Identity) {
  localStorage.setItem(KEY, JSON.stringify(identity));
}

export function visitorId(): string {
  let id = localStorage.getItem('medverity.visitor');
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem('medverity.visitor', id);
  }
  return id;
}

export const IDENTITY_EVENT = 'medverity:identity';

export function switchIdentity(identity: Identity) {
  saveIdentity(identity);
  window.dispatchEvent(new Event(IDENTITY_EVENT));
}
