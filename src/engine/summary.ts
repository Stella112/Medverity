// Checks on model-drafted text. A sentence that fails any check is dropped.
export interface Sentence {
  text: string;
  evidence_ids: string[];
}

export const BANNED = ['fake', 'counterfeit', 'caused', 'safe', 'cure', 'diagnose', 'prescribe', 'treat with'];
const bannedPattern = new RegExp(`\\b(${BANNED.join('|')})\\b`, 'i');
const placeholder = /\{\{\s*([a-z_]+)\s*\}\}/g;

export function checkSentences(sentences: Sentence[], allowedIds: Set<string>, values: Record<string, string>): Sentence[] {
  return sentences.flatMap((s) => {
    if (s.evidence_ids.length === 0 || !s.evidence_ids.every((id) => allowedIds.has(id))) return [];
    const names = [...s.text.matchAll(placeholder)].map((m) => m[1]!);
    if (!names.every((n) => Object.hasOwn(values, n))) return [];
    const rest = s.text.replace(placeholder, ' ');
    // Numbers, batch and product names may only arrive through placeholders.
    if (/[0-9{}]/.test(rest) || bannedPattern.test(rest)) return [];
    const text = s.text.replace(placeholder, (_m, name: string) => values[name]!);
    return [{ text, evidence_ids: s.evidence_ids }];
  });
}
